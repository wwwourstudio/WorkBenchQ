/**
 * Centralized Persistent WebGPU Device & Compute Pipeline Cache.
 *
 * Eliminates cold-start compilation latency across all WorkBenchQ compute engines:
 * 1. Single shared GPUAdapter + GPUDevice singleton (eliminates 4x redundant adapter/device init).
 * 2. Explicit deterministic GPUBindGroupLayout & GPUPipelineLayout caching (replaces `layout: 'auto'`
 *    to unlock Dawn/Metal/Vulkan/D3D12 on-disk binary pipeline caching and skip layout reflection).
 * 3. Content-addressed GPUShaderModule sharing (multi-entry-point WGSL parsed once).
 * 4. Two-tier persistent manifest (synchronous localStorage fast-path + IndexedDB durable store)
 *    keyed by adapter fingerprint + WGSL hash + entry point + layout signature.
 * 5. Skips redundant `shaderModule.getCompilationInfo()` GPU-process IPC roundtrips on verified
 *    persisted shaders, launching `createComputePipelineAsync` immediately on the hot path.
 * 6. Parallel priority prewarming (`Promise.allSettled`) with in-flight promise deduplication.
 */

export type ComputeBufferBindingKind = 'uniform' | 'read-only-storage' | 'storage';

export interface ComputeBindingSpec {
  binding: number;
  type: ComputeBufferBindingKind;
}

export interface ComputePipelineRequest {
  label: string;
  sourceCode: string;
  entryPoint: string;
  bindings: readonly ComputeBindingSpec[];
  priority?: 'critical' | 'background';
  /** Optional explicit stable cache key override (defaults to `${sourceHash}:${entryPoint}`). */
  cacheKey?: string;
}

export interface SharedGpuAdapterInfo {
  supported: boolean;
  vendor: string;
  architecture: string;
  device: string;
  description: string;
  fingerprint: string;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupSizeX: number;
  maxComputeInvocationsPerWorkgroup: number;
}

export interface SharedGpuContext {
  adapter: GPUAdapter;
  device: GPUDevice;
  info: SharedGpuAdapterInfo;
}

export interface CompiledComputePipeline {
  device: GPUDevice;
  adapterInfo: SharedGpuAdapterInfo;
  pipeline: GPUComputePipeline;
  bindGroupLayout: GPUBindGroupLayout;
  pipelineLayout: GPUPipelineLayout;
  shaderModule: GPUShaderModule;
  cacheKey: string;
  sourceHash: string;
  layoutKey: string;
  compileMs: number;
  fromMemoryCache: boolean;
  warmedFromStorage: boolean;
}

export interface PersistedPipelineManifestEntry {
  cacheKey: string;
  sourceHash: string;
  entryPoint: string;
  layoutKey: string;
  adapterFingerprint: string;
  verifiedValid: boolean;
  compileMs: number;
  warmedAtMs: number;
  lastUsedAtMs: number;
  hitCount: number;
}

interface PersistedManifestBundle {
  version: 2;
  adapterFingerprint: string;
  updatedAtMs: number;
  entries: Record<string, PersistedPipelineManifestEntry>;
}

export interface PipelineCacheStats {
  hasWebGpu: boolean;
  deviceReady: boolean;
  adapterFingerprint: string;
  memoryShaderModules: number;
  memoryPipelines: number;
  persistedEntries: number;
  totalHits: number;
  totalCompiles: number;
  skippedValidationCount: number;
}

const LOCAL_STORAGE_MANIFEST_KEY = 'wb_webgpu_pipeline_cache_v2';
const LEGACY_MANIFEST_KEY = 'wb_superqpu_wgsl_cache_v1';
const IDB_NAME = 'workbench_webgpu_pipeline_cache_db';
const IDB_STORE = 'manifests';
const IDB_VERSION = 1;
const MAX_PERSISTED_ENTRIES = 48;
const GPU_STAGE_COMPUTE = 0x0004;

