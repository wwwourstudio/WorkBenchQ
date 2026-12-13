/**
 * Canonical Q15 fixed-point kernel for TypeScript (browser and server).
 *
 * This is the single TypeScript implementation of the arithmetic specified in
 * `lean/Library/Core/Q15Bounds.lean`. Every TypeScript caller imports from here;
 * do not re-implement these functions elsewhere.
 *
 * Parity with Lean, Python (`python/q15_core.py`), Rust (`rust/workbench-qpu/src/lib.rs`)
 * and WGSL is checked by `artifacts/q15_conformance_v1.txt`, which every runtime's test
 * suite replays (see `server/q15Conformance.test.ts`).
 *
 * Contract: integer inputs, Q15 state and targets in [-32768, 32767], gains in [0, 32767].
 */

export const Q15_MIN = -32768;
export const Q15_MAX = 32767;
export const Q15_HALF = 16384;

/**
 * Saturating clamp of an integer into [lo, hi] (Lean `clampQ15`).
 * Non-integers truncate toward zero; NaN maps to 0; ±Infinity saturates.
 * Unlike `x | 0`, values beyond ±2^31 saturate instead of wrapping.
 */
export function clampQ15(x: number, lo = Q15_MIN, hi = Q15_MAX): number {
  if (Number.isNaN(x)) return lo <= 0 && 0 <= hi ? 0 : lo;
  const xi = Math.trunc(x);
  if (xi < lo) return lo;
  if (xi > hi) return hi;
  return xi === 0 ? 0 : xi; // normalise -0
}

/**
 * Float-to-Q15 quantisation: round to nearest (ties toward +∞, like `Math.round`), then
 * saturate. Use this for converting real-valued ratios; use `clampQ15` for Q15 integers.
 */
export function quantizeQ15(x: number, lo = Q15_MIN, hi = Q15_MAX): number {
  return clampQ15(Math.round(x), lo, hi);
}

/** Pre-clamped, round-half-up, saturating Q15 product (Lean `mulQ15`). */
export function mulQ15(a: number, b: number): number {
  const ca = clampQ15(a);
  const cb = clampQ15(b);
  // |ca*cb + HALF| <= 2^30 + 2^14 < 2^31 (Lean `mulQ15_no_i32_overflow`), so `>>` is exact floor division.
  return clampQ15((ca * cb + Q15_HALF) >> 15);
}

/** Saturating Q15 addition (Lean `addQ15`). */
export function addQ15(a: number, b: number): number {
  return clampQ15(a + b);
}

/** Clamped affine step of `pred` toward `target` with gain `alphaQ15` (Lean `clampStepQ15`). */
export function clampStepQ15(pred: number, target: number, alphaQ15: number): number {
  const cp = clampQ15(pred);
  const ct = clampQ15(target);
  const ca = clampQ15(alphaQ15, 0, Q15_MAX);
  const diff = clampQ15(ct - cp);
  return clampQ15(cp + mulQ15(diff, ca));
}

/** 32-bit avalanche mixer shared with WGSL/Rust/Python digests. */
export function mixU32(a: number, b: number): number {
  let x = ((a >>> 0) ^ Math.imul(b >>> 0, 2654435761)) >>> 0;
  x = Math.imul((x ^ (x >>> 16)) >>> 0, 2246822519) >>> 0;
  x = Math.imul((x ^ (x >>> 13)) >>> 0, 3266489917) >>> 0;
  return (x ^ (x >>> 16)) >>> 0;
}

export interface ShardEnvelopeQ15 {
  epsQ15: number;
  maxSqErrQ15: number;
  minMarginQ15: number;
  clampAlphaQ15: number;
  subEpsDriftCapQ15: number;
  seedId: number;
}

export interface ClosedLoopLane {
  idx: number;
  target: number;
  nextPred: number;
  absRes: number;
  sqErr: number;
  margin: number;
  isDivergent: boolean;
  needsResync: boolean;
}

