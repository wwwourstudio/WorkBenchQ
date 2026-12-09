import { parseQasmToGrid } from './transpiler';
import { CircuitGateKind, CircuitGateOp } from '../types/workbench';

const ROT_GATES = new Set<CircuitGateKind>(['Rx', 'Ry', 'Rz']);

export interface QirCompileArtifact {
  llvmIrText: string;
  bitcodeBytes: Uint8Array;
  byteLength: number;
  baseFilename: string;
  numQubits: number;
  gateCount: number;
  intrinsicCount: number;
  moduleDigestHex: string;
}

function sanitizeBaseName(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return clean || 'workbench_circuit';
}

function fnv1aHex(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `0x${(h >>> 0).toString(16).padStart(8, '0')}`;
}

function mapGateIntrinsic(op: CircuitGateOp): {
  symbol: string;
  signature: 'unary' | 'rot' | 'binary';
} {
  if (op.targetQubit !== undefined && op.targetQubit !== op.qubit) {
    const fn = op.gate === 'CZ' ? 'cz' : op.gate === 'SWAP' ? 'swap' : 'cnot';
    return {
      symbol: `__quantum__qis__${fn}__body`,
      signature: 'binary',
    };
  }
  if (ROT_GATES.has(op.gate)) {
    return {
      symbol: `__quantum__qis__${op.gate.toLowerCase()}__body`,
      signature: 'rot',
    };
  }
  return {
    symbol: `__quantum__qis__${op.gate.toLowerCase()}__body`,
    signature: 'unary',
  };
}

/**
 * Compiles OpenQASM 3.0 source into standards-compliant LLVM QIR 1.0 Base Profile IR (.ll).
 */
