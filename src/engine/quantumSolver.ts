import type { QubitBlochState, QuantumCircuitPreset, QuantumSolverResult } from '../types/workbench.ts';
import { preprocessOpenQasmControlFlow } from './qirCompiler.ts';

export const QUANTUM_CIRCUIT_PRESETS: QuantumCircuitPreset[] = [
  {
    id: 'qaoa_maxcut_6q',
    name: 'QAOA MaxCut Ring (6Q)',
    category: 'QAOA',
    numQubits: 6,
    gateCount: 27,
    errorThresholdPct: 0.45,
    description: '2-layer alternating cost/mixer ansatz finding maximum cut partitions on a 6-node hardware graph.',
    qasm: `OPENQASM 3.0;
qubit[6] q;
h q[0]; h q[1]; h q[2]; h q[3]; h q[4]; h q[5];
cx q[0], q[1]; rz(0.78) q[1]; cx q[0], q[1];
cx q[1], q[2]; rz(0.78) q[2]; cx q[1], q[2];
cx q[2], q[3]; rz(0.78) q[3]; cx q[2], q[3];
cx q[3], q[4]; rz(0.78) q[4]; cx q[3], q[4];
cx q[4], q[5]; rz(0.78) q[5]; cx q[4], q[5];
rx(1.15) q[0]; rx(1.15) q[1]; rx(1.15) q[2]; rx(1.15) q[3]; rx(1.15) q[4]; rx(1.15) q[5];`,
  },
  {
    id: 'vqe_h2_4q',
    name: 'VQE H2 Ground-State Ansatz (4Q)',
    category: 'VQE',
    numQubits: 4,
    gateCount: 13,
    errorThresholdPct: 0.85,
    description: 'Hardware-efficient UCCSD-inspired variational trial preparing entangled molecular orbitals.',
    qasm: `OPENQASM 3.0;
qubit[4] q;
x q[0]; x q[1];
ry(0.62) q[0]; ry(-0.44) q[1]; ry(0.31) q[2]; ry(-0.28) q[3];
cx q[0], q[1]; cx q[1], q[2]; cx q[2], q[3];
rz(0.54) q[2]; ry(0.41) q[3];
cx q[2], q[3]; cx q[1], q[2];`,
  },
  {
    id: 'ghz_entangle_6q',
    name: 'GHZ Parity Anchor (6Q)',
    category: 'Entanglement',
    numQubits: 6,
    gateCount: 6,
    errorThresholdPct: 1.25,
    description: 'Maximal 6-qubit Greenberger-Horne-Zeilinger superposition testing global parity correlation.',
    qasm: `OPENQASM 3.0;
qubit[6] q;
h q[0];
cx q[0], q[1];
cx q[1], q[2];
cx q[2], q[3];
cx q[3], q[4];
cx q[4], q[5];`,
  },
  {
    id: 'grover_oracle_5q',
    name: 'Grover Phase Oracle (5Q)',
    category: 'Oracle',
    numQubits: 5,
    gateCount: 29,
    errorThresholdPct: 0.35,
    description: 'Marked-state phase flip and diffusion amplification across a 32-state register.',
    qasm: `OPENQASM 3.0;
qubit[5] q;
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];
z q[4]; cz q[0], q[4]; cz q[2], q[4];
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];
x q[0]; x q[1]; x q[2]; x q[3]; x q[4];
cz q[0], q[4];
x q[0]; x q[1]; x q[2]; x q[3]; x q[4];
h q[0]; h q[1]; h q[2]; h q[3]; h q[4];`,
  },
  {
    id: 'surface_d3_8q',
    name: 'Surface-Code d=3 Parity (8Q)',
    category: 'QEC',
    numQubits: 8,
    gateCount: 13,
    errorThresholdPct: 1.0,
    description: 'Data + ancilla stabilizer parity extraction gadget preparing syndrome readout for QEC decoding.',
    qasm: `OPENQASM 3.0;
qubit[8] q;
h q[0]; ry(0.24) q[2]; h q[4];
h q[6]; h q[7];
cx q[0], q[6]; cx q[1], q[6]; cx q[2], q[6];
cx q[3], q[7]; cx q[4], q[7]; cx q[5], q[7];
h q[6]; h q[7];`,
  },
];

