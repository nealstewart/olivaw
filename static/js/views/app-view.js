/**
 * Top-level pure `lit-html` view composing the entire RobotVoice Studio shell.
 * Single declarative tree: `(State, Derived, send) -> TemplateResult`.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { topbarView, notePickerView } from './topbar-view.js';
import { speechView } from './speech-view.js';
import { voiceLabView } from './voice-lab-view.js';
import { wavetableView } from './wavetable-view.js';
import { synthView } from './synth-view.js';
import { patternView } from './pattern-view.js';

export const appView = (s, derived, send) => html`
  <div class="app-shell">
    ${topbarView(s, derived, send)}
    <main class="page-stage">
      ${speechView(s, derived, send)}
      ${voiceLabView(s, derived, send)}
      ${wavetableView(s, derived, send)}
      ${synthView(s, send)}
      ${patternView(s, send)}
    </main>
    ${notePickerView(s, send)}
  </div>
`;
