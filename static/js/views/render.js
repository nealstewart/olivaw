/**
 * Reactive `lit-html` DOM projection boundary (`mountStudioDom(root, studio)`).
 *
 * - Structural signals read inside `appView(studio)` automatically trigger root `lit-html` updates.
 * - High-frequency 60 Hz signals (`synth.telemetry`, `samples.playheadFrac`, `wt.scrubbingPos`,
 *   `voiceLab.hoveredPinId`) are bound via `paint(drawFn, () => ...)` / `watch(() => ...)`
 *   so they bypass root `appView` re-renders completely.
 * - Returns a deterministic `dispose()` function that tears down the root effect and all
 *   nested directive effects / `ResizeObserver`s.
 */

import { render } from '../../vendor/lit-html/lit-html.js';
import { effect } from '../core/signals.js';
import { appView } from './app-view.js';

export function mountStudioDom(root, studio) {
  const disposers = new Set();
  const disposeRoot = effect(() => {
    render(appView(studio), root, { disposers });
  });

  return () => {
    disposeRoot();
    for (const d of disposers) d();
    disposers.clear();
  };
}
