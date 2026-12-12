/**
 * Declarative `lit-html` canvas paint directive:
 *   `<canvas ${paint(drawFn, data)}></canvas>`
 * Calls `drawFn(canvas, data)` whenever `data` changes and automatically repaints on resize.
 */

import { Directive, directive } from '../../vendor/lit-html/directive.js';
import { noChange } from '../../vendor/lit-html/lit-html.js';

class PaintDirective extends Directive {
  constructor(partInfo) {
    super(partInfo);
    this._canvas = null;
    this._drawFn = null;
    this._data = undefined;
    this._ro = null;
  }

  render() {
    return noChange;
  }

  update(part, [drawFn, data]) {
    const canvas = part.element;
    this._drawFn = drawFn;
    this._data = data;

    if (this._canvas !== canvas) {
      this._ro?.disconnect();
      this._canvas = canvas;
      if (typeof ResizeObserver !== 'undefined') {
        this._ro = new ResizeObserver(() => {
          if (this._canvas && this._drawFn) this._drawFn(this._canvas, this._data);
        });
        this._ro.observe(canvas);
      }
    }

    if (canvas && drawFn) drawFn(canvas, data);
    return noChange;
  }
}

export const paint = directive(PaintDirective);
