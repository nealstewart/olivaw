/**
 * Top-level `lit-html` view composing the entire RobotVoice Studio shell.
 * Reads domain signals directly from `studio`.
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { topbarView, notePickerView } from './topbar-view.js';
import { speechView } from './speech-view.js';
import { voiceLabView } from './voice-lab-view.js';
import { wavetableView } from './wavetable-view.js';
import { synthView } from './synth-view.js';
import { patternView } from './pattern-view.js';

export const appView = (studio) => html`
  <div class="app-shell">
    ${topbarView(studio)}
    <main class="page-stage">
      ${speechView(studio)}
      ${voiceLabView(studio)}
      ${wavetableView(studio)}
      ${synthView(studio)}
      ${patternView(studio)}
    </main>
    ${notePickerView(studio)}
  </div>
`;