export interface ParsedQasmOp {
  gate: string;
  targets: number[];
  angle?: number;
  params?: number[];
}

export interface StatevectorSimulationOutput {
  numQubits: number;
  dim: number;
  ops: ParsedQasmOp[];
  re: Float64Array;
  im: Float64Array;
  probs: Float64Array;
  depth: number;
  expectationZ: number;
  warnings: string[];
}

export interface ZneRichardsonResult {
  noiseScaleFactors: [1, 3, 5];
  richardsonCoeffs: [number, number, number];
  foldedGateCounts: { scale1: number; scale3: number; scale5: number };
  idealExpectationZ: number;
  expectationByScale: { scale1: number; scale3: number; scale5: number };
  extrapolatedExpectationZ: number;
  noisyProbabilitiesScale1: Float64Array;
  extrapolatedProbabilities: Float64Array;
  simulationMode: 'exact_density_depolarizing' | 'monte_carlo_pauli';
}

function parseQasmAngle(raw?: string): number | undefined {
  if (raw === undefined) return undefined;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, '');
  if (!cleaned) return undefined;
  const numeric = Number(cleaned);
  if (Number.isFinite(numeric)) return numeric;

  const piMatch = cleaned.match(/^([+-]?(?:\d*\.?\d+)?)(\*?)pi(?:\/(\d*\.?\d+))?$/);
  if (!piMatch) return undefined;

  let coeff = 1;
  if (piMatch[1] === '-') coeff = -1;
  else if (piMatch[1] && piMatch[1] !== '+') coeff = Number(piMatch[1]);
  const div = piMatch[3] ? Number(piMatch[3]) : 1;
  if (!Number.isFinite(coeff) || !Number.isFinite(div) || div === 0) return undefined;
  return (coeff * Math.PI) / div;
}

export function parseQasm(qasmText: string): { numQubits: number; ops: ParsedQasmOp[]; warnings: string[] } {
  const warnings: string[] = [];
  let maxQubit = 1;
  const ops: ParsedQasmOp[] = [];

  const statements = qasmText
    .replace(/\r/g, '')
    .split(/[;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0 && !s.startsWith('//') && !s.startsWith('OPENQASM'));

  for (const stmt of statements) {
    const declMatch = stmt.match(/^(?:qubit|qreg)\s*\[\s*(\d+)\s*\]/i);
    if (declMatch) {
      maxQubit = Math.max(maxQubit, Math.min(10, parseInt(declMatch[1], 10)));
      continue;
    }

    if (
      /^include\s+/i.test(stmt) ||
      /^(?:bit|creg)\s*(?:\[\s*\d+\s*\])?\s+/i.test(stmt) ||
      /^barrier\b/i.test(stmt) ||
      /^measure\b/i.test(stmt) ||
      /=\s*measure\b/i.test(stmt)
    ) {
      continue;
    }

    const opMatch = stmt.match(/^([a-zA-Z0-9]+)(?:\(\s*([^)]+)\s*\))?\s+(.+)$/);
    if (!opMatch) {
      warnings.push(`Skipped unrecognized line: "${stmt}"`);
      continue;
    }

    const gate = opMatch[1].toLowerCase();
    let angle: number | undefined;
    let params: number[] | undefined;
    if (opMatch[2] !== undefined) {
      const parts = opMatch[2].split(',').map((p) => parseQasmAngle(p));
      if (parts.some((p) => p === undefined)) {
        warnings.push(`Unsupported angle expression "${opMatch[2]}" on gate ${gate}; defaulted to pi/2`);
      }
      params = parts.map((p) => (p === undefined ? Math.PI / 2 : p));
      angle = params[0];
    }
    const argsRaw = opMatch[3].split(',').map((a) => a.trim());
    const targets: number[] = [];

    for (const arg of argsRaw) {
      const qm = arg.match(/(\d+)/);
      if (qm) {
        const qIdx = parseInt(qm[1], 10);
        if (qIdx >= 0 && qIdx < 10) {
          targets.push(qIdx);
          maxQubit = Math.max(maxQubit, qIdx + 1);
        }
      }
    }

    if (targets.length > 0) {
      ops.push({ gate, targets, angle, params });
    }
  }

  return {
    numQubits: Math.min(10, Math.max(2, maxQubit)),
    ops,
    warnings,
  };
}

