/**
 * Pure `lit-html` view for Tab 05:PATTERN (Touch-First XY Trig Sequencer & 2-Octave Keyboard).
 */

import { html } from '../../vendor/lit-html/lit-html.js';
import { sequencerGridView, miniKbdView } from './templates.js';

export const LOWER_OCT_KEYS = [
  { midi: 36, key: 'z' }, { midi: 37, key: 's' }, { midi: 38, key: 'x' },
  { midi: 39, key: 'd' }, { midi: 40, key: 'c' }, { midi: 41, key: 'v' },
  { midi: 42, key: 'g' }, { midi: 43, key: 'b' }, { midi: 44, key: 'h' },
  { midi: 45, key: 'n' }, { midi: 46, key: 'j' }, { midi: 47, key: 'm' },
  { midi: 48, key: ',' },
];

export const UPPER_OCT_KEYS = [
  { midi: 48, key: 'q' }, { midi: 49, key: '2' }, { midi: 50, key: 'w' },
  { midi: 51, key: '3' }, { midi: 52, key: 'e' }, { midi: 53, key: 'r' },
  { midi: 54, key: '5' }, { midi: 55, key: 't' }, { midi: 56, key: '6' },
  { midi: 57, key: 'y' }, { midi: 58, key: '7' }, { midi: 59, key: 'u' },
  { midi: 60, key: 'i' }, { midi: 61, key: '9' }, { midi: 62, key: 'o' },
  { midi: 63, key: '0' }, { midi: 64, key: 'p' },
];

export const DISPLAY_KEYS = [
  ...LOWER_OCT_KEYS.slice(0, 12), // C-2..B-2
  ...UPPER_OCT_KEYS.slice(0, 13), // C-3..C-4
];

const PATTERN_LENGTHS = [8, 16, 32];

export const patternView = (s, send) => html`
  <section class="panel tab-pane page-seq${s.activeTab === 'seq' ? ' active' : ''}" data-pane="seq">
    <div class="seq-toolbar">
      <div class="seq-transport">
        <div class="len-group" role="group" aria-label="Pattern Length">
          ${PATTERN_LENGTHS.map((len) => html`
            <button
              class="btn btn-xs len-btn${s.seq.patternLength === len ? ' active' : ''}"
              type="button"
              data-len=${String(len)}
              @click=${() => send('SEQ_SET_LENGTH', len)}
            >${len}</button>
          `)}
        </div>
        <button id="btn-seq-groove" class="btn btn-xs btn-ghost" type="button" @click=${() => send('SEQ_APPLY_GROOVE')}>GROOVE</button>
        <button id="btn-seq-rand" class="btn btn-xs btn-ghost" type="button" @click=${() => send('FX_SEQ_RANDOMIZE')}>RAND</button>
        <button id="btn-seq-clear" class="btn btn-xs btn-ghost" type="button" @click=${() => send('SEQ_CLEAR')}>CLR</button>
      </div>
      <div id="seq-status" class="seq-hint${s.seq.statusLive ? ' live' : ''}">
        ${s.seq.statusText}
      </div>
    </div>

    <div id="seq-grid" class="seq-grid">${sequencerGridView(s)}</div>

    <div class="kbd-row">
      <span class="row-tag">KEYS (Z–M: C-2 · Q–P: C-3–E-4)</span>
      <div id="mini-kbd" class="mini-kbd">${miniKbdView(DISPLAY_KEYS)}</div>
    </div>
  </section>
`;
