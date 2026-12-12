/**
 * Zero-dependency, glitch-free push-pull reactive Signals:
 *  - `signal(initialValue)`: writable reactive cell (`.value`, `.peek()`, `.subscribe(fn)`)
 *  - `computed(fn)`: lazy, auto-tracked, memoized derived signal (`.value`, `.peek()`)
 *  - `effect(fn)`: auto-tracked reactive side effect returning `dispose()` (supports cleanup return)
 *  - `batch(fn)`: coalesces multiple signal writes so effects flush once at batch end
 *  - `untracked(fn)`: reads signals inside `fn` without subscribing the active consumer
 */

const SIGNAL_BRAND = Symbol('signal');

let activeConsumer = null;
let batchDepth = 0;
let flushing = false;
let flushEpoch = 0;
const effectQueue = [];

export const getFlushEpoch = () => flushEpoch;

function trackDep(producer) {
  if (!activeConsumer) return;
  producer._subs.add(activeConsumer);
  activeConsumer._deps.set(producer, producer._version);
}

function unlinkConsumer(consumer) {
  for (const dep of consumer._deps.keys()) {
    dep._subs.delete(consumer);
  }
  consumer._deps.clear();
}

function haveDepsChanged(consumer) {
  for (const [dep, seenVersion] of consumer._deps) {
    if (dep._isComputed) dep._refresh();
    if (dep._version !== seenVersion) return true;
  }
  return false;
}

function flushEffects() {
  if (flushing || batchDepth > 0) return;
  flushing = true;
  flushEpoch++;
  let iterations = 0;
  try {
    while (effectQueue.length > 0) {
      if (++iterations > 1000) {
        effectQueue.length = 0;
        throw new Error('Infinite reactive effect cycle detected');
      }
      const fx = effectQueue.shift();
      fx._run();
    }
  } finally {
    flushing = false;
  }
}

class SignalNode {
  constructor(initialValue) {
    this[SIGNAL_BRAND] = true;
    this._isComputed = false;
    this._value = initialValue;
    this._version = 0;
    this._subs = new Set();
  }

  get value() {
    trackDep(this);
    return this._value;
  }

  set value(nextValue) {
    if (Object.is(this._value, nextValue)) return;
    this._value = nextValue;
    this._version++;
    if (this._subs.size > 0) {
      // Mark the entire transitive subscriber graph dirty before flushing any effect
      // so diamond graphs never observe a not-yet-notified sibling computed.
      batchDepth++;
      try {
        for (const sub of [...this._subs]) {
          sub._notify();
        }
      } finally {
        batchDepth--;
      }
      flushEffects();
    }
  }

  peek() {
    return this._value;
  }

  subscribe(fn) {
    return effect(() => {
      fn(this.value);
    });
  }
}

class ComputedNode {
  constructor(fn) {
    this[SIGNAL_BRAND] = true;
    this._isComputed = true;
    this._fn = fn;
    this._value = undefined;
    this._hasValue = false;
    this._version = 0;
    this._dirty = true;
    this._computing = false;
    this._deps = new Map();
    this._subs = new Set();
  }

  _notify() {
    if (this._dirty) return;
    this._dirty = true;
    for (const sub of [...this._subs]) {
      sub._notify();
    }
  }

  _refresh() {
    if (!this._dirty) return;
    if (this._computing) {
      throw new Error('Cycle detected in computed signal');
    }
    if (this._hasValue && !haveDepsChanged(this)) {
      this._dirty = false;
      return;
    }

    unlinkConsumer(this);
    const prevConsumer = activeConsumer;
    activeConsumer = this;
    this._computing = true;
    try {
      const nextValue = this._fn();
      if (!this._hasValue || !Object.is(this._value, nextValue)) {
        this._value = nextValue;
        this._hasValue = true;
        this._version++;
      }
      this._dirty = false;
    } finally {
      this._computing = false;
      activeConsumer = prevConsumer;
    }
  }

  get value() {
    this._refresh();
    trackDep(this);
    return this._value;
  }

  peek() {
    this._refresh();
    return this._value;
  }

  subscribe(fn) {
    return effect(() => {
      fn(this.value);
    });
  }
}

class EffectNode {
  constructor(fn) {
    this._fn = fn;
    this._cleanup = null;
    this._disposed = false;
    this._dirty = true;
    this._queued = false;
    this._hasRun = false;
    this._deps = new Map();
  }

  _notify() {
    if (this._disposed) return;
    this._dirty = true;
    if (!this._queued) {
      this._queued = true;
      effectQueue.push(this);
      flushEffects();
    }
  }

  _runCleanup() {
    if (typeof this._cleanup === 'function') {
      const fn = this._cleanup;
      this._cleanup = null;
      untracked(fn);
    }
  }

  _run() {
    this._queued = false;
    if (this._disposed || !this._dirty) return;
    if (this._hasRun && !haveDepsChanged(this)) {
      this._dirty = false;
      return;
    }

    this._runCleanup();
    unlinkConsumer(this);
    this._dirty = false;
    this._hasRun = true;

    const prevConsumer = activeConsumer;
    activeConsumer = this;
    let cleanup;
    try {
      cleanup = this._fn();
    } finally {
      activeConsumer = prevConsumer;
    }

    if (typeof cleanup === 'function') {
      if (this._disposed) {
        untracked(cleanup);
      } else {
        this._cleanup = cleanup;
      }
    }
  }

  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    this._dirty = false;
    this._runCleanup();
    unlinkConsumer(this);
  }
}

export const isSignal = (val) => Boolean(val && val[SIGNAL_BRAND]);

export const signal = (initialValue) => new SignalNode(initialValue);

export const computed = (fn) => new ComputedNode(fn);

export const effect = (fn) => {
  const node = new EffectNode(fn);
  node._run();
  return () => node.dispose();
};

export const batch = (fn) => {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      flushEffects();
    }
  }
};

export const untracked = (fn) => {
  const prevConsumer = activeConsumer;
  activeConsumer = null;
  try {
    return fn();
  } finally {
    activeConsumer = prevConsumer;
  }
};
