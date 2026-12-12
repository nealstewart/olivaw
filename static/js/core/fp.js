/**
 * Zero-dependency functional primitives:
 *  - pipe: left-to-right function composition
 *  - clamp: numeric clamping
 *  - memoizeLast: single-entry shallow-dependency memoizer
 *  - createStore: closure-encapsulated Elm-style unidirectional state store
 *    with FIFO dispatch queue, state subscribers, and post-commit effect subscribers
 */

export const pipe = (...fns) => (initialValue) =>
  fns.reduce((acc, fn) => fn(acc), initialValue);

export const clamp = (min, max, val) => Math.max(min, Math.min(max, val));

export const memoizeLast = (getDeps, compute) => {
  let prevDeps = null;
  let prevResult;
  return (...args) => {
    const deps = getDeps(...args);
    if (
      prevDeps &&
      deps.length === prevDeps.length &&
      deps.every((d, i) => Object.is(d, prevDeps[i]))
    ) {
      return prevResult;
    }
    prevDeps = deps;
    prevResult = compute(...args);
    return prevResult;
  };
};

/**
 * Closure-encapsulated unidirectional store (Elm Architecture):
 *  - `subscribe(fn)`: `(state, prev) => void` — runs only when `state !== prev`.
 *  - `subscribeEffects(fn)`: `(action, state, prev) => void` — runs on every dispatched
 *    action after state subscribers commit (even for pure I/O actions where `state === prev`).
 *  - Queues nested `dispatch()` calls sequentially so subscribers never observe stale state.
 */
export const createStore = (reducer, initialState) => {
  let state = initialState;
  const stateListeners = new Set();
  const effectListeners = new Set();
  const queue = [];
  let flushing = false;

  const dispatch = (action) => {
    queue.push(action);
    if (flushing) return state;
    flushing = true;
    try {
      while (queue.length > 0) {
        const nextAction = queue.shift();
        const prev = state;
        const next = reducer(state, nextAction);
        if (next !== prev) {
          state = next;
          stateListeners.forEach((fn) => fn(state, prev));
        }
        effectListeners.forEach((fn) => fn(nextAction, state, prev));
      }
    } finally {
      flushing = false;
    }
    return state;
  };

  return {
    getState: () => state,
    dispatch,
    subscribe: (fn) => {
      stateListeners.add(fn);
      return () => stateListeners.delete(fn);
    },
    subscribeEffects: (fn) => {
      effectListeners.add(fn);
      return () => effectListeners.delete(fn);
    },
  };
};