function applySingleQubitMatrix(
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
  target: number,
  u00r: number,
  u00i: number,
  u01r: number,
  u01i: number,
  u10r: number,
  u10i: number,
  u11r: number,
  u11i: number,
) {
  const n = 1 << numQubits;
  const bit = 1 << (numQubits - 1 - target);
  for (let i = 0; i < n; i++) {
    if ((i & bit) !== 0) continue;
    const j = i | bit;
    const ar = re[i];
    const ai = im[i];
    const br = re[j];
    const bi = im[j];

    re[i] = u00r * ar - u00i * ai + (u01r * br - u01i * bi);
    im[i] = u00r * ai + u00i * ar + (u01r * bi + u01i * br);
    re[j] = u10r * ar - u10i * ai + (u11r * br - u11i * bi);
    im[j] = u10r * ai + u10i * ar + (u11r * bi + u11i * br);
  }
}

export function applyParsedOpToStatevector(
  re: Float64Array,
  im: Float64Array,
  numQubits: number,
  op: ParsedQasmOp,
  qubitDepth?: Int32Array,
  warnings?: string[],
): void {
  const dim = 1 << numQubits;
  const invSqrt2 = Math.SQRT1_2;
  const q0 = op.targets[0];
  const q1 = op.targets[1];
  const q2 = op.targets[2];
  if (q0 === undefined || q0 < 0 || q0 >= numQubits) return;

  switch (op.gate) {
    case 'h':
      applySingleQubitMatrix(re, im, numQubits, q0, invSqrt2, 0, invSqrt2, 0, invSqrt2, 0, -invSqrt2, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'x':
      applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 1, 0, 1, 0, 0, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'y':
      applySingleQubitMatrix(re, im, numQubits, q0, 0, 0, 0, -1, 0, 1, 0, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'z':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, -1, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 's':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, 1);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 'sdg':
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, 0, -1);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    case 't': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'tdg': {
      const c = Math.cos(Math.PI / 4);
      const s = Math.sin(Math.PI / 4);
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, c, -s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'rx': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, 0, 0, -s, 0, -s, c, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'ry': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, 0, -s, 0, s, 0, c, 0);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'rz': {
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta / 2);
      const s = Math.sin(theta / 2);
      applySingleQubitMatrix(re, im, numQubits, q0, c, -s, 0, 0, 0, 0, c, s);
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'p':
    case 'u1': {
      const theta = op.angle ?? Math.PI / 2;
      applySingleQubitMatrix(re, im, numQubits, q0, 1, 0, 0, 0, 0, 0, Math.cos(theta), Math.sin(theta));
      if (qubitDepth) qubitDepth[q0] += 1;
      break;
    }
    case 'cx':
    case 'cnot': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) === 0) {
          const j = i | targBit;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'cz': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) !== 0) {
          re[i] = -re[i];
          im[i] = -im[i];
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'cp': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const theta = op.angle ?? Math.PI / 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      const ctrlBit = 1 << (numQubits - 1 - q0);
      const targBit = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        if ((i & ctrlBit) !== 0 && (i & targBit) !== 0) {
          const r = re[i];
          const m = im[i];
          re[i] = r * c - m * s;
          im[i] = r * s + m * c;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 1;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'swap': {
      if (q1 === undefined || q0 === q1 || q1 < 0 || q1 >= numQubits) break;
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      for (let i = 0; i < dim; i++) {
        const has0 = (i & b0) !== 0;
        const has1 = (i & b1) !== 0;
        if (has0 && !has1) {
          const j = (i ^ b0) | b1;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
      }
      break;
    }
    case 'ccx':
    case 'toffoli': {
      if (q1 === undefined || q2 === undefined || q0 === q1 || q1 === q2 || q0 === q2) break;
      const b0 = 1 << (numQubits - 1 - q0);
      const b1 = 1 << (numQubits - 1 - q1);
      const b2 = 1 << (numQubits - 1 - q2);
      for (let i = 0; i < dim; i++) {
        if ((i & b0) !== 0 && (i & b1) !== 0 && (i & b2) === 0) {
          const j = i | b2;
          const tr = re[i];
          const ti = im[i];
          re[i] = re[j];
          im[i] = im[j];
          re[j] = tr;
          im[j] = ti;
        }
      }
      if (qubitDepth) {
        const nextD = Math.max(qubitDepth[q0], qubitDepth[q1], qubitDepth[q2]) + 3;
        qubitDepth[q0] = nextD;
        qubitDepth[q1] = nextD;
        qubitDepth[q2] = nextD;
      }
      break;
    }
    default:
      warnings?.push(`Unsupported gate "${op.gate}" ignored`);
  }
}

export function simulateStatevectorOps(
  numQubits: number,
  ops: ParsedQasmOp[],
  warnings: string[] = [],
): StatevectorSimulationOutput {
  const safeQubits = Math.min(10, Math.max(2, numQubits));
  const dim = 1 << safeQubits;
  const re = new Float64Array(dim);
  const im = new Float64Array(dim);
  re[0] = 1.0;
  const qubitDepth = new Int32Array(safeQubits);
  const localWarnings = [...warnings];

  for (const op of ops) {
    applyParsedOpToStatevector(re, im, safeQubits, op, qubitDepth, localWarnings);
  }

  const probs = new Float64Array(dim);
  let expectationZ = 0;
  for (let i = 0; i < dim; i++) {
    const p = re[i] * re[i] + im[i] * im[i];
    probs[i] = p;
    const zSign = (i & (1 << (safeQubits - 1))) === 0 ? 1 : -1;
    expectationZ += zSign * p;
  }

  return {
    numQubits: safeQubits,
    dim,
    ops,
    re,
    im,
    probs,
    depth: Math.max(1, ...Array.from(qubitDepth)),
    expectationZ,
    warnings: localWarnings,
  };
}

export function simulateQasmStatevector(qasmSource: string): StatevectorSimulationOutput {
  const expandedSource =
    /\b(for|gate)\b/.test(qasmSource)
      ? preprocessOpenQasmControlFlow(qasmSource).expandedQasm
      : qasmSource;
  const { numQubits, ops, warnings } = parseQasm(expandedSource);
  return simulateStatevectorOps(numQubits, ops, warnings);
}

export function inverseQasmOp(op: ParsedQasmOp): ParsedQasmOp {
  switch (op.gate) {
    case 's':
      return { ...op, gate: 'sdg' };
    case 'sdg':
      return { ...op, gate: 's' };
    case 't':
      return { ...op, gate: 'tdg' };
    case 'tdg':
      return { ...op, gate: 't' };
    case 'rx':
    case 'ry':
    case 'rz':
    case 'p':
    case 'u1':
    case 'cp': {
      const negAngle = -(op.angle ?? Math.PI / 2);
      return { ...op, angle: negAngle, params: [negAngle] };
    }
    default:
      return { ...op, targets: [...op.targets] };
  }
}

export function foldQasmOpsForScale(ops: ParsedQasmOp[], scaleFactor: 1 | 3 | 5): ParsedQasmOp[] {
  if (scaleFactor === 1) return ops;
  const repeats = (scaleFactor - 1) >> 1;
  const folded: ParsedQasmOp[] = [];
  for (const op of ops) {
    folded.push(op);
    const inv = inverseQasmOp(op);
    for (let r = 0; r < repeats; r++) {
      folded.push(inv);
      folded.push(op);
    }
  }
  return folded;
}

export function runQasmRichardsonZne(
  qasmSource: string,
  options: { err1Q?: number; err2Q?: number } = {},
): ZneRichardsonResult {
  const err1Q = options.err1Q ?? 0.008;
  const err2Q = options.err2Q ?? 0.028;
  const ideal = simulateQasmStatevector(qasmSource);
  const { numQubits, dim, ops } = ideal;

  const ops1 = foldQasmOpsForScale(ops, 1);
  const ops3 = foldQasmOpsForScale(ops, 3);
  const ops5 = foldQasmOpsForScale(ops, 5);

  const runScale = (folded: ParsedQasmOp[]) => {
    const avgProbs = new Float64Array(dim);
    const paulis = ['x', 'y', 'z'];
    let rng = 0x9e3779b9;
    const nextRand = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      return rng / 4294967296;
    };
    const trajectories = 96;
    for (let t = 0; t < trajectories; t++) {
      const re = new Float64Array(dim);
      const im = new Float64Array(dim);
      re[0] = 1.0;
      for (const op of folded) {
        applyParsedOpToStatevector(re, im, numQubits, op);
        const isMulti = op.targets.length >= 2;
        const pErr = isMulti ? err2Q : err1Q;
        for (const q of op.targets) {
          if (q >= numQubits) continue;
          const pQ = isMulti ? 1 - Math.sqrt(Math.max(0, 1 - pErr)) : pErr;
          if (nextRand() < pQ) {
            applyParsedOpToStatevector(re, im, numQubits, { gate: paulis[Math.floor(nextRand() * 3)]!, targets: [q] });
          }
        }
      }
      for (let i = 0; i < dim; i++) avgProbs[i] += re[i] * re[i] + im[i] * im[i];
    }
    for (let i = 0; i < dim; i++) avgProbs[i] /= trajectories;
    return avgProbs;
  };

  const p1 = runScale(ops1);
  const p3 = runScale(ops3);
  const p5 = runScale(ops5);

  const expZ = (p: Float64Array) => {
    const msb = 1 << (numQubits - 1);
    let s = 0;
    for (let i = 0; i < p.length; i++) s += ((i & msb) === 0 ? 1 : -1) * p[i];
    return s;
  };

  const e1 = expZ(p1);
  const e3 = expZ(p3);
  const e5 = expZ(p5);
  const c1 = 15 / 8;
  const c3 = -5 / 4;
  const c5 = 3 / 8;

  const extrapolatedExpectationZ = Math.max(-1, Math.min(1, c1 * e1 + c3 * e3 + c5 * e5));
  const extrapolatedProbabilities = new Float64Array(dim);
  let sum = 0;
  for (let i = 0; i < dim; i++) {
    const val = Math.max(0, c1 * p1[i] + c3 * p3[i] + c5 * p5[i]);
    extrapolatedProbabilities[i] = val;
    sum += val;
  }
  if (sum > 1e-12) {
    for (let i = 0; i < dim; i++) extrapolatedProbabilities[i] /= sum;
  } else {
    extrapolatedProbabilities.set(p1);
  }

  return {
    noiseScaleFactors: [1, 3, 5],
    richardsonCoeffs: [c1, c3, c5],
    foldedGateCounts: { scale1: ops1.length, scale3: ops3.length, scale5: ops5.length },
    idealExpectationZ: ideal.expectationZ,
    expectationByScale: { scale1: e1, scale3: e3, scale5: e5 },
    extrapolatedExpectationZ,
    noisyProbabilitiesScale1: p1,
    extrapolatedProbabilities,
    simulationMode: 'monte_carlo_pauli',
  };
}

