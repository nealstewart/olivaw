/**
 * Fine-grained signal-aware `lit-html` directives:
 *   - `paint(drawFn, dataOrGetter)`:
 *       * When passed a signal getter `() => data`, binds an isolated reactive `effect()`
 *         directly to the `<canvas>` so 60 Hz telemetry/playhead/hover updates repaint the
 *         canvas without re-rendering the root `lit-html` template tree.
 *       * When passed a plain object `data`, repaints only when shallow-inequal.
 *       * Automatically repaints on resize / tab-visibility changes via `ResizeObserver`.
 *   - `watch(signalOrGetter)`: binds a reactive `effect()` directly to a text/child part.
 *   - `syncValue(val)`: sets `input.value = val` only when `input.value !== val`, preserving
 *     mid-string cursor selection during live user typing.
 */

import { Directive, directive } from '../../vendor/lit-html/directive.js';
import { setChildPartValue } from '../../vendor/lit-html/directive-helpers.js';
import { noChange } from '../../vendor/lit-html/lit-html.js';
import { effect, isSignal } from '../core/signals.js';

const shallowEqual = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k) || !Object.is(a[k], b[k])) return false;
  }
  return true;
};

class PaintDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._canvas = null;
    this._drawFn = null;
    this._getter = null;
    this._data = undefined;
    this._hasPainted = false;
    this._ro = null;
    this._disposeFx = null;
    this._registeredDispose = null;
  }

  render() {
    return noChange;
  }

  _teardownReactive(disposers) {
    if (this._disposeFx) {
      this._disposeFx();
      this._disposeFx = null;
    }
    if (this._registeredDispose && disposers) {
      disposers.delete(this._registeredDispose);
    }
    this._registeredDispose = null;
  }

  _ensureCanvas(canvas, disposers) {
    if (this._canvas === canvas) return false;
    this._ro?.disconnect();
    this._canvas = canvas;
    this._hasPainted = false;
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver(() => {
        if (this._canvas && this._drawFn && this._hasPainted) {
          this._drawFn(this._canvas, this._data);
        }
      });
      this._ro.observe(canvas);
    }
    if (disposers && !this._roCleanupRegistered) {
      this._roCleanupRegistered = true;
      disposers.add(() => {
        this._ro?.disconnect();
        this._ro = null;
      });
    }
    return true;
  }

  update(part, [drawFn, dataOrGetter]) {
    const canvas = part.element;
    const disposers = part.options?.disposers;
    const canvasChanged = this._ensureCanvas(canvas, disposers);
    const drawChanged = this._drawFn !== drawFn;
    this._drawFn = drawFn;

    if (typeof dataOrGetter === 'function') {
      this._getter = dataOrGetter;
      if (!this._disposeFx || canvasChanged) {
        this._teardownReactive(disposers);
        this._disposeFx = effect(() => {
          const nextData = this._getter();
          if (!this._hasPainted || !shallowEqual(this._data, nextData)) {
            this._data = nextData;
            this._hasPainted = true;
            if (this._canvas && this._drawFn) {
              this._drawFn(this._canvas, nextData);
            }
          }
        });
        if (disposers) {
          this._registeredDispose = () => this._teardownReactive(null);
          disposers.add(this._registeredDispose);
        }
      } else if (drawChanged && canvas && drawFn && this._hasPainted) {
        drawFn(canvas, this._data);
      }
      return noChange;
    }

    // Static data object mode
    if (this._disposeFx) {
      this._teardownReactive(disposers);
    }
    const sameData = this._hasPainted && shallowEqual(this._data, dataOrGetter);
    this._data = dataOrGetter;
    if (canvas && drawFn && (canvasChanged || drawChanged || !sameData)) {
      this._hasPainted = true;
      drawFn(canvas, dataOrGetter);
    }
    return noChange;
  }
}

class WatchDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._part = null;
    this._read = null;
    this._disposeFx = null;
    this._lastVal = undefined;
  }

  render() {
    return noChange;
  }

  update(part, [sigOrGetter]) {
    this._part = part;
    this._read = isSignal(sigOrGetter) ? () => sigOrGetter.value : sigOrGetter;

    if (!this._disposeFx) {
      let synchronousFirstVal = noChange;
      let isFirst = true;
      this._disposeFx = effect(() => {
        const val = this._read();
        if (isFirst) {
          isFirst = false;
          this._lastVal = val;
          synchronousFirstVal = val;
          return;
        }
        if (!Object.is(this._lastVal, val)) {
          this._lastVal = val;
          setChildPartValue(this._part, val);
        }
      });
      part.options?.disposers?.add(() => {
        this._disposeFx?.();
        this._disposeFx = null;
      });
      return synchronousFirstVal;
    }
    return noChange;
  }
}

class SyncValueDirective extends Directive {
  render() {
    return noChange;
  }

  update(part, [val]) {
    const str = val ?? '';
    if (part.element && part.element.value !== str) {
      part.element.value = str;
    }
    return noChange;
  }
}

export const paint = directive(PaintDirective);
export const watch = directive(WatchDirective);
export const syncValue = directive(SyncValueDirective);