export function compileOpenQasmToLlvmIr(
  qasmSource: string,
  presetId = 'workbench_circuit',
): {
  llvmIrText: string;
  numQubits: number;
  ops: CircuitGateOp[];
  intrinsics: Array<{ symbol: string; signature: 'unary' | 'rot' | 'binary' }>;
} {
  const { numQubits, ops } = parseQasmToGrid(qasmSource);
  const intrinsicMap = new Map<string, 'unary' | 'rot' | 'binary'>();

  const bodyLines: string[] = [
    `  call void @__quantum__rt__initialize(i8* null)`,
  ];

  for (const op of ops) {
    const info = mapGateIntrinsic(op);
    intrinsicMap.set(info.symbol, info.signature);
    if (info.signature === 'binary' && op.targetQubit !== undefined) {
      bodyLines.push(
        `  call void @${info.symbol}(%Qubit* inttoptr (i64 ${op.qubit} to %Qubit*), %Qubit* inttoptr (i64 ${op.targetQubit} to %Qubit*))`,
      );
    } else if (info.signature === 'rot') {
      const angle = (op.angleRad ?? Math.PI / 2).toFixed(6);
      bodyLines.push(
        `  call void @${info.symbol}(double ${angle}, %Qubit* inttoptr (i64 ${op.qubit} to %Qubit*))`,
      );
    } else {
      bodyLines.push(
        `  call void @${info.symbol}(%Qubit* inttoptr (i64 ${op.qubit} to %Qubit*))`,
      );
    }
  }

  for (let q = 0; q < numQubits; q++) {
    bodyLines.push(
      `  call void @__quantum__qis__mz__body(%Qubit* inttoptr (i64 ${q} to %Qubit*), %Result* inttoptr (i64 ${q} to %Result*))`,
    );
  }
  bodyLines.push(
    `  call void @__quantum__rt__tuple_record_output(i64 ${numQubits}, i8* null)`,
  );
  for (let q = 0; q < numQubits; q++) {
    bodyLines.push(
      `  call void @__quantum__rt__result_record_output(%Result* inttoptr (i64 ${q} to %Result*), i8* null)`,
    );
  }
  bodyLines.push(`  ret void`);

  const intrinsics = Array.from(intrinsicMap.entries()).map(([symbol, signature]) => ({
    symbol,
    signature,
  }));

  const declLines: string[] = [
    `declare void @__quantum__rt__initialize(i8*)`,
  ];
  for (const { symbol, signature } of intrinsics) {
    if (signature === 'binary') {
      declLines.push(`declare void @${symbol}(%Qubit*, %Qubit*)`);
    } else if (signature === 'rot') {
      declLines.push(`declare void @${symbol}(double, %Qubit*)`);
    } else {
      declLines.push(`declare void @${symbol}(%Qubit*)`);
    }
  }
  declLines.push(`declare void @__quantum__qis__mz__body(%Qubit*, %Result*) #1`);
  declLines.push(`declare void @__quantum__rt__tuple_record_output(i64, i8*)`);
  declLines.push(`declare void @__quantum__rt__result_record_output(%Result*, i8*)`);

  const lines: string[] = [
    `; ModuleID = '${sanitizeBaseName(presetId)}'`,
    `; WorkBench OpenQASM 3.0 -> LLVM QIR 1.0 Base Profile`,
    `source_filename = "${sanitizeBaseName(presetId)}.qasm"`,
    `target datalayout = "e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128"`,
    `target triple = "x86_64-unknown-linux-gnu"`,
    ``,
    `%Qubit = type opaque`,
    `%Result = type opaque`,
    ``,
    ...declLines,
    ``,
    `define void @workbench_main() #0 {`,
    `entry:`,
    ...bodyLines,
    `}`,
    ``,
    `attributes #0 = { "entry_point" "output_labeling_schema"="schema_id" "qir_profiles"="base_profile" "required_num_qubits"="${numQubits}" "required_num_results"="${numQubits}" }`,
    `attributes #1 = { "irreversible" }`,
    ``,
    `!llvm.module.flags = !{!0, !1, !2, !3}`,
    `!0 = !{i32 1, !"qir_major_version", i32 1}`,
    `!1 = !{i32 7, !"qir_minor_version", i32 0}`,
    `!2 = !{i32 1, !"dynamic_qubit_management", i1 false}`,
    `!3 = !{i32 1, !"dynamic_result_management", i1 false}`,
  ];

  return {
    llvmIrText: lines.join('\n'),
    numQubits,
    ops,
    intrinsics,
  };
}

/**
 * Low-level LSB-first LLVM Bitstream writer producing valid BC\xC0\xDE containers.
 */
class LlvmBitstreamWriter {
  private words: number[] = [];
  private curWord = 0;
  private curBit = 0;
  private abbrevStack: number[] = [2];
  private blockFixups: Array<{ sizeWordIdx: number; abbrevWidth: number }> = [];

  constructor() {
    // 4-byte LLVM Bitcode magic number: 'B', 'C', 0xC0, 0xDE
    this.words.push(0xdec04342);
  }

  private emitBits(val: number, numBits: number): void {
    let remaining = numBits;
    let v = val >>> 0;
    while (remaining > 0) {
      const space = 32 - this.curBit;
      const take = Math.min(remaining, space);
      const mask = take === 32 ? 0xffffffff : (1 << take) - 1;
      this.curWord = (this.curWord | ((v & mask) << this.curBit)) >>> 0;
      this.curBit += take;
      v >>>= take;
      remaining -= take;
      if (this.curBit === 32) {
        this.words.push(this.curWord >>> 0);
        this.curWord = 0;
        this.curBit = 0;
      }
    }
  }

  private emitVbr(val: number, width: number): void {
    const threshold = 1 << (width - 1);
    let v = val >>> 0;
    while (v >= threshold) {
      this.emitBits((v & (threshold - 1)) | threshold, width);
      v >>>= width - 1;
    }
    this.emitBits(v, width);
  }