export function runQuantumCircuitSolver(
  presetId: string,
  qasmSource: string,
  shots: number,
  totalTiles: number,
): QuantumSolverResult {
  const sim = simulateQasmStatevector(qasmSource);
  const { numQubits, dim, ops, re, im, probs, depth, expectationZ, warnings } = sim;

  const counts = new Int32Array(dim);
  const cdf = new Float64Array(dim);
  let acc = 0;
  for (let i = 0; i < dim; i++) {
    acc += probs[i];
    cdf[i] = acc;
  }
  cdf[dim - 1] = 1.0;

  let seed = 0x20261208 ^ (ops.length * 2654435761);
  for (let s = 0; s < shots; s++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const u = seed / 4294967296;
    let lo = 0;
    let hi = dim - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (cdf[mid] < u) lo = mid + 1;
      else hi = mid;
    }
    counts[lo] += 1;
  }

  const ranked = Array.from({ length: dim }, (_, i) => ({
    bitstring: i.toString(2).padStart(numQubits, '0'),
    probability: probs[i],
    shotCount: counts[i],
  }))
    .sort((a, b) => b.probability - a.probability)
    .slice(0, 8);

  const expectationQ15 = Math.max(-32768, Math.min(32767, Math.round(expectationZ * 16384)));
  const safeTotal = Math.max(1, totalTiles);
  const stride = Math.max(1, Math.floor(safeTotal / Math.min(numQubits * 2, 16)));
  const anchorTileIds: number[] = [];
  for (let k = 0; k < Math.min(numQubits * 2, safeTotal); k++) {
    anchorTileIds.push((k * stride) % safeTotal);
  }

  const qubitStates: QubitBlochState[] = [];
  for (let q = 0; q < numQubits; q++) {
    const bit = 1 << (numQubits - 1 - q);
    let rho00 = 0;
    let rho11 = 0;
    let rho01Re = 0;
    let rho01Im = 0;

    for (let i = 0; i < dim; i++) {
      if ((i & bit) === 0) {
        const j = i | bit;
        rho00 += re[i] * re[i] + im[i] * im[i];
        rho11 += re[j] * re[j] + im[j] * im[j];
        rho01Re += re[i] * re[j] + im[i] * im[j];
        rho01Im += im[i] * re[j] - re[i] * im[j];
      }
    }

    const bx = Math.max(-1, Math.min(1, 2 * rho01Re));
    const by = Math.max(-1, Math.min(1, -2 * rho01Im));
    const bz = Math.max(-1, Math.min(1, rho00 - rho11));
    const blochRadius = Math.min(1, Math.sqrt(bx * bx + by * by + bz * bz));
    const purity = Math.min(1, Math.max(0.5, (1 + bx * bx + by * by + bz * bz) / 2));

    const thetaRad =
      blochRadius > 1e-6
        ? Math.acos(Math.max(-1, Math.min(1, bz / blochRadius)))
        : rho11 > rho00
        ? Math.PI
        : 0;
    const phiRad = Math.abs(bx) < 1e-6 && Math.abs(by) < 1e-6 ? 0 : Math.atan2(by, bx);

    qubitStates.push({
      qubitId: q,
      x: Number(bx.toFixed(4)),
      y: Number(by.toFixed(4)),
      z: Number(bz.toFixed(4)),
      thetaRad: Number(thetaRad.toFixed(4)),
      phiRad: Number(phiRad.toFixed(4)),
      prob0: Number(rho00.toFixed(4)),
      prob1: Number(rho11.toFixed(4)),
      alphaMag: Number(Math.sqrt(Math.max(0, rho00)).toFixed(4)),
      betaMag: Number(Math.sqrt(Math.max(0, rho11)).toFixed(4)),
      purity: Number(purity.toFixed(4)),
      blochRadius: Number(blochRadius.toFixed(4)),
    });
  }

  return {
    presetId,
    numQubits,
    gateCount: ops.length,
    depth,
    shots,
    expectationZ,
    expectationQ15,
    topBitstrings: ranked,
    qubitStates,
    anchorTileIds,
    parseWarnings: warnings,
  };
}
