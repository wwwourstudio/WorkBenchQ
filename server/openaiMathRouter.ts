import express from 'express';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import crypto from 'crypto';
import type { RequestHandler } from 'express';

export interface OpenAiMathAreaStat {
  area: string;
  fileCount: number;
  sha: string;
}

export interface OpenAiMathModuleItem {
  module: string;
  area: string;
  path: string;
}

export interface OpenAiMathFormalizationItem {
  id?: string;
  file?: string;
  declaration?: string;
  comparator_config?: string;
  [key: string]: string | undefined;
}

export interface OpenAiMathManifest {
  repo: string;
  branch: string;
  indexedAtIso: string;
  totalLeanFiles: number;
  comparatorChallengeCount: number;
  oaiTopModulesCount: number;
  formalizedPapersCount: number;
  formalizedDeclarationsCount: number;
  areaStats: OpenAiMathAreaStat[];
  oaiModules: OpenAiMathModuleItem[];
  formalizations: OpenAiMathFormalizationItem[];
  comparatorChallenges: string[];
}

export interface ParsedLeanArtifact {
  path: string;
  area: string;
  moduleName: string;
  rawSource: string;
  lineCount: number;
  byteCount: number;
  imports: string[];
  declarations: Array<{ kind: 'theorem' | 'lemma' | 'def' | 'structure' | 'class'; name: string }>;
  sorryCount: number;
  axiomMentions: string[];
  hasComparatorHeader: boolean;
  q15TrajectoryMatrix: number[][];
  q15SignatureHex: string;
  sha256: string;
}

const VALID_LEAN_PATH_RE = /^lean\/[A-Za-z0-9_.\-\/]+\.lean$/;
const RAW_GITHUB_BASE = 'https://raw.githubusercontent.com/openai/math/main/';

function sanitizeLeanPath(rawPath: unknown): string | null {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\\')) return null;
  if (!VALID_LEAN_PATH_RE.test(trimmed)) return null;
  return trimmed;
}