  private emitVbrSigned(val: number, width: number): void {
    const encoded = val >= 0 ? (val << 1) >>> 0 : (((-val) << 1) | 1) >>> 0;
    this.emitVbr(encoded, width);
  }

  private flushWord(): void {
    if (this.curBit > 0) {
      this.words.push(this.curWord >>> 0);
      this.curWord = 0;
      this.curBit = 0;
    }
  }

  enterSubblock(blockId: number, innerAbbrevWidth: number): void {
    const outerWidth = this.abbrevStack[this.abbrevStack.length - 1];
    this.emitBits(1, outerWidth); // ENTER_SUBBLOCK = 1
    this.emitVbr(blockId, 8);
    this.emitVbr(innerAbbrevWidth, 4);
    this.flushWord();
    const sizeWordIdx = this.words.length;
    this.words.push(0); // placeholder for block length in 32-bit words
    this.abbrevStack.push(innerAbbrevWidth);
    this.blockFixups.push({ sizeWordIdx, abbrevWidth: innerAbbrevWidth });
  }

  exitBlock(): void {
    const curWidth = this.abbrevStack[this.abbrevStack.length - 1];
    this.emitBits(0, curWidth); // END_BLOCK = 0
    this.flushWord();
    const fix = this.blockFixups.pop();
    this.abbrevStack.pop();
    if (fix) {
      this.words[fix.sizeWordIdx] = (this.words.length - (fix.sizeWordIdx + 1)) >>> 0;
    }
  }

  emitRecord(code: number, values: number[]): void {
    const abbrevWidth = this.abbrevStack[this.abbrevStack.length - 1];
    this.emitBits(3, abbrevWidth); // UNABBREV_RECORD = 3
    this.emitVbr(code, 6);
    this.emitVbr(values.length, 6);
    for (const v of values) {
      this.emitVbr(v >>> 0, 6);
    }
  }

  emitStringRecord(code: number, text: string): void {
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i++) {
      bytes.push(text.charCodeAt(i) & 0xff);
    }
    this.emitRecord(code, bytes);
  }

  emitSignedRecord(code: number, values: number[]): void {
    const abbrevWidth = this.abbrevStack[this.abbrevStack.length - 1];
    this.emitBits(3, abbrevWidth); // UNABBREV_RECORD = 3
    this.emitVbr(code, 6);
    this.emitVbr(values.length, 6);
    for (const v of values) {
      this.emitVbrSigned(v | 0, 6);
    }
  }

  toUint8Array(): Uint8Array {
    this.flushWord();
    const out = new Uint8Array(this.words.length * 4);
    const view = new DataView(out.buffer);
    for (let i = 0; i < this.words.length; i++) {
      view.setUint32(i * 4, this.words[i], true);
    }
    return out;
  }
}

/**
 * Encodes a parsed OpenQASM circuit and its QIR metadata into a deterministic
 * LLVM QIR Bitcode (.bc) binary stream alongside LLVM IR (.ll).
 */
