/**
 * Main entry point (Imperative Shell Mount) for ROBOTVOICE — Digitakt II Speech Wavetable Studio.
 *
 * Pure Elm Architecture (zero event bus, zero OOP classes, zero shadow state):
 *   `State -> appView(State, send) -> dispatch(Action) -> reducer(State, Action) -> State`
 *   + State subscribers: `syncEngine`, `wtSync.syncPhonemeInput`, `renderDom`
 *   + Single Effect subscriber: `runEffects(action, state, prev)`
 */

import { createAppContext } from './app/context.js';
import { createDomRenderer } from './views/render.js';
import { createEngineSync } from './app/engine-sync.js';
import { createWavetableSync } from './app/wavetable.js';
import { createEffectsRunner } from './app/effects.js';
import { initPhonemeAutocomplete } from './app/phoneme-autocomplete.js';
import { initVoiceLab } from './app/voice-lab.js';
import { initSequencer } from './app/sequencer.js';

const ctx = createAppContext();
const { store, audio } = ctx;

// Mount stateful gesture / cursor / keyboard binders
initPhonemeAutocomplete(ctx);
initVoiceLab(ctx);
initSequencer(ctx);

// Mount state subscribers (run only when state changes) + single post-commit effect subscriber
const renderDom = createDomRenderer(ctx);
const syncEngine = createEngineSync(audio);
const wtSync = createWavetableSync(ctx);
const runEffects = createEffectsRunner(ctx, wtSync);

store.subscribe(syncEngine);
store.subscribe(wtSync.syncPhonemeInput);
store.subscribe(renderDom);
store.subscribeEffects(runEffects);

// Initial boot
const initial = store.getState();
wtSync.syncPhonemeInput(initial);
renderDom(initial);
wtSync.rebuildNow();
