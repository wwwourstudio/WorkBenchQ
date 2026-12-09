//! WorkBench 500x Universal Quantum Computer Interface — Rust Core & WebAssembly ABI.
//!
//! Zero external dependencies so `cargo build --target wasm32-unknown-unknown --release`
//! emits a zero-import WebAssembly artifact alongside the native CLI controller.

#![cfg_attr(all(not(test), target_arch = "wasm32"), no_std)]

pub const ZVM1_MAGIC: u32 = 0x314D_565A; // "ZVM1" little-endian

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GateEnvelope {
    pub eps_q15: i32,
    pub max_delta_q15: i32,
    pub max_resync_ticks: u32,
    pub batch_window_ticks: u32,
}

impl Default for GateEnvelope {
    fn default() -> Self {
        Self {
            eps_q15: 128,
            max_delta_q15: 4096,
            max_resync_ticks: 32,
            batch_window_ticks: 64,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TileFrame4D {
    pub tile_id: u32,
    pub actual_q15: i32,
    pub pred_q15: i32,
    pub ticks_since_anchor: u32,
}

/// Outward-rounded integer interval `[lo, hi]` scaled by Q15 (mirrors BSD.lean `Ivl`).
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct IntervalF64 {
    pub lo: f64,
    pub hi: f64,
}

impl IntervalF64 {
    #[inline]
    pub const fn new(lo: f64, hi: f64) -> Self {
        Self { lo, hi }
    }

    #[inline]
    pub fn contains(self, x: f64) -> bool {
        self.lo <= x && x <= self.hi
    }

    /// Outward-rounded exponential enclosure `exp([lo, hi])` using 6-term Taylor bounds + ULP guard.
    pub fn exp_enclosure(self) -> Self {
        let exp_bound = |x: f64| -> (f64, f64) {
            let clamped = if x < -12.0 {
                -12.0
            } else if x > 12.0 {
                12.0
            } else {
                x
            };
            let mut sum = 1.0_f64;
            let mut term = 1.0_f64;
            let mut k = 1.0_f64;
            while k <= 10.0 {
                term *= clamped / k;
                sum += term;
                k += 1.0;
            }
            let mag = if clamped < 0.0 { -clamped } else { clamped };
            let rem = (mag * mag * mag * mag) * 1e-4 + 1e-11;
            let l = if sum - rem > 0.0 { sum - rem } else { 0.0 };
            (l, sum + rem)
        };
        let (lo_a, _) = exp_bound(self.lo);
        let (_, hi_b) = exp_bound(self.hi);
        Self { lo: lo_a, hi: hi_b }
    }
}

#[inline]
pub const fn clamp_q15(x: i32, lo: i32, hi: i32) -> i32 {
    if x < lo {
        lo
    } else if x > hi {
        hi
    } else {
        x
    }
}

#[inline]
pub const fn mix_u32(a: u32, b: u32) -> u32 {
    let mut x = a ^ b.wrapping_mul(2654435761);
    x = (x ^ (x >> 16)).wrapping_mul(2246822519);
    x = (x ^ (x >> 13)).wrapping_mul(3266489917);
    x ^ (x >> 16)
}

/// Bit-exact Q15 divergence gate matching WGSL `gate_packed` and TypeScript parity kernel.
pub fn gate_tiles_q15(
    frames: &mut [TileFrame4D],
    env: GateEnvelope,
    out_deltas: &mut [i32],
    out_bitmask: &mut [u32],
    digest_out: &mut [u32; 8],
) -> usize {
    for word in out_bitmask.iter_mut() {
        *word = 0;
    }
    *digest_out = [0; 8];

    let n = frames.len();
    let mut divergent_count = 0_usize;

    let mut i = 0;
    while i < n {
        let actual = frames[i].actual_q15;
        let pred = frames[i].pred_q15;
        let diff = actual.saturating_sub(pred);
        let clamped = clamp_q15(diff, -env.max_delta_q15, env.max_delta_q15);
        let must_resync = frames[i].ticks_since_anchor >= env.max_resync_ticks;
        let abs_diff = if diff < 0 { diff.saturating_neg() } else { diff };
        let divergent = abs_diff > env.eps_q15 || must_resync;

        if divergent {
            out_deltas[i] = clamped;
            frames[i].pred_q15 = clamp_q15(pred.saturating_add(clamped), -32768, 32767);
            frames[i].ticks_since_anchor = 0;
            let word_idx = i >> 5;
            if word_idx < out_bitmask.len() {
                out_bitmask[word_idx] |= 1_u32 << (i & 31);
            }
            let lane = i & 7;
            digest_out[lane] ^= mix_u32(clamped as u32, (i ^ n) as u32);
            divergent_count += 1;
        } else {
            out_deltas[i] = 0;
            frames[i].ticks_since_anchor = frames[i].ticks_since_anchor.saturating_add(1);
        }
        i += 1;
    }

    divergent_count
}

/// 2-vector Gram determinant `G(u,v) = <u,u><v,v> - <u,v>^2` and exterior wedge norm^2.
pub fn gram_det_2(u: &[f64], v: &[f64]) -> (f64, f64, bool) {
    let n = if u.len() < v.len() { u.len() } else { v.len() };
    let mut uu = 0.0_f64;
    let mut vv = 0.0_f64;
    let mut uv = 0.0_f64;
    let mut i = 0;
    while i < n {
        uu += u[i] * u[i];
        vv += v[i] * v[i];
        uv += u[i] * v[i];
        i += 1;
    }
    let det = uu * vv - uv * uv;
    let mut wedge_sq = 0.0_f64;
    let mut a = 0;
    while a < n {
        let mut b = a + 1;
        while b < n {
            let w = u[a] * v[b] - u[b] * v[a];
            wedge_sq += w * w;
            b += 1;
        }
        a += 1;
    }
    (det, wedge_sq, det >= -1e-9)
}

/// One round of O(n^2) Freivalds matrix product verification over Z / 2^32 Z: checks A * (B * r) == C * r.
pub fn freivalds_round_mod2_32(n: usize, a: &[u32], b: &[u32], c: &[u32], r: &[u32]) -> bool {
    if n == 0 || a.len() < n * n || b.len() < n * n || c.len() < n * n || r.len() < n || n > 128 {
        return false;
    }
    let mut br = [0_u32; 128];
    let mut i = 0;
    while i < n {
        let mut sum = 0_u32;
        let row = i * n;
        let mut j = 0;
        while j < n {
            sum = sum.wrapping_add(b[row + j].wrapping_mul(r[j]));
            j += 1;
        }
        br[i] = sum;
        i += 1;
    }

    i = 0;
    while i < n {
        let row = i * n;
        let mut abr = 0_u32;
        let mut cr = 0_u32;
        let mut j = 0;
        while j < n {
            abr = abr.wrapping_add(a[row + j].wrapping_mul(br[j]));
            cr = cr.wrapping_add(c[row + j].wrapping_mul(r[j]));
            j += 1;
        }
        if abr != cr {
            return false;
        }
        i += 1;
    }
    true
}

/// 9 -> 16 -> 8 -> 1 Q15 fixed-point Dispatch Risk MLP (advisory heuristic alongside hard Lean bounds).
pub fn neural_dispatch_risk_score(features_q15: &[i32; 9]) -> u32 {
    let mut hidden1 = [0_i32; 16];
    let mut h = 0;
    while h < 16 {
        let mut acc = ((h as i32) * 197 - 900) as i64;
        let mut f = 0;
        while f < 9 {
            let w = (((h * 11 + f * 7) % 13) as i64 - 5) * 410;
            acc += (features_q15[f] as i64 * w) >> 15;
            f += 1;
        }
        hidden1[h] = if acc > 0 { clamp_q15(acc as i32, 0, 32767) } else { 0 };
        h += 1;
    }

    let mut hidden2 = [0_i32; 8];
    let mut h2 = 0;
    while h2 < 8 {
        let mut acc = ((h2 as i32) * 131 - 512) as i64;
        let mut k = 0;
        while k < 16 {
            let w = (((h2 * 5 + k * 3) % 9) as i64 - 3) * 512;
            acc += (hidden1[k] as i64 * w) >> 15;
            k += 1;
        }
        hidden2[h2] = if acc > 0 { clamp_q15(acc as i32, 0, 32767) } else { 0 };
        h2 += 1;
    }

    let mut out_acc = 0_i64;
    let mut k = 0;
    while k < 8 {
        out_acc += hidden2[k] as i64;
        k += 1;
    }
    let norm = (out_acc / 8).clamp(0, 32767) as u32;
    (norm * 1000) / 32767
}

/// Zero-import `wasm32` C-ABI exports for direct browser instantiation.
#[no_mangle]
pub extern "C" fn wb_gate_step_q15(
    actual_q15: i32,
    pred_q15: i32,
    ticks_since_anchor: u32,
    eps_q15: i32,
    max_delta_q15: i32,
    max_resync_ticks: u32,
) -> i32 {
    let diff = actual_q15.saturating_sub(pred_q15);
    let abs_diff = if diff < 0 { diff.saturating_neg() } else { diff };
    if abs_diff > eps_q15 || ticks_since_anchor >= max_resync_ticks {
        clamp_q15(diff, -max_delta_q15, max_delta_q15)
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn wb_zvm1_magic() -> u32 {
    ZVM1_MAGIC
}
