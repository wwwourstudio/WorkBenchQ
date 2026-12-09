import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { TileFrame4D, TileStatus } from '../types/workbench';

interface ConstellationCanvasProps {
  tiles: TileFrame4D[];
  selectedTileId: number | null;
  onSelectTile: (tileId: number) => void;
  statusFilter: 'all' | TileStatus;
  viewMode3D: boolean;
  epsQ15?: number;
  maxResyncTicks?: number;
  slabSliceT?: number | null;
  heroMode?: boolean;
  heightClass?: string;
}

type CameraPreset = 'perspective' | 'top' | 'front' | 'reset';

const STATUS_COLORS: Record<TileStatus, string> = {
  nominal: '#D4D4DC',
  divergent: '#FF5516',
  resync: '#F59E0B',
  anchored: '#10B981',
  rolled_back: '#EF4444',
};

const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _color = new THREE.Color();
const _raycaster = new THREE.Raycaster();
const _pointer = new THREE.Vector2();

function detectSoftwareWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const ConstellationCanvas: React.FC<ConstellationCanvasProps> = ({
  tiles,
  selectedTileId,
  onSelectTile,
  statusFilter,
  viewMode3D,
  epsQ15 = 128,
  maxResyncTicks = 32,
  slabSliceT = null,
  heroMode = false,
  heightClass = 'h-[420px]',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const canvas2DRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [showRicciOverlay, setShowRicciOverlay] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [hoveredInfo, setHoveredInfo] = useState<{
    tileId: number;
    x: number;
    y: number;
    containerWidth: number;
    status: TileStatus;
    residual: number;
    isAnchor: boolean;
    thresholdProximity: number;
  } | null>(null);

  const filteredTiles = useMemo(() => {
    const hasSlabMatch = slabSliceT !== null && tiles.some((x) => x.coord[3] === slabSliceT);
    return tiles.filter((t) => {
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (hasSlabMatch && t.coord[3] !== slabSliceT) return false;
      return true;
    });
  }, [tiles, statusFilter, slabSliceT]);

  // Mutable refs so React UI updates never tear down or reset WebGL renderer
  const dataRef = useRef({
    filtered: filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    heroMode,
    showRicciOverlay,
    onSelectTile,
  });
  dataRef.current = {
    filtered: filteredTiles,
    selectedTileId,
    epsQ15,
    maxResyncTicks,
    heroMode,
    showRicciOverlay,
    onSelectTile,
  };

  const sceneHandlersRef = useRef<{
    syncInstances: () => void;
    applyPreset: (preset: CameraPreset) => void;
  }>({
    syncInstances: () => {},
    applyPreset: () => {},
  });

  // Live 3D Three.js Scene Lifecycle
  useEffect(() => {
    if (!viewMode3D) return;
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = Math.max(240, container.clientWidth || 640);
    const height = Math.max(220, container.clientHeight || 400);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.domElement.className = 'block h-full w-full cursor-crosshair touch-none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const bgHex = dataRef.current.heroMode ? 0x050505 : 0x07070a;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.085);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 80);
    camera.position.set(2.9, 2.2, 3.6);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.6;
    controls.maxDistance = 11.0;
    controls.enablePan = !dataRef.current.heroMode;
    controls.autoRotate = dataRef.current.heroMode && !isSoftwareGl;
    controls.autoRotateSpeed = 0.65;

    // Warm key + cool sky/ground fill + rim accent
    const hemi = new THREE.HemisphereLight(0x9ec5ff, 0x1a1412, 0.55);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xfff0dd, 1.35);
    keyLight.position.set(4.5, 6.0, 4.0);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xff6b35, 0.65);
    rimLight.position.set(-4.0, -2.0, -3.5);
    scene.add(rimLight);

    // Subtle ground reference grid in instrument mode
    const gridHelper = new THREE.GridHelper(4.8, 16, 0x2a2a34, 0x16161d);
    gridHelper.position.y = -1.38;
    gridHelper.visible = !dataRef.current.heroMode;
    scene.add(gridHelper);

    // Instanced tile constellation (up to 512 tiles)
    const maxCapacity = 512;
    const nodeGeo = new THREE.IcosahedronGeometry(0.056, 1);
    const nodeMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.28,
      metalness: 0.45,
      clearcoat: 0.45,
    });
    const instanced = new THREE.InstancedMesh(nodeGeo, nodeMat, maxCapacity);
    instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    instanced.frustumCulled = false;
    scene.add(instanced);

    // Selection halo ring
    const haloGeo = new THREE.TorusGeometry(0.11, 0.012, 10, 32);
    const haloMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const haloMesh = new THREE.Mesh(haloGeo, haloMat);
    haloMesh.visible = false;
    scene.add(haloMesh);

    // Regular & Wormhole truss struts (two LineSegments passes for crisp Regge / wormhole contrast)
    const maxEdges = 512;
    const regularEdgePos = new Float32Array(maxEdges * 6);
    const wormholeEdgePos = new Float32Array(maxEdges * 6);
    const regularGeo = new THREE.BufferGeometry();
    regularGeo.setAttribute('position', new THREE.BufferAttribute(regularEdgePos, 3));
    const regularMat = new THREE.LineBasicMaterial({
      color: 0x6b7280,
      transparent: true,
      opacity: 0.24,
    });
    const regularLines = new THREE.LineSegments(regularGeo, regularMat);
    regularLines.frustumCulled = false;
    scene.add(regularLines);

    const wormholeGeo = new THREE.BufferGeometry();
    wormholeGeo.setAttribute('position', new THREE.BufferAttribute(wormholeEdgePos, 3));
    const wormholeMat = new THREE.LineBasicMaterial({
      color: 0xff5516,
      transparent: true,
      opacity: 0.65,
    });
    const wormholeLines = new THREE.LineSegments(wormholeGeo, wormholeMat);
    wormholeLines.frustumCulled = false;
    scene.add(wormholeLines);

    // Cached world positions for fast raycasting without allocations
    const cachedPositions: Array<{ tileId: number; x: number; y: number; z: number; status: TileStatus; res: number; isAnchor: boolean; prox: number }> = [];

    const syncInstances = () => {
      const { filtered, selectedTileId: selId, epsQ15: eps, maxResyncTicks: maxR, heroMode: hero, showRicciOverlay: ricciOn } =
        dataRef.current;
      const count = Math.min(maxCapacity, filtered.length);
      instanced.count = count;
      cachedPositions.length = 0;

      const maxCoord = Math.max(
        1,
        ...filtered.map((t) => Math.max(t.coord[0], t.coord[1], t.coord[2])),
      );

      let foundSelected = false;
      for (let i = 0; i < count; i++) {
        const t = filtered[i];
        let x: number;
        let y: number;
        let z: number;

        if (hero) {
          const phi = Math.acos(1 - (2 * (i + 0.5)) / Math.max(1, count));
          const theta = Math.PI * (1 + Math.sqrt(5)) * i;
          const rOff = t.status === 'nominal' ? 1.38 : 1.5;
          x = Math.cos(theta) * Math.sin(phi) * rOff;
          y = Math.sin(theta) * Math.sin(phi) * rOff;
          z = Math.cos(phi) * rOff;
        } else {
          x = (t.coord[0] / maxCoord - 0.5) * 2.4;
          y = (t.coord[1] / maxCoord - 0.5) * 2.1;
          z = (t.coord[2] / maxCoord - 0.5) * 2.4;
        }

        const res = Math.abs(t.actualQ15 - t.predQ15);
        const isAnchor = t.status === 'anchored' || t.anchorSourceQubit !== null;
        const prox = Math.max(res / Math.max(1, eps), t.ticksSinceAnchor / Math.max(1, maxR));
        const scale =
          t.tileId === selId
            ? 1.75
            : isAnchor
            ? 1.45
            : t.status !== 'nominal'
            ? 1.32
            : 0.9;

        _vec3A.set(x, y, z);
        _quat.identity();
        _vec3B.set(scale, scale, scale);
        _mat4.compose(_vec3A, _quat, _vec3B);
        instanced.setMatrixAt(i, _mat4);

        if (ricciOn) {
          const heat = Math.min(1, res / Math.max(1, eps * 2.5));
          _color.setRGB(0.18 + heat * 0.82, 0.35 + (1 - heat) * 0.45, 0.9 - heat * 0.72);
        } else {
          const hex = isAnchor && t.status === 'nominal' ? STATUS_COLORS.anchored : STATUS_COLORS[t.status];
          _color.set(hex);
        }
        instanced.setColorAt(i, _color);

        if (t.tileId === selId) {
          foundSelected = true;
          haloMesh.position.set(x, y, z);
          haloMesh.visible = true;
        }

        cachedPositions.push({ tileId: t.tileId, x, y, z, status: t.status, res, isAnchor, prox });
      }

      if (!foundSelected) haloMesh.visible = false;
      instanced.instanceMatrix.needsUpdate = true;
      if (instanced.instanceColor) instanced.instanceColor.needsUpdate = true;
      instanced.computeBoundingSphere();

      // Update regular vs wormhole truss struts
      let regCount = 0;
      let wormCount = 0;
      const edgeLimit = Math.min(cachedPositions.length, 160);
      for (let i = 0; i < edgeLimit; i++) {
        const a = cachedPositions[i];
        const b1 = cachedPositions[(i + 1) % edgeLimit];
        const b2 = cachedPositions[(i + 7) % edgeLimit];
        for (const b of [b1, b2]) {
          if (!b) continue;
          const isHot = a.status !== 'nominal' || b.status !== 'nominal' || a.isAnchor || b.isAnchor;
          if (isHot && wormCount < maxEdges) {
            const off = wormCount * 6;
            wormholeEdgePos[off] = a.x;
            wormholeEdgePos[off + 1] = a.y;
            wormholeEdgePos[off + 2] = a.z;
            wormholeEdgePos[off + 3] = b.x;
            wormholeEdgePos[off + 4] = b.y;
            wormholeEdgePos[off + 5] = b.z;
            wormCount += 1;
          } else if (!isHot && regCount < maxEdges) {
            const off = regCount * 6;
            regularEdgePos[off] = a.x;
            regularEdgePos[off + 1] = a.y;
            regularEdgePos[off + 2] = a.z;
            regularEdgePos[off + 3] = b.x;
            regularEdgePos[off + 4] = b.y;
            regularEdgePos[off + 5] = b.z;
            regCount += 1;
          }
        }
      }
      regularGeo.setDrawRange(0, regCount * 2);
      regularGeo.attributes.position.needsUpdate = true;
      wormholeGeo.setDrawRange(0, wormCount * 2);
      wormholeGeo.attributes.position.needsUpdate = true;
      wormholeMat.color.setHex(ricciOn ? 0xf59e0b : 0xff5516);
    };

    // Smooth camera preset damping state
    const camTargetPos = new THREE.Vector3(2.9, 2.2, 3.6);
    const camTransition = { active: false };
    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (!gl || typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        const now = performance.now();
        const delta = Math.min(0.05, (now - lastTime) / 1000);
        lastTime = now;

        if (camTransition.active) {
          camera.position.x = THREE.MathUtils.damp(camera.position.x, camTargetPos.x, 7, delta);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, camTargetPos.y, 7, delta);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, camTargetPos.z, 7, delta);
          controls.target.set(0, 0, 0);
          if (camera.position.distanceTo(camTargetPos) < 0.025) {
            camera.position.copy(camTargetPos);
            camTransition.active = false;
          } else {
            renderDirty = true;
          }
        }

        if (haloMesh.visible) {
          haloMesh.lookAt(camera.position);
        }
        controls.update();
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty || (dataRef.current.heroMode && !isSoftwareGl)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    const applyPreset = (preset: CameraPreset) => {
      if (preset === 'top') camTargetPos.set(0.01, 4.4, 0.01);
      else if (preset === 'front') camTargetPos.set(0, 0.35, 4.4);
      else camTargetPos.set(2.9, 2.2, 3.6);
      camTransition.active = true;
      requestRender();
    };

    const handleControlStart = () => {
      camTransition.active = false;
    };
    const handleControlChange = () => {
      requestRender();
    };
    controls.addEventListener('start', handleControlStart);
    controls.addEventListener('change', handleControlChange);

    // Throttled pointermove hover raycast & click pick
    let lastMoveMs = 0;
    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveMs < 40) return;
      lastMoveMs = now;
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObject(instanced, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const meta = cachedPositions[hits[0].instanceId];
        if (meta) {
          setHoveredInfo({
            tileId: meta.tileId,
            x: e.clientX - rect.left,
            y: e.clientY - rect.top,
            containerWidth: rect.width,
            status: meta.status,
            residual: meta.res,
            isAnchor: meta.isAnchor,
            thresholdProximity: meta.prox,
          });
          return;
        }
      }
      setHoveredInfo(null);
    };

    const onClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      _pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      _raycaster.setFromCamera(_pointer, camera);
      const hits = _raycaster.intersectObject(instanced, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const meta = cachedPositions[hits[0].instanceId];
        if (meta) dataRef.current.onSelectTile(meta.tileId);
      }
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('click', onClick);

    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(200, Math.floor(entry.contentRect.width));
      const h = Math.max(200, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    });
    ro.observe(container);

    sceneHandlersRef.current = {
      syncInstances: () => {
        syncInstances();
        requestRender();
      },
      applyPreset,
    };

    syncInstances();
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('start', handleControlStart);
      controls.removeEventListener('change', handleControlChange);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('click', onClick);
      controls.dispose();
      nodeGeo.dispose();
      nodeMat.dispose();
      haloGeo.dispose();
      haloMat.dispose();
      regularGeo.dispose();
      regularMat.dispose();
      wormholeGeo.dispose();
      wormholeMat.dispose();
      envTex.dispose();
      renderer.dispose();
      sceneHandlersRef.current = { syncInstances: () => {}, applyPreset: () => {} };
    };
  }, [viewMode3D]);

  // Sync updated tiles / highlights / Ricci heatmap into existing Three.js scene without reset
  useEffect(() => {
    if (viewMode3D) {
      sceneHandlersRef.current.syncInstances();
    }
  }, [filteredTiles, selectedTileId, epsQ15, maxResyncTicks, showRicciOverlay, viewMode3D]);

  // 2D Matrix Heatmap fallback when viewMode3D === false
  useEffect(() => {
    if (viewMode3D) return;
    const canvas = canvas2DRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(200, Math.floor(rect.width));
    const h = Math.max(200, Math.floor(rect.height));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#07070A';
    ctx.fillRect(0, 0, w, h);

    const cols = Math.max(4, Math.ceil(Math.sqrt(Math.max(1, filteredTiles.length))));
    const rows = Math.max(1, Math.ceil(filteredTiles.length / cols));
    const pad = 18;
    const cellW = Math.max(6, (w - pad * 2) / cols);
    const cellH = Math.max(6, (h - pad * 2) / rows);

    filteredTiles.forEach((t, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      const cx = pad + col * cellW;
      const cy = pad + row * cellH;
      const res = Math.abs(t.actualQ15 - t.predQ15);
      ctx.fillStyle =
        t.status === 'nominal'
          ? `rgba(255,255,255,${Math.min(0.24, 0.06 + res / 1200)})`
          : STATUS_COLORS[t.status];
      ctx.fillRect(cx + 1, cy + 1, Math.max(2, cellW - 2), Math.max(2, cellH - 2));

      if (selectedTileId === t.tileId) {
        ctx.strokeStyle = '#FFFFFF';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(cx + 1, cy + 1, Math.max(2, cellW - 2), Math.max(2, cellH - 2));
      }
    });
  }, [viewMode3D, filteredTiles, selectedTileId]);

  const handle2DClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const lx = e.clientX - rect.left;
    const ly = e.clientY - rect.top;
    const cols = Math.max(4, Math.ceil(Math.sqrt(Math.max(1, filteredTiles.length))));
    const rows = Math.max(1, Math.ceil(filteredTiles.length / cols));
    const pad = 18;
    const cellW = Math.max(6, (rect.width - pad * 2) / cols);
    const cellH = Math.max(6, (rect.height - pad * 2) / rows);
    const col = Math.floor((lx - pad) / cellW);
    const row = Math.floor((ly - pad) / cellH);
    const idx = row * cols + col;
    if (col >= 0 && col < cols && row >= 0 && row < rows && filteredTiles[idx]) {
      onSelectTile(filteredTiles[idx].tileId);
    }
  };

  const selectPreset = (preset: CameraPreset) => {
    setCameraPreset(preset);
    sceneHandlersRef.current.applyPreset(preset);
  };

  return (
    <div className={`relative w-full overflow-hidden bg-[#07070A] ${heightClass}`}>
      {/* Isolated WebGL mount container outside sibling HUD */}
      {viewMode3D ? (
        <div ref={mountRef} className="h-full w-full" />
      ) : (
        <canvas
          ref={canvas2DRef}
          onClick={handle2DClick}
          className="block h-full w-full cursor-crosshair"
        />
      )}

      {/* Minimal top-left static legend (no backdrop-filter over WebGL) */}
      {!heroMode && (
        <div className="pointer-events-none absolute left-3 top-3 flex flex-wrap items-center gap-3 rounded border border-white/[0.08] bg-[#09090D]/90 px-2.5 py-1.5 font-mono text-[11px] text-[#8E8E98]">
          <span className="inline-flex items-center gap-1.5 text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-white" aria-hidden="true" />
            Nominal
          </span>
          <span className="inline-flex items-center gap-1.5 text-[#FF5516]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#FF5516]" aria-hidden="true" />
            Divergent
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-400">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-400" aria-hidden="true" />
            Resync
          </span>
          <span className="inline-flex items-center gap-1.5 text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-[2px] bg-emerald-400" aria-hidden="true" />
            50Q Anchor
          </span>
          <span className="inline-flex items-center gap-1.5 text-rose-400">
            <span className="h-1.5 w-1.5 rounded-[2px] bg-rose-400" aria-hidden="true" />
            Rollback
          </span>
        </div>
      )}

      {/* Collapsible Bottom Instrument Dock (Zero Center Occlusion) */}
      {viewMode3D && !heroMode && (
        <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 flex-col items-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((v) => !v)}
            className="mb-1 rounded border border-white/[0.1] bg-[#0B0B10]/95 px-2.5 py-0.5 font-mono text-[10px] text-[#8E8E98] hover:text-white"
          >
            {dockCollapsed ? 'Show Controls' : 'Hide Controls'}
          </button>

          {!dockCollapsed && (
            <div className="flex flex-nowrap items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#0B0B10]/95 px-2.5 py-1.5 font-mono text-[11px]">
              {(['perspective', 'top', 'front', 'reset'] as CameraPreset[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => selectPreset(p)}
                  className={`rounded px-2 py-0.5 capitalize transition-colors ${
                    cameraPreset === p
                      ? 'bg-[#FF5516] text-white'
                      : 'text-[#8E8E98] hover:text-white'
                  }`}
                >
                  {p === 'top' ? 't-Slab Top' : p === 'front' ? 'Front Lattice' : p}
                </button>
              ))}
              <span className="h-3 w-px shrink-0 bg-white/[0.12]" aria-hidden="true" />
              <button
                type="button"
                onClick={() => setShowRicciOverlay((v) => !v)}
                className={`rounded px-2 py-0.5 transition-colors ${
                  showRicciOverlay
                    ? 'border border-amber-500/40 bg-amber-500/20 text-amber-300'
                    : 'text-[#8E8E98] hover:text-white'
                }`}
              >
                {showRicciOverlay ? 'Regge Ricci: ON' : 'Regge Ricci Overlay'}
              </button>
            </div>
          )}
        </div>
      )}

      {hoveredInfo && (
        <div
          className="pointer-events-none absolute z-20 rounded border border-white/[0.14] bg-[#0B0B0E]/95 px-2.5 py-1.5 font-mono text-[11px] text-white tabular-nums"
          style={{
            left: Math.max(8, Math.min(hoveredInfo.x + 12, Math.max(8, hoveredInfo.containerWidth - 220))),
            top: Math.max(8, hoveredInfo.y - 48),
          }}
        >
          <div>
            Tile #{hoveredInfo.tileId} · {hoveredInfo.isAnchor ? '50Q Anchor · ' : ''}
            {hoveredInfo.status}
          </div>
          <div className="text-[#8E8E98]">
            |residual| = {hoveredInfo.residual} Q15 ({Math.round(hoveredInfo.thresholdProximity * 100)}% bound)
          </div>
        </div>
      )}
    </div>
  );
};
