/**
 * Single-root `lit-html` DOM projection boundary.
 * Pure `(State, send) -> DOM` mount: zero AudioEngine, zero `<canvas>` logic, zero sidecar bags.
 */

import { render } from '../../vendor/lit-html/lit-html.js';
import { selectAppViewModel } from '../core/view-model.js';
import { appView } from './app-view.js';

export function mountInitialShell(root, initialState, send) {
  render(appView(initialState, selectAppViewModel(initialState), send), root);
}

export function createDomRenderer({ root, send }) {
  return (state) => {
    render(appView(state, selectAppViewModel(state), send), root);
  };
}
