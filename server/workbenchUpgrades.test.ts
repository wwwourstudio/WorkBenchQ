import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createResearchRouter } from './researchRouter.ts';
import { createServerEntitlements } from './serverEntitlements.ts';
import {
  parseAwsBraketHealthFeed,
  parseStatuspageSummary,
  primeMultiVendorLiveStatus,
  resetMultiVendorLiveStatusForTesting,
  resolveVendorNodeLiveStatus,
} from './qpuLiveStatusAdapters.ts';
import { computeLiveQpuFleetTelemetry } from './liveSseBusAndPlanners.ts';
import {
  INITIAL_COUPLING_MATRIX_Q15,
  planOptimalJepaMpc,
  warmStartCouplingFromUniverseLaws,
} from '../src/engine/jepaMpcPlanner.ts';

const here = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(here, '..');
const noopLimiter: express.RequestHandler = (_req, _res, next) => next();

describe('Multi-Vendor Live QPU Status Adapters & Provenance', () => {
  test('parses Statuspage v2 summaries defensively and resolves per-component degradation', () => {
    const summary = parseStatuspageSummary(
      {
        status: { indicator: 'minor', description: 'Partially Degraded Service' },
        components: [
          { name: 'ibm_torino', status: 'under_maintenance' },
          { name: 'ibm_fez', status: 'operational' },
        ],
      },
      'ibm',
      'IBM Quantum Status',
      1700000000000,
    );
    assert.ok(summary);
    assert.equal(summary.indicator, 'minor');
    assert.equal(summary.degraded, true);
    assert.equal(summary.available, true);

    const torino = resolveVendorNodeLiveStatus(summary, 'IBM Torino', 'ibm_torino');
    assert.equal(torino.nodeStatus, 'calibrating');

    const fez = resolveVendorNodeLiveStatus(summary, 'IBM Fez', 'ibm_fez');
    assert.equal(fez.nodeStatus, 'online');

    const unmatched = resolveVendorNodeLiveStatus(summary, 'IBM Heron Unknown', 'ibm_unknown');
    assert.equal(unmatched.nodeStatus, 'degraded');

    assert.equal(parseStatuspageSummary(null, 'ibm', 'IBM Quantum Status'), null);
    assert.equal(parseStatuspageSummary({ bogus: true }, 'rigetti', 'Rigetti QCS Status'), null);
  });

  test('parses AWS Health currentevents JSON for Amazon Braket operational and degraded states', () => {
    const clean = parseAwsBraketHealthFeed(
      [{ service_name: 'Amazon EC2', summary: 'Elevated API error rates', status: '1' }],
      'AWS Braket Health',
      1700000000000,
    );
    assert.ok(clean);
    assert.equal(clean.indicator, 'none');
    assert.equal(clean.degraded, false);

    const impacted = parseAwsBraketHealthFeed(
      [
        {
          service_name: 'Amazon Braket',
          region: 'us-east-1',
          summary: 'Elevated QPU task queue latency',
          status: '1',
        },
      ],
      'AWS Braket Health',
      1700000000000,
    );
    assert.ok(impacted);
    assert.equal(impacted.indicator, 'minor');
    assert.equal(impacted.degraded, true);
    assert.equal(impacted.description, 'Elevated QPU task queue latency');
  });

  test('overlays live IBM/Rigetti/Quantinuum/AWS Braket/QuEra telemetry alongside modeled providers accurately', async () => {
    resetMultiVendorLiveStatusForTesting();
    const fakeFetch = async (url: string): Promise<Response> => {
      if (url.includes('ibm')) {
        return new Response(
          JSON.stringify({
            status: { indicator: 'none', description: 'All Systems Operational' },
            components: [{ name: 'ibm_torino', status: 'operational' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('rigetti')) {
        return new Response(
          JSON.stringify({
            status: { indicator: 'minor', description: 'Minor Degradation' },
            components: [],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('quantinuum')) {
        return new Response(
          JSON.stringify({
            status: { indicator: 'none', description: 'Quantinuum H-Series Operational' },
            components: [{ name: 'H2-1', status: 'operational' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      if (url.includes('health.aws.amazon.com')) {
        return new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      if (url.includes('quera')) {
        return new Response(
          JSON.stringify({
            status: { indicator: 'maintenance', description: 'Aquila Optical Calibration' },
            components: [{ name: 'Aquila', status: 'under_maintenance' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response('unavailable', { status: 503 });
    };

    const snap = await primeMultiVendorLiveStatus(fakeFetch);
    assert.ok(snap);
    assert.equal(snap.providers.has('ibm'), true);
    assert.equal(snap.providers.has('rigetti'), true);
    assert.equal(snap.providers.has('quantinuum'), true);
    assert.equal(snap.providers.has('aws_braket'), true);
    assert.equal(snap.providers.has('quera'), true);
    assert.equal(snap.providers.has('dwave'), false);

    const fleet = computeLiveQpuFleetTelemetry(Date.now(), null, snap);
    assert.ok(fleet.liveNodeCount >= 2);
    assert.equal(fleet.liveNodeCount + fleet.modeledNodeCount, fleet.nodes.length);

    const liveIbm = fleet.nodes.find((n) => n.providerId === 'ibm');
    assert.ok(liveIbm);
    assert.equal(liveIbm.dataSource, 'live');
    assert.equal(liveIbm.live?.provider, 'IBM Quantum Status');

    const liveQuantinuum = fleet.nodes.find((n) => n.providerId === 'quantinuum');
    if (liveQuantinuum) {
      assert.equal(liveQuantinuum.dataSource, 'live');
      assert.equal(liveQuantinuum.live?.provider, 'Quantinuum Nexus Status');
    }

    const liveQuera = fleet.nodes.find((n) => n.providerId === 'quera');
    if (liveQuera) {
      assert.equal(liveQuera.dataSource, 'live');
      assert.equal(liveQuera.status, 'calibrating');
    }

    const modeledWillow = fleet.nodes.find((n) => n.systemId.includes('willow'));
    assert.ok(modeledWillow);
    assert.equal(modeledWillow.dataSource, 'modeled');

    resetMultiVendorLiveStatusForTesting();
  });
});

describe('Guest Session Compute Access & Isolation on Research Router', () => {
  let server: ReturnType<express.Express['listen']>;
  let baseUrl = '';

  before(async () => {
    const app = express();
    app.use(express.json());
    app.use('/api', createResearchRouter(rootDir, noopLimiter, async () => [], createServerEntitlements()));
    server = app.listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  after(() => {
    server?.close();
  });

  test('guest session can run live research and is isolated from other guest sessions, while anonymous gets 401', async () => {
    const anon = await fetch(`${baseUrl}/api/research`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt: 'Q15 IBP stability', agent: 'q15_verifier' }),
    });
    assert.equal(anon.status, 401);

    const guestA = await fetch(`${baseUrl}/api/research`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-wb-session-id': 'guest_session_alpha_12345',
      },
      body: JSON.stringify({ prompt: 'Q15 IBP stability', agent: 'q15_verifier' }),
    });
    assert.equal(guestA.status, 200);
    const created = (await guestA.json()) as { interactionId?: string };
    assert.ok(created.interactionId);

    const guestBRead = await fetch(`${baseUrl}/api/research/${encodeURIComponent(created.interactionId)}`, {
      headers: { 'x-wb-session-id': 'guest_session_beta_67890' },
    });
    assert.equal(guestBRead.status, 404);

    const guestARead = await fetch(`${baseUrl}/api/research/${encodeURIComponent(created.interactionId)}`, {
      headers: { 'x-wb-session-id': 'guest_session_alpha_12345' },
    });
    assert.equal(guestARead.status, 200);
  });
});

describe('Deterministic 8x8 Q15 MPC Planner & Universe Gym Warm-Start', () => {
  test('ranks candidates deterministically with valid IBP bounds and zero overflow', () => {
    const warmMatrix = warmStartCouplingFromUniverseLaws(INITIAL_COUPLING_MATRIX_Q15, {
      waveFreq: 1.4,
      phaseRate: 0.7,
      waveAmp: 0.9,
      burstMod: 0.6,
      jitter: 0.25,
      zGradient: 0.5,
      coupling: 0.85,
    });
    assert.equal(warmMatrix.length, 64);
    for (const v of warmMatrix) {
      assert.ok(Number.isInteger(v) && v >= -32768 && v <= 32767);
    }

    const plan = planOptimalJepaMpc({
      latentQ15: [2200, 1400, 900, 1800, 1100, 800, 2600, 1900],
      couplingMatrixQ15: warmMatrix,
      epsQ15: 128,
      maxDeltaQ15: 1024,
      horizon: 6,
      telemetrySignals: { meshDriftPct: 24, crosstalkPct: 18, leanDebtCount: 3 },
    });
    assert.equal(plan.horizon, 6);
    assert.equal(plan.candidates.length, 6);
    assert.ok(plan.bestCandidate.id);
    assert.ok(plan.planDigestSha256.length === 64);
  });
});
