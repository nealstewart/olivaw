/**
 * Imperative Shell Context:
 * Composes `stores` (`createStudioStores`), `audio` driver, reactive `wavetable` and
 * `engine` `effect()` synchronizers, `studio` controller, and reactive `lit-html` DOM mount.
 */

import { createAudioDriver } from '../audio-engine.js';
import { createStudioStores } from '../core/stores.js';
import { createWavetableSync } from './wavetable.js';
import { mountEngineSync } from './engine-sync.js';
import { createStudioController } from './effects.js';
import { mountStudioDom } from '../views/render.js';

export function createAppContext(root = document.getElementById('app-root')) {
  const stores = createStudioStores();
  const audio = createAudioDriver(stores, (t) => stores.synth.setTelemetry(t));
  const wtSync = createWavetableSync(stores);
  const disposeEngineSync = mountEngineSync(stores, audio);
  const studio = createStudioController({ stores, audio, wtSync });

  wtSync.rebuildNow();
  const disposeDom = mountStudioDom(root, studio);

  return {
    root,
    stores,
    studio,
    audio,
    wtSync,
    dispose() {
      disposeDom();
      disposeEngineSync();
      wtSync.dispose();
    },
  };
}
