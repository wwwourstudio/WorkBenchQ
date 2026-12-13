import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { clampQ15, clampStepQ15, jepaBatchClosedLoopCpu, mulQ15, quantizeQ15 } from '../src/engine/q15.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const vectorsPath = path.resolve(here, '..', 'artifacts', 'q15_conformance_v1.txt');
const lines = fs
  .readFileSync(vectorsPath, 'utf-8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'));
const ints = (s: string) => (s.trim() === '' ? [] : s.split(',').map(Number));

test('conformance file is non-trivial', () => {
  assert.ok(lines.filter((l) => l.startsWith('mul ')).length > 2000);
  assert.ok(lines.filter((l) => l.startsWith('step ')).length > 2000);
  assert.ok(lines.filter((l) => l.startsWith('loop ')).length >= 8);
});

test('mulQ15 matches the cross-runtime vectors bit-for-bit', () => {
  for (const l of lines.filter((x) => x.startsWith('mul '))) {
    const [, a, b, out] = l.split(/\s+/).map(Number);
    assert.equal(mulQ15(a, b), out, l);
  }
});

test('clampStepQ15 matches the cross-runtime vectors bit-for-bit', () => {
  for (const l of lines.filter((x) => x.startsWith('step '))) {
    const [, p, t, a, out] = l.split(/\s+/).map(Number);
    assert.equal(clampStepQ15(p, t, a), out, l);
  }
});

test('jepaBatchClosedLoopCpu reproduces every closed-loop digest', () => {
  for (const l of lines.filter((x) => x.startsWith('loop '))) {
    const [head, state, target, weights, pred, sqErr, accum, diverge, resync, digest] = l.split('|');
    const [, seed, eps, maxSq, minMargin, alpha, cap] = head.trim().split(/\s+/).map(Number);
    const r = jepaBatchClosedLoopCpu(ints(state), ints(target), ints(weights), {
      seedId: seed,
      epsQ15: eps,
      maxSqErrQ15: maxSq,
      minMarginQ15: minMargin,
      clampAlphaQ15: alpha,
      subEpsDriftCapQ15: cap,
    });
    assert.deepEqual(r.predQ15, ints(pred));
    assert.deepEqual(r.sqErrQ15, ints(sqErr));
    assert.deepEqual(r.subEpsAccumQ15, ints(accum));
    assert.deepEqual(r.divergeMask, ints(diverge));
    assert.deepEqual(r.resyncMask, ints(resync));
    assert.equal(r.digestHex, digest.trim());
  }
});

test('golden vector digest in artifacts matches the TypeScript kernel', () => {
  const golden = JSON.parse(
    fs.readFileSync(path.resolve(here, '..', 'artifacts', 'q15_golden_vectors.json'), 'utf-8'),
  );
  const e = golden.envelope;
  const r = jepaBatchClosedLoopCpu(golden.state_q15, golden.target_q15, golden.weights_q15, {
    seedId: e.seed_id,
    epsQ15: e.eps_q15,
    maxSqErrQ15: e.max_sq_err_q15,
    minMarginQ15: e.min_margin_q15,
    clampAlphaQ15: e.clamp_alpha_q15,
    subEpsDriftCapQ15: e.sub_eps_drift_cap_q15,
  });
  assert.equal(r.digestHex, golden.expected.digest_hex);
});

test('clampQ15 saturates instead of wrapping beyond 32 bits', () => {
  assert.equal(clampQ15(3e9), 32767);
  assert.equal(clampQ15(-3e9), -32768);
  assert.equal(clampQ15(Number.POSITIVE_INFINITY), 32767);
  assert.equal(clampQ15(Number.NaN), 0);
  assert.equal(Object.is(clampQ15(-0.4), 0), true);
  assert.equal(quantizeQ15(0.5), 1);
  assert.equal(quantizeQ15(-0.5), 0);
});

test('POST /api/jepa-shard serves the conformance kernel (golden digest)', async () => {
  const express = (await import('express')).default;
  const { createJepaShardRouter } = await import('./jepaShardRouter.ts');
  const golden = JSON.parse(
    fs.readFileSync(path.resolve(here, '..', 'artifacts', 'q15_golden_vectors.json'), 'utf-8'),
  );
  const app = express();
  app.use(express.json());
  app.use(createJepaShardRouter(path.resolve(here, '..'), (_req, _res, next) => next()));
  const server = app.listen(0);
  try {
    const { port } = server.address() as import('node:net').AddressInfo;
    const e = golden.envelope;
    const res = await fetch(`http://127.0.0.1:${port}/api/jepa-shard`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        q15_wire_format: 'i32_v1',
        domain_hash: 'conformance',
        window_nonce: 1,
        eps_q15: e.eps_q15,
        max_sq_err_q15: e.max_sq_err_q15,
        min_margin_q15: e.min_margin_q15,
        clamp_alpha_q15: e.clamp_alpha_q15,
        sub_eps_drift_cap_q15: e.sub_eps_drift_cap_q15,
        seed_id: e.seed_id,
        state_q15: golden.state_q15,
        target_q15: golden.target_q15,
        weights_q15: golden.weights_q15,
      }),
    });
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, unknown>;
    assert.equal(body.digest_hex, golden.expected.digest_hex);
    assert.deepEqual(body.pred_q15, golden.expected.pred_q15);
  } finally {
    server.close();
  }
});