export interface ClosedLoopResult {
  predQ15: number[];
  sqErrQ15: number[];
  subEpsAccumQ15: number[];
  divergeMask: number[];
  resyncMask: number[];
  digestWords: number[];
  digestHex: string;
}

/**
 * Bit-exact CPU mirror of WGSL `jepa_batch_closed_loop`, Rust `jepa_batch_closed_loop_cpu`
 * and Python `jepa_batch_closed_loop_cpu`. `onLane` lets callers gather statistics
 * without duplicating the kernel.
 */
export function jepaBatchClosedLoopCpu(
  stateQ15: readonly number[],
  targetQ15: readonly number[],
  weightsQ15: readonly number[],
  env: ShardEnvelopeQ15,
  subEpsAccumInit?: readonly number[],
  onLane?: (lane: ClosedLoopLane) => void,
): ClosedLoopResult {
  const n = stateQ15.length;
  const dim = Math.max(1, weightsQ15.length);
  const cap = Math.max(0, Math.trunc(env.subEpsDriftCapQ15));
  const maskWords = Math.ceil(n / 32);
  const divergeMask = new Array<number>(maskWords).fill(0);
  const resyncMask = new Array<number>(maskWords).fill(0);
  const digestWords = new Array<number>(8).fill(0);
  const predQ15 = new Array<number>(n).fill(0);
  const sqErrQ15 = new Array<number>(n).fill(0);
  const subEpsAccumQ15 =
    subEpsAccumInit && subEpsAccumInit.length === n ? [...subEpsAccumInit] : new Array<number>(n).fill(0);
  const seed = env.seedId >>> 0;

  for (let idx = 0; idx < n; idx++) {
    const s = clampQ15(stateQ15[idx]);
    const tgt = clampQ15(targetQ15[idx]);
    const w = clampQ15(weightsQ15[idx % dim] ?? 0);

    const nextPred = clampStepQ15(mulQ15(s, w), tgt, env.clampAlphaQ15);
    const residual = clampQ15(tgt - nextPred);
    const absRes = residual < 0 ? -residual : residual;
    const sqErr = clampQ15((residual * residual + Q15_HALF) >> 15, 0, Q15_MAX);
    const margin = clampQ15(Q15_MAX - absRes);

    const nextAccumRaw = subEpsAccumQ15[idx] + residual;
    const subEpsTripped = nextAccumRaw < -cap || nextAccumRaw > cap;
    const nextAccum = subEpsTripped ? 0 : clampQ15(nextAccumRaw, -cap, cap);

    const isDivergent = absRes > env.epsQ15;
    const needsResync = sqErr > env.maxSqErrQ15 || margin < env.minMarginQ15 || subEpsTripped;

    predQ15[idx] = nextPred;
    sqErrQ15[idx] = sqErr;
    subEpsAccumQ15[idx] = nextAccum;

    const wordIdx = idx >> 5;
    const bitMask = (1 << (idx & 31)) >>> 0;
    if (isDivergent) divergeMask[wordIdx] = (divergeMask[wordIdx] | bitMask) >>> 0;
    if (needsResync) resyncMask[wordIdx] = (resyncMask[wordIdx] | bitMask) >>> 0;

    const packedState = mixU32(nextPred >>> 0, sqErr >>> 0);
    const flags = (isDivergent ? 1 : 0) | (needsResync ? 2 : 0);
    const laneDigest = mixU32((packedState ^ flags) >>> 0, ((idx ^ seed) + 0x9e3779b9) >>> 0);
    digestWords[idx & 7] = (digestWords[idx & 7] ^ laneDigest) >>> 0;

    onLane?.({ idx, target: tgt, nextPred, absRes, sqErr, margin, isDivergent, needsResync });
  }

  const digestHex = digestWords.map((w) => (w >>> 0).toString(16).padStart(8, '0')).join('');
  return { predQ15, sqErrQ15, subEpsAccumQ15, divergeMask, resyncMask, digestWords, digestHex };
}
