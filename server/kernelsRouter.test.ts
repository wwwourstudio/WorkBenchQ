import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { after, before, describe, test } from 'node:test';
import path from 'path';
import { fileURLToPath } from 'url';
import express from 'express';
import { gateResidual3, type ZeptoEnvelope, type ZeptoTransition } from '../src/engine/zeptoWire.ts';
import { createKernelsRouter, createMemoryKernelStore, seedKernels } from './kernelsRouter.ts';
import { createZeptoProver } from './zeptoProver.ts';

/**
 * Kernels of Truth registry against the real Groth16 prover and verifier: a run can only solve or
 * discover a kernel with a receipt that verifies, credit is the solver's choice, and bounties are
 * pledges that never charge anything.
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env: ZeptoEnvelope = { maxDeltaQ15: 384, epsQ15: 96 };

/** A window where `silent` of `lanes` lanes are predicted within eps and the rest are far off. */
function window(lanes: number, silent: number, offset = 0): ZeptoTransition[] {
  return Array.from({ length: lanes }, (_, i) => {
    const pred = 1000 + 37 * i + offset;
    const actual = i < silent ? pred + 40 : pred + 900;
    return { pred, actual, code: gateResidual3(pred, actual, env) };
  });
}

describe('Kernels of Truth registry', () => {
  const prover = createZeptoProver(root);
  let base = '';
  let server: ReturnType<express.Express['listen']>;
  let signedIn: string | null = null;

  before(async () => {
    const app = express();
    app.use(
      '/api/kernels',
      createKernelsRouter({
        store: createMemoryKernelStore(seedKernels(1_000)),
        verifier: prover,
        identify: async () => (signedIn ? { uid: signedIn } : null),
        limiter: (_req, _res, next) => next(),
      }),
    );
    server = app.listen(0);
    await new Promise((r) => server.once('listening', r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/kernels`;
  });
  after(() => {
    server.close();
    prover.close();
  });

  const post = async (url: string, body: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}${url}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
    return { status: res.status, data: (await res.json()) as Record<string, any> };
  };

  async function receiptFor(ts: ZeptoTransition[], seq: number) {
    const r = await prover.prove({ seq, envelope: env, transitions: ts });
    return {
      proof: r.proof,
      publicSignals: r.publicSignals,
      envelope: env,
      seq,
      prevStates: ts.map((t) => t.pred),
      codes: ts.map((t) => t.code),
      checks: { guardrail: true },
    };
  }

  test('lists the seeded open kernels without any user ids', async () => {
    const res = await fetch(base);
    const { kernels } = (await res.json()) as { kernels: Record<string, unknown>[] };
    assert.equal(kernels.length, 3);
    assert.ok(kernels.every((k) => k.status === 'open'));
    const json = JSON.stringify(kernels);
    for (const field of ['solverUid', 'posterUid', 'claimSecretHash', 'hunterSeen', 'receiptDigest']) {
      assert.ok(!json.includes(field), `${field} must not be public`);
    }
  });

  test('hunting marks a kernel in progress', async () => {
    const { data } = await post('/kot-seed-silent90-eps96/hunt', {}, { 'x-wb-session-id': 'session-a' });
    assert.equal(data.kernel.status, 'in_progress');
    assert.equal(data.kernel.hunters, 1);
  });

  test('bounties need sign-in, are range-checked, and are never charged', async () => {
    signedIn = null;
    assert.equal((await post('/kot-seed-silent90-eps96/bounties', { amountCents: 5000 })).status, 401);
    signedIn = 'uid-sponsor';
    assert.equal((await post('/kot-seed-silent90-eps96/bounties', { amountCents: 50 })).status, 400);
    const ok = await post('/kot-seed-silent90-eps96/bounties', { amountCents: 5000, credit: 'username', displayName: 'Ada' });
    assert.equal(ok.status, 201);
    assert.deepEqual(ok.data.bounty.payment, { provider: null, charged: false });
    assert.equal(ok.data.bounty.sponsor, 'Ada');
    assert.equal(ok.data.bounty.state, 'pledged');
    signedIn = null;
  });

  test('a forged receipt solves nothing', async () => {
    const claim = await receiptFor(window(32, 32), 1);
    const forged = [...claim.publicSignals];
    forged[1] = (BigInt(forged[1]) + 1n).toString();
    const res = await post('/claim', { ...claim, publicSignals: forged });
    assert.equal(res.status, 422);
    const listed = (await (await fetch(base)).json()) as { kernels: { status: string }[] };
    assert.ok(listed.kernels.every((k) => k.status !== 'solved'));
  });

  test('a mostly-noisy window is not a kernel', async () => {
    const res = await post('/claim', await receiptFor(window(32, 8), 2));
    assert.equal(res.data.outcome, 'not_a_kernel');
  });

  test('a verified receipt solves the matching open kernel, awards its bounties, and the solver picks credit', async () => {
    signedIn = 'uid-solver';
    const claim = await receiptFor(window(32, 32), 3);
    const res = await post('/claim', claim);
    assert.equal(res.status, 201);
    assert.equal(res.data.outcome, 'solved');
    assert.equal(res.data.kernel.id, 'kot-seed-silent90-eps96');
    assert.equal(res.data.kernel.status, 'solved');
    assert.equal(res.data.kernel.solvedBy, 'Anonymous', 'anonymous until the solver chooses');
    assert.equal(res.data.kernel.proof.snark, 'verified');
    assert.ok(res.data.kernel.bounties.every((b: { state: string }) => b.state === 'awarded'));
    assert.equal(res.data.canUseUsername, true);

    // Replaying the same receipt is refused.
    assert.equal((await post('/claim', claim)).status, 409);

    // Someone without the claim secret cannot set the credit.
    assert.equal((await post('/kot-seed-silent90-eps96/credit', { claimSecret: 'nope', mode: 'anonymous' })).status, 403);
    // A different signed-in user with the secret still cannot put a name on it.
    signedIn = 'uid-other';
    const stolen = await post('/kot-seed-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'username', displayName: 'Mallory' });
    assert.equal(stolen.status, 401);
    signedIn = 'uid-solver';
    const named = await post('/kot-seed-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'username', displayName: 'Nathan' });
    assert.equal(named.data.kernel.solvedBy, 'Nathan');
    const anon = await post('/kot-seed-silent90-eps96/credit', { claimSecret: res.data.claimSecret, mode: 'anonymous' });
    assert.equal(anon.data.kernel.solvedBy, 'Anonymous');
    signedIn = null;

    assert.equal((await post('/kot-seed-silent90-eps96/bounties', { amountCents: 5000 }, {})).status, 401);
  });

  test('a regime no kernel targets becomes a new discovered kernel, then is known', async () => {
    // 24 of 32 silent = 75%: below every open target, so it is a new kernel in the 70% bucket.
    const res = await post('/claim', await receiptFor(window(32, 24, 5), 4));
    assert.equal(res.status, 201);
    assert.equal(res.data.outcome, 'discovered');
    assert.equal(res.data.kernel.fingerprint, 'q15/m384/eps96/silent70');
    assert.equal(res.data.canUseUsername, false, 'signed-out solvers can only be anonymous');
    const again = await post('/claim', await receiptFor(window(32, 24, 9), 5));
    assert.equal(again.data.outcome, 'known');
  });

  test('posting an open kernel needs sign-in and a valid target', async () => {
    const body = { title: 'Tight window', statement: 'Keep 95% silent at eps 32 on 64 lanes.', target: { maxEpsQ15: 32, minSilentPct: 95, minLanes: 64 } };
    assert.equal((await post('', body)).status, 401);
    signedIn = 'uid-poster';
    assert.equal((await post('', { ...body, target: { maxEpsQ15: 32, minSilentPct: 10, minLanes: 64 } })).status, 400);
    const ok = await post('', { ...body, credit: 'username', displayName: 'Grace' });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.kernel.postedBy, 'Grace');
    assert.equal(ok.data.kernel.status, 'open');
    signedIn = null;
  });
});
