import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CameraOff, Loader2, ShieldCheck, Smile } from 'lucide-react';

/**
 * Camera presence step: follow the dot with your head, then smile.
 *
 * Everything runs on this device with MediaPipe Face Landmarker (WebAssembly). No frame, photo or
 * face measurement is uploaded or stored; only a short transcript of which steps passed and when
 * leaves this component, and the caller reduces that to a SHA-256 commitment.
 *
 * This is a "a person is here and paying attention" check layered on top of the passkey. The
 * passkey (Face ID / Touch ID / Windows Hello / phone) is what actually proves who you are.
 */

export type PresenceStep = 'left' | 'right' | 'up' | 'down' | 'smile';

export interface PresenceTranscriptEntry {
  step: PresenceStep;
  ms: number;
  v: number;
}

interface PresenceCheckProps {
  onDone: (transcript: PresenceTranscriptEntry[]) => void;
  onSkip: (reason: string) => void;
}

const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const HOLD_FRAMES = 6;
const CALIBRATION_FRAMES = 12;
const TIMEOUT_MS = 60_000;

const STEP_TEXT: Record<PresenceStep, string> = {
  left: 'Turn your head toward the dot',
  right: 'Turn your head toward the dot',
  up: 'Tilt your head up toward the dot',
  down: 'Tilt your head down toward the dot',
  smile: 'Now give us a smile',
};

const DOT_POSITION: Record<Exclude<PresenceStep, 'smile'>, React.CSSProperties> = {
  left: { left: '4%', top: '50%', transform: 'translate(-50%, -50%)' },
  right: { right: '4%', top: '50%', transform: 'translate(50%, -50%)' },
  up: { left: '50%', top: '4%', transform: 'translate(-50%, -50%)' },
  down: { left: '50%', bottom: '4%', transform: 'translate(-50%, 50%)' },
};

function shuffledSteps(): PresenceStep[] {
  const turns: PresenceStep[] = ['left', 'right', 'up', 'down'];
  const rand = new Uint32Array(turns.length);
  crypto.getRandomValues(rand);
  for (let i = turns.length - 1; i > 0; i--) {
    const j = rand[i] % (i + 1);
    [turns[i], turns[j]] = [turns[j], turns[i]];
  }
  return [...turns, 'smile'];
}

type Landmark = { x: number; y: number };