function inferAreaFromPath(leanPath: string): string {
  if (leanPath === 'lean/OAI.lean') return 'Root';
  if (leanPath.startsWith('lean/ComparatorChallenges/')) return 'ComparatorChallenges';
  const match = leanPath.match(/^lean\/OAI\/([^/]+)\//);
  return match ? match[1] : 'General';
}

function clampQ15(v: number): number {
  const n = Math.trunc(v);
  if (n > 32767) return 32767;
  if (n < -32768) return -32768;
  return n;
}

export function extractLeanQ15Features(
  leanPath: string,
  rawSource: string,
): Omit<ParsedLeanArtifact, 'rawSource'> & { rawSource: string } {
  const lines = rawSource.split(/\r?\n/);
  const imports: string[] = [];
  const declarations: ParsedLeanArtifact['declarations'] = [];
  const axiomMentions: string[] = [];
  let sorryCount = 0;

  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith('--')) continue;
    if (t.startsWith('import ')) {
      imports.push(t.slice(7).trim());
    }
    const declMatch = t.match(
      /^(?:private\s+|noncomputable\s+|protected\s+)?(theorem|lemma|def|structure|class)\s+([A-Za-z0-9_'.]+)/,
    );
    if (declMatch) {
      declarations.push({
        kind: declMatch[1] as ParsedLeanArtifact['declarations'][number]['kind'],
        name: declMatch[2],
      });
    }
    const sorryMatches = t.match(/\bsorry\b/g);
    if (sorryMatches) sorryCount += sorryMatches.length;
    if (t.startsWith('axiom ')) {
      axiomMentions.push(t.slice(6).split(/\s+/)[0] ?? 'custom_axiom');
    }
  }

  const sha256 = crypto.createHash('sha256').update(rawSource, 'utf8').digest('hex');
  const area = inferAreaFromPath(leanPath);
  const moduleName = leanPath
    .replace(/^lean\//, '')
    .replace(/\.lean$/, '')
    .replace(/\//g, '.');

  // Build deterministic 6x8 Q15 latent trajectory matrix encoding mathematical structure & proof density
  const complexityDensity = Math.min(1, lines.length / 420);
  const importFanout = Math.min(1, imports.length / 18);
  const declDensity = Math.min(1, declarations.length / 16);
  const completenessRatio = sorryCount === 0 ? 1 : Math.max(0.15, 1 - sorryCount * 0.2);

  const q15TrajectoryMatrix: number[][] = [];
  for (let row = 0; row < 6; row++) {
    const vec: number[] = [];
    for (let col = 0; col < 8; col++) {
      const hexByte = Number.parseInt(sha256.slice(((row * 8 + col) % 30) * 2, ((row * 8 + col) % 30) * 2 + 2), 16) || 128;
      const normalizedByte = (hexByte - 127.5) / 127.5;
      let signal = normalizedByte * 0.35;
      if (col % 4 === 0) signal += (complexityDensity - 0.35) * 0.6;
      if (col % 4 === 1) signal += (importFanout - 0.3) * 0.55;
      if (col % 4 === 2) signal += (declDensity - 0.25) * 0.55;
      if (col % 4 === 3) signal += (completenessRatio - 0.5) * 0.7;
      const harmonic = Math.cos((row + 1) * 0.55 + col * 0.42) * 0.22;
      vec.push(clampQ15((signal + harmonic) * 16384));
    }
    q15TrajectoryMatrix.push(vec);
  }

  const q15SignatureHex = crypto
    .createHash('sha256')
    .update(JSON.stringify(q15TrajectoryMatrix))
    .digest('hex')
    .slice(0, 16);

  return {
    path: leanPath,
    area,
    moduleName,
    rawSource,
    lineCount: lines.length,
    byteCount: Buffer.byteLength(rawSource, 'utf8'),
    imports,
    declarations,
    sorryCount,
    axiomMentions,
    hasComparatorHeader:
      leanPath.startsWith('lean/ComparatorChallenges/') || rawSource.includes('comparator'),
    q15TrajectoryMatrix,
    q15SignatureHex,
    sha256,
  };
}

export function createOpenAiMathRouter(
  rootDir: string,
  limiter: RequestHandler,
): express.Router {
  const router = express.Router();
  const dataDir = path.resolve(rootDir, 'server', 'data');
  const manifestPath = path.join(dataDir, 'openaiMathManifest.json');
  const gzipPathsFile = path.join(dataDir, 'openaiMathPaths.txt.gz');

  let cachedManifest: OpenAiMathManifest | null = null;
  let cachedPaths: string[] | null = null;
  let cachedPathSet: Set<string> | null = null;
  const fileCache = new Map<string, { artifact: ParsedLeanArtifact; fetchedAtMs: number }>();

  const loadManifest = (): OpenAiMathManifest | null => {
    if (cachedManifest) return cachedManifest;
    try {
      const raw = fs.readFileSync(manifestPath, 'utf8');
      cachedManifest = JSON.parse(raw) as OpenAiMathManifest;
      return cachedManifest;
    } catch {
      return null;
    }
  };

  const loadAllPaths = (): string[] => {
    if (cachedPaths) return cachedPaths;
    try {
      const gz = fs.readFileSync(gzipPathsFile);
      const txt = zlib.gunzipSync(gz).toString('utf8');
      cachedPaths = txt.split('\n').filter((p) => p.length > 0);
      cachedPathSet = new Set(cachedPaths);
      return cachedPaths;
    } catch {
      const m = loadManifest();
      const fallback = m
        ? [
            'lean/OAI.lean',
            ...m.comparatorChallenges,
            ...m.oaiModules.map((mod) => mod.path),
          ]
        : [];
      cachedPaths = Array.from(new Set(fallback)).sort();
      cachedPathSet = new Set(cachedPaths);
      return cachedPaths;
    }
  };

  const fetchAndParseLeanFile = async (leanPath: string): Promise<ParsedLeanArtifact> => {
    const cached = fileCache.get(leanPath);
    if (cached && Date.now() - cached.fetchedAtMs < 30 * 60_000) {
      return cached.artifact;
    }

    // Ensure path is strictly inside the allowlisted github raw prefix & verified index
    loadAllPaths();
    if (cachedPathSet && cachedPathSet.size > 0 && !cachedPathSet.has(leanPath)) {
      throw new Error(`Path "${leanPath}" is not present in indexed openai/math tree.`);
    }

    const encodedPath = leanPath
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const targetUrl = new URL(encodedPath, RAW_GITHUB_BASE);
    if (targetUrl.origin !== 'https://raw.githubusercontent.com' || !targetUrl.pathname.startsWith('/openai/math/main/lean/')) {
      throw new Error('Disallowed remote origin or path.');
    }

    const resp = await fetch(targetUrl.toString(), {
      headers: { 'User-Agent': 'WorkBenchQ-JEPA-Lean-Ingestor' },
      signal: AbortSignal.timeout(12_000),
    });
    if (!resp.ok) {
      throw new Error(`GitHub raw fetch failed (${resp.status}) for ${leanPath}`);
    }
    const rawSource = await resp.text();
    const artifact = extractLeanQ15Features(leanPath, rawSource);

    if (fileCache.size > 240) {
      const oldestKey = fileCache.keys().next().value;
      if (oldestKey) fileCache.delete(oldestKey);
    }
    fileCache.set(leanPath, { artifact, fetchedAtMs: Date.now() });
    return artifact;
  };

  // GET /api/openai-math/catalog
  router.get('/catalog', limiter, (req, res) => {
    const manifest = loadManifest();
    const allPaths = loadAllPaths();
    if (!manifest) {
      res.status(503).json({ error: 'OpenAI math Lean index not found on server.' });
      return;
    }

    const kind = typeof req.query.kind === 'string' ? req.query.kind : 'formalized';
    const areaFilter = typeof req.query.area === 'string' ? req.query.area.trim() : '';
    const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : '';
    const offset = Math.max(0, Math.min(250_000, Number.parseInt(String(req.query.offset ?? '0'), 10) || 0));
    const limit = Math.max(1, Math.min(100, Number.parseInt(String(req.query.limit ?? '30'), 10) || 30));

    type CatalogRow = {
      path: string;
      area: string;
      kind: 'formalized' | 'comparator' | 'oai_module' | 'lean_file';
      title: string;
      declaration?: string;
      paperUrl?: string;
      comparatorConfig?: string;
    };

    const formByFile = new Map<string, OpenAiMathFormalizationItem>();
    for (const f of manifest.formalizations) {
      if (f.file) formByFile.set(`lean/${f.file.replace(/^lean\//, '')}`, f);
    }

    let pool: CatalogRow[] = [];

    if (kind === 'formalized') {
      pool = manifest.formalizations
        .filter((f) => typeof f.file === 'string' && f.file.length > 0)
        .map((f) => {
          const cleanPath = f.file!.startsWith('lean/') ? f.file! : `lean/${f.file!}`;
          return {
            path: cleanPath,
            area: inferAreaFromPath(cleanPath),
            kind: 'formalized' as const,
            title: f.declaration || cleanPath.split('/').pop() || cleanPath,
            declaration: f.declaration,
            paperUrl: f.id,
            comparatorConfig: f.comparator_config,
          };
        });
    } else if (kind === 'comparator') {
      pool = manifest.comparatorChallenges.map((p) => {
        const meta = formByFile.get(p);
        return {
          path: p,
          area: 'ComparatorChallenges',
          kind: 'comparator' as const,
          title: meta?.declaration || p.replace(/^lean\/ComparatorChallenges\//, ''),
          declaration: meta?.declaration,
          paperUrl: meta?.id,
          comparatorConfig: meta?.comparator_config,
        };
      });
    } else if (kind === 'oai_modules') {
      pool = manifest.oaiModules.map((m) => ({
        path: m.path,
        area: m.area,
        kind: 'oai_module' as const,
        title: m.module,
      }));
    } else {
      // 'all' or 'paths': stream across all 211,637 .lean files!
      for (const p of allPaths) {
        const area = inferAreaFromPath(p);
        if (areaFilter && areaFilter !== 'all' && area.toLowerCase() !== areaFilter.toLowerCase()) {
          continue;
        }
        if (q && !p.toLowerCase().includes(q)) continue;
        const meta = formByFile.get(p);
        pool.push({
          path: p,
          area,
          kind: p.startsWith('lean/ComparatorChallenges/')
            ? 'comparator'
            : meta
              ? 'formalized'
              : 'lean_file',
          title: meta?.declaration || p.split('/').pop() || p,
          declaration: meta?.declaration,
          paperUrl: meta?.id,
          comparatorConfig: meta?.comparator_config,
        });
      }
    }

    if (kind !== 'all' && kind !== 'paths') {
      pool = pool.filter((item) => {
        if (areaFilter && areaFilter !== 'all' && item.area.toLowerCase() !== areaFilter.toLowerCase()) {
          return false;
        }
        if (q) {
          const hay = `${item.path} ${item.area} ${item.title} ${item.declaration ?? ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    const totalMatched = pool.length;
    const items = pool.slice(offset, offset + limit);

    res.json({
      repo: manifest.repo,
      branch: manifest.branch,
      indexedAtIso: manifest.indexedAtIso,
      summary: {
        totalLeanFiles: allPaths.length || manifest.totalLeanFiles,
        areaCount: manifest.areaStats.length,
        comparatorChallengeCount: manifest.comparatorChallengeCount,
        oaiTopModulesCount: manifest.oaiTopModulesCount,
        formalizedPapersCount: manifest.formalizedPapersCount,
        formalizedDeclarationsCount: manifest.formalizedDeclarationsCount,
      },
      areaStats: manifest.areaStats,
      totalMatched,
      offset,
      limit,
      items,
    });
  });

  // GET /api/openai-math/file?path=lean/...
  router.get('/file', limiter, async (req, res) => {
    const safePath = sanitizeLeanPath(req.query.path);
    if (!safePath) {
      res.status(400).json({ error: 'Invalid Lean file path. Expected lean/.../*.lean' });
      return;
    }

    try {
      const artifact = await fetchAndParseLeanFile(safePath);
      res.json({
        ...artifact,
        githubUrl: `https://github.com/openai/math/blob/main/${safePath}`,
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to fetch Lean file from openai/math.',
      });
    }
  });

  // POST /api/openai-math/ingest-batch
  router.post('/ingest-batch', limiter, async (req, res) => {
    const manifest = loadManifest();
    const allPaths = loadAllPaths();
    if (!manifest) {
      res.status(503).json({ error: 'OpenAI math Lean index unavailable.' });
      return;
    }

    const body = req.body as {
      paths?: unknown;
      area?: unknown;
      kind?: unknown;
      limit?: unknown;
    };

    const maxBatch = Math.max(1, Math.min(20, Number.parseInt(String(body?.limit ?? '8'), 10) || 8));
    let targetPaths: string[] = [];

    if (Array.isArray(body?.paths) && body.paths.length > 0) {
      for (const p of body.paths.slice(0, maxBatch)) {
        const clean = sanitizeLeanPath(p);
        if (clean) targetPaths.push(clean);
      }
    } else {
      const area = typeof body?.area === 'string' ? body.area.trim() : '';
      const kind = typeof body?.kind === 'string' ? body.kind : 'formalized';
      let candidates: string[] = [];

      if (area === 'ComparatorChallenges' || kind === 'comparator') {
        candidates = manifest.comparatorChallenges;
      } else if (area && area !== 'all') {
        const prefix = `lean/OAI/${area}/`;
        candidates = allPaths.filter((p) => p.startsWith(prefix));
      } else if (kind === 'oai_modules') {
        candidates = manifest.oaiModules.map((m) => m.path);
      } else {
        candidates = manifest.formalizations
          .map((f) => (f.file ? (f.file.startsWith('lean/') ? f.file : `lean/${f.file}`) : ''))
          .filter(Boolean);
      }

      // Deterministic spaced sampling across candidate pool
      if (candidates.length <= maxBatch) {
        targetPaths = candidates;
      } else {
        const stride = candidates.length / maxBatch;
        for (let i = 0; i < maxBatch; i++) {
          targetPaths.push(candidates[Math.floor(i * stride)]);
        }
      }
    }

    targetPaths = Array.from(new Set(targetPaths)).slice(0, maxBatch);
    if (targetPaths.length === 0) {
      res.status(400).json({ error: 'No matching Lean files found to ingest into JEPA.' });
      return;
    }

    const settled = await Promise.allSettled(targetPaths.map((p) => fetchAndParseLeanFile(p)));
    const parsed: ParsedLeanArtifact[] = [];
    const failedPaths: string[] = [];

    settled.forEach((entry, idx) => {
      if (entry.status === 'fulfilled') {
        parsed.push(entry.value);
      } else {
        failedPaths.push(targetPaths[idx]);
      }
    });

    if (parsed.length === 0) {
      res.status(502).json({
        error: 'Failed to retrieve Lean sources from GitHub openai/math.',
        failedPaths,
      });
      return;
    }

    const trajectoryFramesQ15: number[][] = [];
    let totalTheorems = 0;
    let totalSorry = 0;

    for (const art of parsed) {
      totalTheorems += art.declarations.length;
      totalSorry += art.sorryCount;
      for (const row of art.q15TrajectoryMatrix.slice(0, 3)) {
        trajectoryFramesQ15.push(row);
      }
    }

    res.json({
      ok: true,
      totalCorpusLeanFiles: allPaths.length,
      ingestedCount: parsed.length,
      failedCount: failedPaths.length,
      totalDeclarations: totalTheorems,
      sorryCount: totalSorry,
      verifiedCount: parsed.filter((a) => a.sorryCount === 0).length,
      trajectoryFramesQ15,
      files: parsed.map((a) => ({
        path: a.path,
        area: a.area,
        moduleName: a.moduleName,
        lineCount: a.lineCount,
        declarations: a.declarations.slice(0, 8),
        sorryCount: a.sorryCount,
        importsCount: a.imports.length,
        q15SignatureHex: a.q15SignatureHex,
        sha256: a.sha256,
      })),
    });
  });

  return router;
}
