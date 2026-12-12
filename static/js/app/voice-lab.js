/**
 * 02:VOICE LAB canvas pointer gesture binders:
 * Only wires pointer gestures on the 3 interactive 2D `<canvas>` pads directly to `store.dispatch`.
 * Zero event bus, zero button/slider DOM listeners, zero multi-dispatch relays.
 */

import {
  IDENTITY_PLANE_SPEC,
  CHARACTER_ENERGY_SPEC,
  CHARACTER_RHOTIC_SPEC,
  bindQualitativePlanePointer,
  bindMutatePadPointer,
} from '../voice-axes-2d.js';

export function initVoiceLab({ store }) {
  const handlePlanePinSelect = (pin) => {
    if (!pin) return;
    if (pin.kind === 'custom') {
      store.dispatch({ type: 'SELECT_CUSTOM_VOICE', payload: pin.id });
    } else if (pin.kind === 'stock') {
      store.dispatch({ type: 'SNAP_TO_VOICE', payload: { voiceId: pin.id, source: 'lab' } });
    }
  };

  bindQualitativePlanePointer(
    document.getElementById('canvas-xy-identity'),
    () => {
      const e = store.getState().embed;
      return { spec: IDENTITY_PLANE_SPEC, pos5d: e.pos5d, maxRange: e.maxRange };
    },
    {
      onMove2D: (gx, ay) => {
        const p = store.getState().embed.pos5d;
        store.dispatch({ type: 'SET_EMBED_POS5D', payload: [gx, ay, p[2], p[3], p[4]] });
      },
      onSelectPin: handlePlanePinSelect,
      onHoverPin: (id) => store.dispatch({ type: 'SET_EMBED_HOVER_PIN', payload: id }),
      onRangeWheel: (next) => store.dispatch({ type: 'SET_EMBED_RANGE', payload: next }),
      onCommitCustom: () => store.dispatch({ type: 'SAVE_CUSTOM_VOICE' }),
    }
  );

  bindQualitativePlanePointer(
    document.getElementById('canvas-xy-character'),
    () => {
      const e = store.getState().embed;
      return {
        spec: e.charYMode === 'rhotic' ? CHARACTER_RHOTIC_SPEC : CHARACTER_ENERGY_SPEC,
        pos5d: e.pos5d,
        maxRange: e.maxRange,
      };
    },
    {
      onMove2D: (bx, yVal) => {
        const { pos5d: p, charYMode } = store.getState().embed;
        const next = charYMode === 'rhotic'
          ? [p[0], p[1], bx, p[3], yVal]
          : [p[0], p[1], bx, yVal, p[4]];
        store.dispatch({ type: 'SET_EMBED_POS5D', payload: next });
      },
      onSelectPin: handlePlanePinSelect,
      onHoverPin: (id) => store.dispatch({ type: 'SET_EMBED_HOVER_PIN', payload: id }),
      onRangeWheel: (next) => store.dispatch({ type: 'SET_EMBED_RANGE', payload: next }),
      onCommitCustom: () => store.dispatch({ type: 'SAVE_CUSTOM_VOICE' }),
    }
  );

  bindMutatePadPointer(
    document.getElementById('canvas-xy-mutate'),
    () => store.getState().embed.mutateVec,
    (v) => store.dispatch({ type: 'SET_EMBED_MUTATE', payload: v })
  );
}