/** Head-pose ratios from landmarks, in mirrored (on-screen) coordinates. */
function poseRatios(lm: Landmark[]): { yaw: number; pitch: number } | null {
  const nose = lm[1];
  const cheekA = lm[234];
  const cheekB = lm[454];
  const top = lm[10];
  const chin = lm[152];
  if (!nose || !cheekA || !cheekB || !top || !chin) return null;
  const mx = (p: Landmark) => 1 - p.x;
  const lo = Math.min(mx(cheekA), mx(cheekB));
  const hi = Math.max(mx(cheekA), mx(cheekB));
  const height = chin.y - top.y;
  if (hi - lo < 1e-3 || height < 1e-3) return null;
  return { yaw: (mx(nose) - lo) / (hi - lo), pitch: (nose.y - top.y) / height };
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export const PresenceCheck: React.FC<PresenceCheckProps> = ({ onDone, onSkip }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<'starting' | 'running' | 'done' | 'failed'>('starting');
  const [failReason, setFailReason] = useState<string>('');
  const [steps] = useState<PresenceStep[]>(shuffledSteps);
  const [stepIndex, setStepIndex] = useState(0);
  const [faceVisible, setFaceVisible] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  const fail = useCallback((reason: string) => {
    setFailReason(reason);
    setPhase('failed');
  }, []);

  useEffect(() => {
    let cancelled = false;
    let stream: MediaStream | null = null;
    let raf = 0;
    let landmarker: { detectForVideo: (v: HTMLVideoElement, t: number) => unknown; close: () => void } | null =
      null;

    const run = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        fail('This browser has no camera access.');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
      } catch (error) {
        const name = (error as { name?: string })?.name;
        fail(
          name === 'NotAllowedError'
            ? 'Camera permission was declined.'
            : name === 'NotFoundError'
              ? 'No camera was found.'
              : 'The camera could not be started.',
        );
        return;
      }
      if (cancelled) return;
      const video = videoRef.current;
      if (!video) return;
      video.srcObject = stream;
      await video.play().catch(() => {});

      try {
        const [{ FaceLandmarker }, loaderUrl, binaryUrl] = await Promise.all([
          import('@mediapipe/tasks-vision'),
          import('@mediapipe/tasks-vision/vision_wasm_internal.js?url').then((m) => m.default as string),
          import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url').then((m) => m.default as string),
        ]);
        landmarker = (await FaceLandmarker.createFromOptions(
          { wasmLoaderPath: loaderUrl, wasmBinaryPath: binaryUrl },
          {
            baseOptions: { modelAssetPath: MODEL_URL, delegate: 'GPU' },
            runningMode: 'VIDEO',
            numFaces: 1,
            outputFaceBlendshapes: true,
          },
        )) as unknown as typeof landmarker;
      } catch {
        fail('Face tracking could not load on this device.');
        return;
      }
      if (cancelled) return;
      setPhase('running');

      const startedAt = performance.now();
      const transcript: PresenceTranscriptEntry[] = [];
      let index = 0;
      let hold = 0;
      let calibrated = 0;
      let baseYaw = 0;
      let basePitch = 0;
      let lastFace = false;

      const tick = () => {
        if (cancelled || !landmarker || !video) return;
        const now = performance.now();
        if (now - startedAt > TIMEOUT_MS) {
          fail("We couldn't follow your face in time.");
          return;
        }
        if (video.readyState >= 2) {
          const result = landmarker.detectForVideo(video, now) as {
            faceLandmarks?: Landmark[][];
            faceBlendshapes?: { categories: { categoryName: string; score: number }[] }[];
          };
          const lm = result.faceLandmarks?.[0];
          const pose = lm ? poseRatios(lm) : null;
          const hasFace = Boolean(pose);
          if (hasFace !== lastFace) {
            lastFace = hasFace;
            setFaceVisible(hasFace);
          }
          if (pose) {
            if (calibrated < CALIBRATION_FRAMES) {
              baseYaw += pose.yaw / CALIBRATION_FRAMES;
              basePitch += pose.pitch / CALIBRATION_FRAMES;
              calibrated += 1;
            } else {
              const step = steps[index];
              let value = 0;
              let ok = false;
              if (step === 'smile') {
                const cats = result.faceBlendshapes?.[0]?.categories ?? [];
                const score = (name: string) => cats.find((c) => c.categoryName === name)?.score ?? 0;
                value = (score('mouthSmileLeft') + score('mouthSmileRight')) / 2;
                ok = value > 0.5;
              } else {
                const dYaw = pose.yaw - baseYaw;
                const dPitch = pose.pitch - basePitch;
                value = step === 'left' || step === 'right' ? dYaw : dPitch;
                ok =
                  (step === 'left' && dYaw < -0.12) ||
                  (step === 'right' && dYaw > 0.12) ||
                  (step === 'up' && dPitch < -0.06) ||
                  (step === 'down' && dPitch > 0.06);
              }
              hold = ok ? hold + 1 : 0;
              if (hold >= HOLD_FRAMES) {
                transcript.push({ step, ms: Math.round((now - startedAt) / 50) * 50, v: round2(value) });
                hold = 0;
                index += 1;
                if (index >= steps.length) {
                  setPhase('done');
                  onDoneRef.current(transcript);
                  return;
                }
                setStepIndex(index);
              }
            }
          } else {
            hold = 0;
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };

    void run();
    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
      try {
        landmarker?.close();
      } catch {
        // ignore
      }
    };
  }, [fail, steps]);

  const step = steps[stepIndex];

  if (phase === 'failed') {
    return (
      <div className="flex flex-col items-center gap-3 rounded-xl border border-zinc-800 bg-zinc-950 p-5 text-center">
        <CameraOff className="h-8 w-8 text-zinc-500" aria-hidden />
        <p className="text-sm text-zinc-300">{failReason}</p>
        <button
          type="button"
          onClick={() => onSkip(failReason)}
          className="rounded-lg bg-[#ea6433] px-4 py-2 text-sm font-semibold text-white hover:bg-[#f07445]"
        >
          Continue without the camera
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative aspect-square w-60 max-w-full">
        <div className="absolute inset-0 overflow-hidden rounded-full border-4 border-zinc-800 bg-black">
          <video
            ref={videoRef}
            playsInline
            muted
            className="h-full w-full -scale-x-100 object-cover"
            aria-label="Your camera preview. It stays on this device."
          />
          {phase === 'starting' && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/60">
              <Loader2 className="h-8 w-8 animate-spin text-zinc-300" aria-hidden />
            </div>
          )}
        </div>
        {phase === 'running' && step !== 'smile' && (
          <span
            className="absolute h-5 w-5 animate-pulse rounded-full bg-[#ea6433] shadow-[0_0_18px_#ea6433]"
            style={DOT_POSITION[step]}
            aria-hidden
          />
        )}
        {phase === 'running' && step === 'smile' && (
          <Smile className="absolute -bottom-3 left-1/2 h-8 w-8 -translate-x-1/2 text-[#ea6433]" aria-hidden />
        )}
        {phase === 'done' && (
          <div className="absolute inset-0 flex items-center justify-center rounded-full bg-emerald-500/20">
            <ShieldCheck className="h-14 w-14 text-emerald-400" aria-hidden />
          </div>
        )}
      </div>

      <div className="text-center" aria-live="polite">
        <p className="text-base font-medium text-white">
          {phase === 'starting'
            ? 'Starting your camera…'
            : phase === 'done'
              ? 'Thanks, you’re all set'
              : faceVisible
                ? STEP_TEXT[step]
                : 'Center your face in the circle'}
        </p>
        <div className="mt-2 flex justify-center gap-1.5" aria-hidden>
          {steps.map((s, i) => (
            <span
              key={s}
              className={`h-1.5 w-6 rounded-full ${
                phase === 'done' || i < stepIndex ? 'bg-emerald-400' : i === stepIndex ? 'bg-[#ea6433]' : 'bg-zinc-700'
              }`}
            />
          ))}
        </div>
        <p className="mt-3 text-xs text-zinc-500">Your camera image never leaves this device. We don’t save photos.</p>
      </div>

      {phase !== 'done' && (
        <button
          type="button"
          onClick={() => onSkip('skipped')}
          className="text-xs text-zinc-500 underline-offset-2 hover:text-zinc-300 hover:underline"
        >
          Skip the camera
        </button>
      )}
    </div>
  );
};