export function hashWgslSource(source: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < source.length; i++) {
    h ^= source.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `wgsl_${(h >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildLayoutSignature(bindings: readonly ComputeBindingSpec[]): string {
  return (
    'bgl_' +
    bindings
      .slice()
      .sort((a, b) => a.binding - b.binding)
      .map((b) => {
        const tag = b.type === 'uniform' ? 'u' : b.type === 'read-only-storage' ? 'r' : 's';
        return `${b.binding}${tag}`;
      })
      .join('_')
  );
}

export function buildPipelineCacheKey(
  sourceCode: string,
  entryPoint: string,
  overrideKey?: string,
): { sourceHash: string; cacheKey: string } {
  const sourceHash = hashWgslSource(sourceCode);
  return {
    sourceHash,
    cacheKey: overrideKey ?? `${sourceHash}:${entryPoint}`,
  };
}

function readLocalManifest(): PersistedManifestBundle {
  const empty: PersistedManifestBundle = {
    version: 2,
    adapterFingerprint: '',
    updatedAtMs: 0,
    entries: {},
  };
  if (typeof window === 'undefined') return empty;

  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_MANIFEST_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedManifestBundle>;
      if (parsed && parsed.version === 2 && parsed.entries && typeof parsed.entries === 'object') {
        return {
          version: 2,
          adapterFingerprint: typeof parsed.adapterFingerprint === 'string' ? parsed.adapterFingerprint : '',
          updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now(),
          entries: parsed.entries as Record<string, PersistedPipelineManifestEntry>,
        };
      }
    }

    // Migrate legacy v1 Super-QPU manifest seamlessly so returning users stay warm
    const legacyRaw = window.localStorage.getItem(LEGACY_MANIFEST_KEY);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        cacheKey?: string;
        compileMs?: number;
        warmedAtMs?: number;
      };
      if (legacy?.cacheKey && typeof legacy.compileMs === 'number') {
        const [sourceHash = '', entryPoint = ''] = legacy.cacheKey.split(':');
        empty.entries[legacy.cacheKey] = {
          cacheKey: legacy.cacheKey,
          sourceHash,
          entryPoint,
          layoutKey: '',
          adapterFingerprint: '',
          verifiedValid: true,
          compileMs: legacy.compileMs,
          warmedAtMs: legacy.warmedAtMs ?? Date.now(),
          lastUsedAtMs: legacy.warmedAtMs ?? Date.now(),
          hitCount: 1,
        };
      }
    }
  } catch {
    // Ignore storage read errors (private mode / quota restrictions)
  }

  return empty;
}

function writeLocalManifest(bundle: PersistedManifestBundle): void {
  if (typeof window === 'undefined') return;
  try {
    // Prune least-recently-used entries if manifest grows past cap
    const keys = Object.keys(bundle.entries);
    if (keys.length > MAX_PERSISTED_ENTRIES) {
      const sorted = keys
        .map((k) => bundle.entries[k])
        .sort((a, b) => b.lastUsedAtMs - a.lastUsedAtMs)
        .slice(0, MAX_PERSISTED_ENTRIES);
      const pruned: Record<string, PersistedPipelineManifestEntry> = {};
      for (const item of sorted) {
        pruned[item.cacheKey] = item;
      }
      bundle.entries = pruned;
    }
    window.localStorage.setItem(LOCAL_STORAGE_MANIFEST_KEY, JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors
  }
}

function openManifestDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readIdbManifest(): Promise<PersistedManifestBundle | null> {
  const db = await openManifestDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const getReq = store.get('primary');
      getReq.onsuccess = () => {
        const rec = getReq.result as { id: string; bundle?: PersistedManifestBundle } | undefined;
        resolve(rec?.bundle ?? null);
      };
      getReq.onerror = () => resolve(null);
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve(null);
    }
  });
}

async function writeIdbManifest(bundle: PersistedManifestBundle): Promise<void> {
  const db = await openManifestDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      store.put({ id: 'primary', bundle });
      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    }
  });
}

class PersistentWebGpuPipelineCache {
  private context: SharedGpuContext | null = null;
  private contextPromise: Promise<SharedGpuContext | null> | null = null;
  private adapterMetaCache: SharedGpuAdapterInfo | null = null;

  private bindGroupLayouts = new Map<string, GPUBindGroupLayout>();
  private pipelineLayouts = new Map<string, GPUPipelineLayout>();
  private shaderModules = new Map<string, GPUShaderModule>();
  private pipelines = new Map<string, CompiledComputePipeline>();
  private inFlightPipelines = new Map<string, Promise<CompiledComputePipeline | null>>();

  private manifest: PersistedManifestBundle;
  private idbHydrated = false;
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private lostListeners = new Set<(reason: string) => void>();
  private registeredKernels = new Map<string, ComputePipelineRequest>();

  private totalHits = 0;
  private totalCompiles = 0;
  private skippedValidationCount = 0;

  constructor() {
    this.manifest = readLocalManifest();
    // Hydrate durable IndexedDB manifest asynchronously without blocking startup
    if (typeof window !== 'undefined') {
      void this.hydrateFromIndexedDb();
    }
  }

  private async hydrateFromIndexedDb(): Promise<void> {
    if (this.idbHydrated) return;
    this.idbHydrated = true;
    const idbBundle = await readIdbManifest();
    if (!idbBundle || idbBundle.version !== 2) return;

    let mergedAny = false;
    for (const [key, entry] of Object.entries(idbBundle.entries)) {
      const existing = this.manifest.entries[key];
      if (!existing || entry.lastUsedAtMs > existing.lastUsedAtMs) {
        this.manifest.entries[key] = entry;
        mergedAny = true;
      }
    }
    if (!this.manifest.adapterFingerprint && idbBundle.adapterFingerprint) {
      this.manifest.adapterFingerprint = idbBundle.adapterFingerprint;
    }
    if (mergedAny) {
      writeLocalManifest(this.manifest);
    }
  }

  private schedulePersistManifest(): void {
    if (typeof window === 'undefined') return;
    if (this.persistTimer !== null) return;
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      this.manifest.updatedAtMs = Date.now();
      writeLocalManifest(this.manifest);
      void writeIdbManifest(this.manifest);
    }, 250);
  }

  onDeviceLost(listener: (reason: string) => void): () => void {
    this.lostListeners.add(listener);
    return () => {
      this.lostListeners.delete(listener);
    };
  }

  getPersistedEntry(cacheKey: string): PersistedPipelineManifestEntry | null {
    return this.manifest.entries[cacheKey] ?? null;
  }

  getCachedPipelineSync(cacheKey: string): CompiledComputePipeline | null {
    return this.pipelines.get(cacheKey) ?? null;
  }

  getAdapterInfoSync(): SharedGpuAdapterInfo | null {
    return this.context?.info ?? this.adapterMetaCache;
  }

  getStats(): PipelineCacheStats {
    const hasWebGpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    return {
      hasWebGpu,
      deviceReady: Boolean(this.context),
      adapterFingerprint: this.context?.info.fingerprint ?? this.manifest.adapterFingerprint,
      memoryShaderModules: this.shaderModules.size,
      memoryPipelines: this.pipelines.size,
      persistedEntries: Object.keys(this.manifest.entries).length,
      totalHits: this.totalHits,
      totalCompiles: this.totalCompiles,
      skippedValidationCount: this.skippedValidationCount,
    };
  }

  private clearInMemoryCaches(reason: string): void {
    this.bindGroupLayouts.clear();
    this.pipelineLayouts.clear();
    this.shaderModules.clear();
    this.pipelines.clear();
    this.inFlightPipelines.clear();
    this.context = null;
    this.contextPromise = null;
    for (const cb of this.lostListeners) {
      try {
        cb(reason);
      } catch {
        // Isolate listener failures
      }
    }
  }

  /**
   * Acquires the single shared high-performance WebGPU adapter and device.
   * Deduplicates all concurrent calls across Mesh, Hybrid Gater, Zepto, and Benchmark engines.
   */
  async acquireDevice(): Promise<SharedGpuContext | null> {
    if (this.context) return this.context;
    if (this.contextPromise) return this.contextPromise;

    this.contextPromise = (async (): Promise<SharedGpuContext | null> => {
      if (typeof navigator === 'undefined' || !navigator.gpu) {
        this.adapterMetaCache = {
          supported: false,
          vendor: 'Unavailable',
          architecture: 'CPU Q15 Parity Fallback',
          device: 'Deterministic Host Integer ALU',
          description: 'WebGPU unavailable in this browser',
          fingerprint: 'cpu_fallback',
          maxStorageBufferBindingSize: 0,
          maxComputeWorkgroupSizeX: 0,
          maxComputeInvocationsPerWorkgroup: 0,
        };
        return null;
      }

      try {
        const adapter =
          (await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' })) ??
          (await navigator.gpu.requestAdapter());
        if (!adapter) {
          this.adapterMetaCache = {
            supported: false,
            vendor: 'Unavailable',
            architecture: 'CPU Q15 Parity Fallback',
            device: 'Deterministic Host Integer ALU',
            description: 'Browser WebGPU adapter not detected',
            fingerprint: 'cpu_fallback',
            maxStorageBufferBindingSize: 0,
            maxComputeWorkgroupSizeX: 0,
            maxComputeInvocationsPerWorkgroup: 0,
          };
          return null;
        }

        const rawInfo = (adapter as GPUAdapter & {
          info?: { vendor?: string; architecture?: string; device?: string; description?: string };
        }).info;

        const vendor = rawInfo?.vendor || 'WebGPU Hardware Vendor';
        const architecture = rawInfo?.architecture || 'WGSL Compute Architecture';
        const deviceName = rawInfo?.device || 'Browser GPU Adapter';
        const description = rawInfo?.description || 'WebGPU Compute Device';
        const maxStorageBufferBindingSize = adapter.limits.maxStorageBufferBindingSize ?? 0;
        const maxComputeWorkgroupSizeX = adapter.limits.maxComputeWorkgroupSizeX ?? 256;
        const maxComputeInvocationsPerWorkgroup =
          adapter.limits.maxComputeInvocationsPerWorkgroup ?? 256;
        const fingerprint = `${vendor}|${architecture}|${deviceName}|${maxStorageBufferBindingSize}`;

        const info: SharedGpuAdapterInfo = {
          supported: true,
          vendor,
          architecture,
          device: deviceName,
          description,
          fingerprint,
          maxStorageBufferBindingSize,
          maxComputeWorkgroupSizeX,
          maxComputeInvocationsPerWorkgroup,
        };
        this.adapterMetaCache = info;

        // Invalidate stale verified flags if hardware adapter changed between sessions
        if (
          this.manifest.adapterFingerprint &&
          this.manifest.adapterFingerprint !== fingerprint
        ) {
          for (const entry of Object.values(this.manifest.entries)) {
            entry.verifiedValid = false;
          }
        }
        this.manifest.adapterFingerprint = fingerprint;

        const device = await adapter.requestDevice();
        const shared: SharedGpuContext = { adapter, device, info };
        this.context = shared;

        device.lost.then((lostInfo) => {
          if (this.context === shared) {
            this.clearInMemoryCaches(lostInfo?.reason || 'lost');
          }
        });

        return shared;
      } catch {
        return null;
      } finally {
        this.contextPromise = null;
      }
    })();

    return this.contextPromise;
  }

  private getOrCreateLayouts(
    device: GPUDevice,
    bindings: readonly ComputeBindingSpec[],
  ): { layoutKey: string; bindGroupLayout: GPUBindGroupLayout; pipelineLayout: GPUPipelineLayout } {
    const layoutKey = buildLayoutSignature(bindings);
    let bindGroupLayout = this.bindGroupLayouts.get(layoutKey);
    let pipelineLayout = this.pipelineLayouts.get(layoutKey);

    if (!bindGroupLayout) {
      bindGroupLayout = device.createBindGroupLayout({
        label: `wb-${layoutKey}`,
        entries: bindings.map((b) => ({
          binding: b.binding,
          visibility: GPU_STAGE_COMPUTE,
          buffer: { type: b.type },
        })),
      });
      this.bindGroupLayouts.set(layoutKey, bindGroupLayout);
    }

    if (!pipelineLayout) {
      pipelineLayout = device.createPipelineLayout({
        label: `wb-pl-${layoutKey}`,
        bindGroupLayouts: [bindGroupLayout],
      });
      this.pipelineLayouts.set(layoutKey, pipelineLayout);
    }

    return { layoutKey, bindGroupLayout, pipelineLayout };
  }

  /**
   * Compiles (or retrieves from L1 memory cache) a compute pipeline with explicit
   * cached GPUPipelineLayout and persistent manifest fast-path.
   */
  async getOrCompilePipeline(
    req: ComputePipelineRequest,
  ): Promise<CompiledComputePipeline | null> {
    const { sourceHash, cacheKey } = buildPipelineCacheKey(
      req.sourceCode,
      req.entryPoint,
      req.cacheKey,
    );

    const memHit = this.pipelines.get(cacheKey);
    if (memHit && this.context && memHit.device === this.context.device) {
      this.totalHits += 1;
      const persisted = this.manifest.entries[cacheKey];
      if (persisted) {
        persisted.hitCount += 1;
        persisted.lastUsedAtMs = Date.now();
        this.schedulePersistManifest();
      }
      return {
        ...memHit,
        fromMemoryCache: true,
      };
    }

    const inFlight = this.inFlightPipelines.get(cacheKey);
    if (inFlight) {
      return inFlight;
    }

    const compileTask = (async (): Promise<CompiledComputePipeline | null> => {
      const ctx = await this.acquireDevice();
      if (!ctx) return null;

      const { device, info } = ctx;
      const { layoutKey, bindGroupLayout, pipelineLayout } = this.getOrCreateLayouts(
        device,
        req.bindings,
      );

      const persisted = this.manifest.entries[cacheKey];
      const manifestTrusted = Boolean(
        persisted &&
          persisted.verifiedValid &&
          persisted.sourceHash === sourceHash &&
          (!persisted.adapterFingerprint || persisted.adapterFingerprint === info.fingerprint),
      );

      const t0 = performance.now();
      let shaderModule = this.shaderModules.get(sourceHash);
      const createdFreshModule = !shaderModule;
      if (!shaderModule) {
        shaderModule = device.createShaderModule({
          label: `wb-mod-${sourceHash}`,
          code: req.sourceCode,
        });
        this.shaderModules.set(sourceHash, shaderModule);
      }

      // Fast-path: skip `getCompilationInfo()` GPU-process roundtrip if this exact WGSL hash
      // was already verified clean on this GPU adapter in persistent storage!
      if (createdFreshModule && manifestTrusted) {
        this.skippedValidationCount += 1;
      } else if (createdFreshModule && typeof shaderModule.getCompilationInfo === 'function') {
        const compInfo = await shaderModule.getCompilationInfo();
        const hasError = compInfo?.messages?.some((m) => m.type === 'error');
        if (hasError) {
          this.shaderModules.delete(sourceHash);
          throw new Error(`WGSL compilation error in ${req.label} (${cacheKey})`);
        }
      }

      let pipeline: GPUComputePipeline;
      try {
        pipeline =
          typeof device.createComputePipelineAsync === 'function'
            ? await device.createComputePipelineAsync({
                label: `wb-pipe-${req.label}-${cacheKey}`,
                layout: pipelineLayout,
                compute: { module: shaderModule, entryPoint: req.entryPoint },
              })
            : device.createComputePipeline({
                label: `wb-pipe-${req.label}-${cacheKey}`,
                layout: pipelineLayout,
                compute: { module: shaderModule, entryPoint: req.entryPoint },
              });
      } catch (err) {
        // If fast-path compile failed, verify module diagnostics and invalidate manifest entry
        this.shaderModules.delete(sourceHash);
        if (persisted) {
          persisted.verifiedValid = false;
          this.schedulePersistManifest();
        }
        throw err;
      }

      const compileMs = Number(Math.max(0.1, performance.now() - t0).toFixed(2));
      this.totalCompiles += 1;

      const compiled: CompiledComputePipeline = {
        device,
        adapterInfo: info,
        pipeline,
        bindGroupLayout,
        pipelineLayout,
        shaderModule,
        cacheKey,
        sourceHash,
        layoutKey,
        compileMs,
        fromMemoryCache: false,
        warmedFromStorage: manifestTrusted,
      };

      this.pipelines.set(cacheKey, compiled);

      const now = Date.now();
      this.manifest.entries[cacheKey] = {
        cacheKey,
        sourceHash,
        entryPoint: req.entryPoint,
        layoutKey,
        adapterFingerprint: info.fingerprint,
        verifiedValid: true,
        compileMs,
        warmedAtMs: persisted?.warmedAtMs ?? now,
        lastUsedAtMs: now,
        hitCount: (persisted?.hitCount ?? 0) + 1,
      };
      this.schedulePersistManifest();

      return compiled;
    })();

    this.inFlightPipelines.set(cacheKey, compileTask);
    try {
      return await compileTask;
    } catch {
      return null;
    } finally {
      this.inFlightPipelines.delete(cacheKey);
    }
  }

  /**
   * Registers a kernel for priority-ordered parallel prewarming.
   */
  registerKernel(req: ComputePipelineRequest): void {
    const { cacheKey } = buildPipelineCacheKey(req.sourceCode, req.entryPoint, req.cacheKey);
    this.registeredKernels.set(cacheKey, { ...req, cacheKey });
  }

  /**
   * Compiles a batch of compute pipelines concurrently on the shared GPUDevice,
   * sharing shader modules and explicit pipeline layouts across all kernels.
   */
  async prewarmBatch(requests: readonly ComputePipelineRequest[]): Promise<CompiledComputePipeline[]> {
    if (requests.length === 0) return [];
    const ctx = await this.acquireDevice();
    if (!ctx) return [];
    const settled = await Promise.allSettled(
      requests.map((req) => this.getOrCompilePipeline(req)),
    );
    const out: CompiledComputePipeline[] = [];
    for (const res of settled) {
      if (res.status === 'fulfilled' && res.value) {
        out.push(res.value);
      }
    }
    return out;
  }

  /**
   * Prewarms registered kernels of the given priority tier in parallel.
   */
  async prewarmPriority(priority: 'critical' | 'background'): Promise<CompiledComputePipeline[]> {
    const matching: ComputePipelineRequest[] = [];
    for (const req of this.registeredKernels.values()) {
      if ((req.priority ?? 'background') === priority) {
        matching.push(req);
      }
    }
    return this.prewarmBatch(matching);
  }

  /**
   * Invalidates a specific pipeline (or its WGSL module) for explicit re-warming.
   */
  invalidatePipeline(cacheKey: string): void {
    const existing = this.pipelines.get(cacheKey);
    if (existing) {
      this.shaderModules.delete(existing.sourceHash);
      this.pipelines.delete(cacheKey);
    }
    this.inFlightPipelines.delete(cacheKey);
    const entry = this.manifest.entries[cacheKey];
    if (entry) {
      entry.verifiedValid = false;
      this.schedulePersistManifest();
    }
  }
}

export const webgpuPipelineCache = new PersistentWebGpuPipelineCache();