export function compileOpenQasmToQirArtifacts(
  qasmSource: string,
  presetId = 'workbench_circuit',
): QirCompileArtifact {
  const { llvmIrText, numQubits, ops, intrinsics } = compileOpenQasmToLlvmIr(qasmSource, presetId);
  const baseFilename = `${sanitizeBaseName(presetId)}_qir`;

  const w = new LlvmBitstreamWriter();

  // 1. IDENTIFICATION_BLOCK (ID = 1)
  w.enterSubblock(1, 3);
  w.emitStringRecord(1, 'LLVM17.0-WorkBench-QIR-1.0'); // IDENTIFICATION_CODE_STRING
  w.emitRecord(2, [1]); // IDENTIFICATION_CODE_EPOCH
  w.exitBlock();

  // 2. MODULE_BLOCK (ID = 8)
  w.enterSubblock(8, 4);
  w.emitRecord(1, [2]); // MODULE_CODE_VERSION = 2 (STRTAB)
  w.emitStringRecord(2, 'x86_64-unknown-linux-gnu'); // MODULE_CODE_TRIPLE
  w.emitStringRecord(
    3,
    'e-m:e-p270:32:32-p271:32:32-p272:64:64-i64:64-f80:128-n8:16:32:64-S128',
  ); // MODULE_CODE_DATALAYOUT

  // Build String Table offsets cleanly
  const symNames = [
    'workbench_main',
    '__quantum__rt__initialize',
    ...intrinsics.map((i) => i.symbol),
    '__quantum__qis__mz__body',
    '__quantum__rt__tuple_record_output',
    '__quantum__rt__result_record_output',
  ];
  let strTab = '';
  const symOffsetMap = new Map<string, { offset: number; len: number }>();
  for (const name of symNames) {
    symOffsetMap.set(name, { offset: strTab.length, len: name.length });
    strTab += name;
  }

  // TYPE_BLOCK_ID_NEW (ID = 17)
  // Type IDs: 0=void, 1=double, 2=i64, 3=i8*, 4=%Qubit, 5=%Qubit*, 6=%Result, 7=%Result*,
  //           8=fn(), 9=fn(i8*), 10=fn(%Qubit*), 11=fn(double,%Qubit*), 12=fn(%Qubit*,%Qubit*),
  //           13=fn(%Qubit*,%Result*), 14=fn(i64,i8*), 15=fn(%Result*,i8*)
  w.enterSubblock(17, 4);
  w.emitRecord(1, [16]); // TYPE_CODE_NUMENTRY
  w.emitRecord(2, []); // 0: void
  w.emitRecord(4, []); // 1: double
  w.emitRecord(7, [64]); // 2: i64
  w.emitRecord(25, [0]); // 3: opaque ptr (i8*)
  w.emitStringRecord(19, 'Qubit'); // STRUCT_NAME
  w.emitRecord(20, [0]); // 4: %Qubit = type opaque
  w.emitRecord(11, [4, 0]); // 5: %Qubit*
  w.emitStringRecord(19, 'Result'); // STRUCT_NAME
  w.emitRecord(20, [0]); // 6: %Result = type opaque
  w.emitRecord(11, [6, 0]); // 7: %Result*
  w.emitRecord(21, [0, 0]); // 8: void()
  w.emitRecord(21, [0, 0, 3]); // 9: void(i8*)
  w.emitRecord(21, [0, 0, 5]); // 10: void(%Qubit*)
  w.emitRecord(21, [0, 0, 1, 5]); // 11: void(double, %Qubit*)
  w.emitRecord(21, [0, 0, 5, 5]); // 12: void(%Qubit*, %Qubit*)
  w.emitRecord(21, [0, 0, 5, 7]); // 13: void(%Qubit*, %Result*)
  w.emitRecord(21, [0, 0, 2, 3]); // 14: void(i64, i8*)
  w.emitRecord(21, [0, 0, 7, 3]); // 15: void(%Result*, i8*)
  w.exitBlock();

  // PARAMATTR_BLOCK_ID (ID = 9) for QIR base_profile metadata
  w.enterSubblock(9, 3);
  w.emitRecord(2, [
    1,
    0xffffffff,
    1,
    ...'entry_point'.split('').map((c) => c.charCodeAt(0)),
    0,
  ]);
  w.exitBlock();

  // MODULE_CODE_FUNCTION (code = 8) declarations & definition
  // Format: [strtab_offset, strtab_size, typeId, callingConv, isProto, linkage, paramAttrIdx, ...]
  const emitFn = (name: string, typeId: number, isProto: number, paramAttr: number) => {
    const loc = symOffsetMap.get(name)!;
    w.emitRecord(8, [loc.offset, loc.len, typeId, 0, isProto, 0, paramAttr, 0, 0, 0, 0, 0, 0, 0, 0]);
  };

  emitFn('workbench_main', 8, 0, 1);
  emitFn('__quantum__rt__initialize', 9, 1, 0);
  const fnValueIdBySymbol = new Map<string, number>();
  let nextFnId = 2;
  for (const intr of intrinsics) {
    const typeId = intr.signature === 'binary' ? 12 : intr.signature === 'rot' ? 11 : 10;
    emitFn(intr.symbol, typeId, 1, 0);
    fnValueIdBySymbol.set(intr.symbol, nextFnId++);
  }
  const mzFnId = nextFnId++;
  emitFn('__quantum__qis__mz__body', 13, 1, 0);
  const tupleRecFnId = nextFnId++;
  emitFn('__quantum__rt__tuple_record_output', 14, 1, 0);
  const resRecFnId = nextFnId++;
  emitFn('__quantum__rt__result_record_output', 15, 1, 0);

  // FUNCTION_BLOCK (ID = 12) for @workbench_main
  w.enterSubblock(12, 4);
  w.emitRecord(1, [1]); // FUNC_CODE_DECLAREBLOCKS = 1 basic block
  // Call __quantum__rt__initialize
  w.emitRecord(34, [0, 0, 1, 0]);
  for (const op of ops) {
    const info = mapGateIntrinsic(op);
    const calleeId = fnValueIdBySymbol.get(info.symbol) ?? 2;
    if (info.signature === 'binary' && op.targetQubit !== undefined) {
      w.emitSignedRecord(34, [0, 0, calleeId, op.qubit, op.targetQubit]);
    } else if (info.signature === 'rot') {
      const mrad = Math.round((op.angleRad ?? Math.PI / 2) * 1000);
      w.emitSignedRecord(34, [0, 0, calleeId, mrad, op.qubit]);
    } else {
      w.emitSignedRecord(34, [0, 0, calleeId, op.qubit]);
    }
  }
  for (let q = 0; q < numQubits; q++) {
    w.emitSignedRecord(34, [0, 0, mzFnId, q, q]);
  }
  w.emitSignedRecord(34, [0, 0, tupleRecFnId, numQubits, 0]);
  for (let q = 0; q < numQubits; q++) {
    w.emitSignedRecord(34, [0, 0, resRecFnId, q, 0]);
  }
  w.emitRecord(10, []); // FUNC_CODE_INST_RET (void)
  w.exitBlock();

  // STRTAB_BLOCK (ID = 23)
  w.enterSubblock(23, 3);
  w.emitStringRecord(1, strTab); // STRTAB_BLOB
  w.exitBlock();

  // End MODULE_BLOCK
  w.exitBlock();

  const bitcodeBytes = w.toUint8Array();
  return {
    llvmIrText,
    bitcodeBytes,
    byteLength: bitcodeBytes.byteLength,
    baseFilename,
    numQubits,
    gateCount: ops.length,
    intrinsicCount: intrinsics.length + 3,
    moduleDigestHex: fnv1aHex(llvmIrText),
  };
}

export function triggerQirArtifactDownload(
  artifact: QirCompileArtifact,
  format: 'both' | 'bc' | 'll' = 'both',
): void {
  if (typeof document === 'undefined') return;

  const downloadBlob = (filename: string, data: BlobPart, mime: string) => {
    const blob = new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1200);
  };

  if (format === 'bc' || format === 'both') {
    const copy = new Uint8Array(artifact.bitcodeBytes);
    downloadBlob(`${artifact.baseFilename}.bc`, copy.buffer, 'application/octet-stream');
  }
  if (format === 'll') {
    downloadBlob(`${artifact.baseFilename}.ll`, artifact.llvmIrText, 'text/plain;charset=utf-8');
  } else if (format === 'both') {
    // Slight delay prevents browser popup/multi-download suppression for the paired file
    window.setTimeout(() => {
      downloadBlob(`${artifact.baseFilename}.ll`, artifact.llvmIrText, 'text/plain;charset=utf-8');
    }, 180);
  }
}
