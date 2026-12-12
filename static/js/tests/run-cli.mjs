/**
 * CLI test runner entry for Node.js / Deno / Bun (`node static/js/tests/run-cli.mjs`).
 * Runs all pure non-DOM suites (Signals, Domain Stores, Studio Controller, Math, 5D Axes, DSP, Embeddings, WAV Export).
 * For full DOM + `lit-html` view/directive/gesture tests, open `http://127.0.0.1:8080/tests.html`.
 */

import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof URL ? input : new URL(String(input), 'http://localhost/');
  if (url.protocol === 'file:') {
    const buf = await fs.readFile(fileURLToPath(url));
    return new Response(buf, { status: 200 });
  }
  return origFetch(input, init);
};

const { runAllTests } = await import('./test-harness.js');
await import('./signals-and-stores.test.js');
await import('./math-and-axes.test.js');
await import('./dsp-and-neural.test.js');
await import('./effects.test.js');

const report = await runAllTests();
for (const r of report.results) {
  const icon = r.ok ? '✓' : '✕';
  console.log(`${icon} [${r.suite}] ${r.name} (${r.ms.toFixed(1)} ms)`);
  if (!r.ok && r.error) console.error(r.error);
}
console.log(`\n${report.passed}/${report.total} passed (${report.durationMs.toFixed(1)} ms)`);
if (report.failed > 0 && typeof process !== 'undefined') process.exitCode = 1;
