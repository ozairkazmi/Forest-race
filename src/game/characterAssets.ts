import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import {
  CHARACTER_ROSTER,
  CharacterDefinition,
  CharacterId,
  EmoteId,
  getCharacterDefinition,
} from '../shared/worldTypes';

export interface CharacterModelTemplate {
  def: CharacterDefinition;
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  idleClip: THREE.AnimationClip | null;
  walkClip: THREE.AnimationClip | null;
  runClip: THREE.AnimationClip | null;
  jumpClip: THREE.AnimationClip | null;
  localBounds: {
    minY: number;
    maxY: number;
    halfW: number;
    halfD: number;
  };
  normalizedScale: number;
  centerOffset: THREE.Vector3;
}

interface GpuHumanoidUniforms {
  uTime: { value: number };
  uPhase: { value: number };
  uIdleW: { value: number };
  uWalkW: { value: number };
  uRunW: { value: number };
  uJumpW: { value: number };
  uLandSquash: { value: number };
  uBank: { value: number };
  uEmoteWave: { value: number };
  uEmoteCheer: { value: number };
  uEmoteSit: { value: number };
  uEmotePoint: { value: number };
  uMinY: { value: number };
  uMaxY: { value: number };
  uHalfW: { value: number };
}

export interface PlayableCharacterRig {
  characterId: CharacterId;
  root: THREE.Group;
  bodyPivot: THREE.Group;
  labelSprite: THREE.Sprite | null;
  chatSprite: THREE.Sprite;
  updateAnimation: (
    speed: number,
    isJumping: boolean,
    isSprinting: boolean,
    emote: EmoteId,
    dt: number,
    bankAngle: number,
  ) => void;
  setColor: (hex: string) => void;
  setChatBubble: (text: string | null) => void;
  dispose: () => void;
}

// Shared template cache (loaded once, reused across Character Selection Room, local player & multiplayer)
const templateCache = new Map<CharacterId, CharacterModelTemplate>();
const inflightLoads = new Map<CharacterId, Promise<CharacterModelTemplate>>();
let sharedContactShadowTex: THREE.CanvasTexture | null = null;
let sharedShadowProxyGeo: THREE.CapsuleGeometry | null = null;
let sharedShadowProxyMat: THREE.MeshBasicMaterial | null = null;

const gltfLoader = new GLTFLoader();

function getSharedContactShadowTex(): THREE.CanvasTexture {
  if (sharedContactShadowTex) return sharedContactShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 6, 64, 64, 60);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  g.addColorStop(0.58, 'rgba(0, 0, 0, 0.24)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  sharedContactShadowTex = new THREE.CanvasTexture(canvas);
  return sharedContactShadowTex;
}

function getSharedShadowProxy(): {
  geo: THREE.CapsuleGeometry;
  mat: THREE.MeshBasicMaterial;
} {
  if (!sharedShadowProxyGeo) {
    sharedShadowProxyGeo = new THREE.CapsuleGeometry(0.32, 1.12, 4, 8);
    sharedShadowProxyGeo.translate(0, 0.92, 0);
  }
  if (!sharedShadowProxyMat) {
    sharedShadowProxyMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    });
  }
  return { geo: sharedShadowProxyGeo, mat: sharedShadowProxyMat };
}

function createNameLabelSprite(name: string, accentColor: string, height: number): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 18, 14, 0.84)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 10, 232, 44, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 15), 128, 33);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.6, 0.65, 1);
  sprite.position.set(0, height + 0.62, 0);
  sprite.renderOrder = 10;
  return sprite;
}

function drawSpeechBubble(canvas: HTMLCanvasElement, text: string) {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const clipped = text.length > 32 ? `${text.slice(0, 31)}…` : text;
  ctx.font = '600 22px "Plus Jakarta Sans", sans-serif';
  const tw = Math.min(440, Math.max(120, ctx.measureText(clipped).width + 44));
  const x = (canvas.width - tw) * 0.5;
  const y = 14;
  const h = 58;

  ctx.fillStyle = 'rgba(12, 23, 17, 0.92)';
  ctx.strokeStyle = 'rgba(110, 231, 183, 0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(x, y, tw, h, 14);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(canvas.width * 0.5 - 10, y + h);
  ctx.lineTo(canvas.width * 0.5, y + h + 14);
  ctx.lineTo(canvas.width * 0.5 + 10, y + h);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(clipped, canvas.width * 0.5, y + h * 0.5 + 1);
}

function tuneCharacterMaterials(root: THREE.Object3D, maxAniso: number) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    // Keep shadows on lightweight capsule proxy for silky-smooth 60 FPS across all 6 models
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    // SkinnedMeshes should never disappear when bones deform past initial bind-pose bounds
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) {
      mesh.frustumCulled = false;
    }

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) std.map.anisotropy = maxAniso;
      if (std.normalMap) std.normalMap.anisotropy = maxAniso;
      if (std.roughnessMap) std.roughnessMap.anisotropy = maxAniso;
      if (std.metalnessMap) std.metalnessMap.anisotropy = maxAniso;
      std.envMapIntensity = 1.1;
    }
  });
}

function findClip(clips: THREE.AnimationClip[], pattern: RegExp): THREE.AnimationClip | null {
  return clips.find((c) => pattern.test(c.name)) ?? null;
}

/**
 * Builds a clean, relaxed human Idle AnimationClip directly from the walk clip's neutral stance
 * (t = 0.50s has arms naturally lowered at the sides, upright hips, and balanced legs — eliminating A-pose).
 * Adds gentle living breath & shoulder settle over a 3.6s loop.
 */
function findSegment(times: ArrayLike<number>, t: number): [number, number, number] {
  const n = times.length;
  if (n === 0) return [0, 0, 0];
  if (n === 1 || t <= times[0]) return [0, 0, 0];
  if (t >= times[n - 1]) return [n - 1, n - 1, 0];
  for (let i = 0; i < n - 1; i++) {
    const t0 = times[i];
    const t1 = times[i + 1];
    if (t >= t0 && t <= t1) {
      const span = t1 - t0;
      return [i, i + 1, span > 1e-6 ? (t - t0) / span : 0];
    }
  }
  return [n - 1, n - 1, 0];
}

function sampleQuatTrack(
  track: THREE.QuaternionKeyframeTrack,
  t: number,
  out: THREE.Quaternion,
  tmp: THREE.Quaternion,
): THREE.Quaternion {
  const [i0, i1, alpha] = findSegment(track.times, t);
  const v = track.values;
  out.set(v[i0 * 4], v[i0 * 4 + 1], v[i0 * 4 + 2], v[i0 * 4 + 3]).normalize();
  if (i1 !== i0 && alpha > 0) {
    tmp.set(v[i1 * 4], v[i1 * 4 + 1], v[i1 * 4 + 2], v[i1 * 4 + 3]).normalize();
    out.slerp(tmp, alpha);
  }
  return out;
}

function sampleVec3Track(
  track: THREE.VectorKeyframeTrack,
  t: number,
): [number, number, number] {
  const [i0, i1, alpha] = findSegment(track.times, t);
  const v = track.values;
  const x0 = v[i0 * 3];
  const y0 = v[i0 * 3 + 1];
  const z0 = v[i0 * 3 + 2];
  if (i1 === i0 || alpha <= 0) return [x0, y0, z0];
  return [
    x0 + (v[i1 * 3] - x0) * alpha,
    y0 + (v[i1 * 3 + 1] - y0) * alpha,
    z0 + (v[i1 * 3 + 2] - z0) * alpha,
  ];
}

function buildNaturalIdleClip(walkClip: THREE.AnimationClip | null): THREE.AnimationClip | null {
  if (!walkClip) return null;
  const idleTracks: THREE.KeyframeTrack[] = [];
  const sampleTime = walkClip.duration * 0.5;
  const loopDur = 4.8;
  const times = [0, 1.35, 2.7, 3.8, loopDur];
  const qBase = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const q3 = new THREE.Quaternion();
  const qTmp = new THREE.Quaternion();
  const deltaQ = new THREE.Quaternion();
  const euler = new THREE.Euler();

  for (const track of walkClip.tracks) {
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      sampleQuatTrack(track, sampleTime, qBase, qTmp);
      q1.copy(qBase);
      q2.copy(qBase);
      q3.copy(qBase);

      // Organic multi-beat breathing, shoulder settle, subtle hip weight-shift & head micro-drift
      if (/Spine01|Spine02|Spine$/i.test(track.name)) {
        euler.set(0.036, 0.015, 0.018);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.008, -0.018, -0.02);
        q2.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.028, 0.008, 0.01);
        q3.multiply(deltaQ.setFromEuler(euler));
      } else if (/^Head\.quaternion|head\.quaternion/i.test(track.name)) {
        euler.set(-0.022, 0.055, 0.012);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.012, -0.048, -0.01);
        q2.multiply(deltaQ.setFromEuler(euler));
        euler.set(-0.01, 0.02, 0.004);
        q3.multiply(deltaQ.setFromEuler(euler));
      } else if (/LeftArm\.quaternion/i.test(track.name)) {
        euler.set(0.03, 0.0, -0.028);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(-0.018, 0.0, -0.012);
        q2.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.015, 0.0, -0.02);
        q3.multiply(deltaQ.setFromEuler(euler));
      } else if (/RightArm\.quaternion/i.test(track.name)) {
        euler.set(-0.02, 0.0, 0.028);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.032, 0.0, 0.014);
        q2.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.01, 0.0, 0.02);
        q3.multiply(deltaQ.setFromEuler(euler));
      } else if (/LeftForeArm\.quaternion/i.test(track.name)) {
        euler.set(0.06, 0.0, 0.0);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.03, 0.0, 0.0);
        q2.multiply(deltaQ.setFromEuler(euler));
      } else if (/RightForeArm\.quaternion/i.test(track.name)) {
        euler.set(0.04, 0.0, 0.0);
        q1.multiply(deltaQ.setFromEuler(euler));
        euler.set(0.07, 0.0, 0.0);
        q2.multiply(deltaQ.setFromEuler(euler));
      }

      idleTracks.push(
        new THREE.QuaternionKeyframeTrack(
          track.name,
          times,
          [
            qBase.x, qBase.y, qBase.z, qBase.w,
            q1.x, q1.y, q1.z, q1.w,
            q2.x, q2.y, q2.z, q2.w,
            q3.x, q3.y, q3.z, q3.w,
            qBase.x, qBase.y, qBase.z, qBase.w,
          ],
        ),
      );
    } else if (track instanceof THREE.VectorKeyframeTrack) {
      const [x, y, z] = sampleVec3Track(track, sampleTime);
      const isHipsPos = /Hips\.position/i.test(track.name);
      // Gentle living weight shift side-to-side + soft breathing settle in native units
      const x1 = isHipsPos ? x + 0.55 : x;
      const x2 = isHipsPos ? x - 0.62 : x;
      const x3 = isHipsPos ? x + 0.18 : x;
      const y1 = isHipsPos ? y - 0.52 : y;
      const y2 = isHipsPos ? y - 0.25 : y;
      const y3 = isHipsPos ? y - 0.45 : y;
      idleTracks.push(
        new THREE.VectorKeyframeTrack(
          track.name,
          times,
          [
            x, y, z,
            x1, y1, z,
            x2, y2, z,
            x3, y3, z,
            x, y, z,
          ],
        ),
      );
    }
  }

  return idleTracks.length > 0 ? new THREE.AnimationClip('idle_natural', loopDur, idleTracks) : null;
}

/**
 * Synthesizes a clean athletic Jump AnimationClip directly from the rigged character's real
 * run & walk keyframes (preserving 100% authentic bone rest axes across all 24 joints).
 */
function buildNaturalJumpClip(
  runClip: THREE.AnimationClip | null,
  walkClip: THREE.AnimationClip | null,
): THREE.AnimationClip | null {
  const src = runClip ?? walkClip;
  if (!src) return null;
  const alt = walkClip ?? src;

  const loopDur = 0.88;
  const times = [0.0, 0.24, 0.54, loopDur];
  const srcTimes = [
    src.duration * 0.5,  // Takeoff drive: lead knee rising, rear leg pushing off
    src.duration * 0.25, // Mid-air tuck & balance
    src.duration * 0.0,  // Descent reach & landing prep
    src.duration * 0.5,  // Smooth loop return
  ];

  const jumpTracks: THREE.KeyframeTrack[] = [];
  const q0 = new THREE.Quaternion();
  const q1 = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const q3 = new THREE.Quaternion();
  const qTmp = new THREE.Quaternion();
  const deltaQ = new THREE.Quaternion();
  const euler = new THREE.Euler();

  for (const track of src.tracks) {
    if (track instanceof THREE.QuaternionKeyframeTrack) {
      sampleQuatTrack(track, srcTimes[0], q0, qTmp);
      sampleQuatTrack(track, srcTimes[1], q1, qTmp);
      sampleQuatTrack(track, srcTimes[2], q2, qTmp);
      sampleQuatTrack(track, srcTimes[3], q3, qTmp);

      // Athletic forward torso poise + mid-air knee tuck while preserving native bone orientation
      if (/Spine01|Spine02|Spine$/i.test(track.name)) {
        q1.multiply(deltaQ.setFromEuler(euler.set(0.11, 0, 0)));
        q2.multiply(deltaQ.setFromEuler(euler.set(0.06, 0, 0)));
      } else if (/LeftLeg\.quaternion|RightLeg\.quaternion/i.test(track.name)) {
        const altTrack = alt.tracks.find((t) => t.name === track.name);
        if (altTrack instanceof THREE.QuaternionKeyframeTrack) {
          sampleQuatTrack(altTrack, alt.duration * 0.25, qTmp, deltaQ);
          q1.slerp(qTmp, 0.32);
        }
      }

      jumpTracks.push(
        new THREE.QuaternionKeyframeTrack(
          track.name,
          times,
          [
            q0.x, q0.y, q0.z, q0.w,
            q1.x, q1.y, q1.z, q1.w,
            q2.x, q2.y, q2.z, q2.w,
            q3.x, q3.y, q3.z, q3.w,
          ],
        ),
      );
    } else if (track instanceof THREE.VectorKeyframeTrack) {
      const p0 = sampleVec3Track(track, srcTimes[0]);
      const p1 = sampleVec3Track(track, srcTimes[1]);
      const p2 = sampleVec3Track(track, srcTimes[2]);
      const p3 = sampleVec3Track(track, srcTimes[3]);
      const isHipsPos = /Hips\.position/i.test(track.name);
      const lift = isHipsPos ? 3.8 : 0;
      jumpTracks.push(
        new THREE.VectorKeyframeTrack(
          track.name,
          times,
          [
            p0[0], p0[1], p0[2],
            p1[0], p1[1] + lift, p1[2],
            p2[0], p2[1] + lift * 0.72, p2[2],
            p3[0], p3[1], p3[2],
          ],
        ),
      );
    }
  }

  return jumpTracks.length > 0 ? new THREE.AnimationClip('jump_athletic', loopDur, jumpTracks) : null;
}

/**
 * Attaches a GPU vertex-shader humanoid skeletal deformation to sculpted (unrigged) characters
 * (Draevorn, Mordrak, Crimson Hood). Animates left/right thighs, knees, feet, arms, hips, spine,
 * and head entirely on the GPU with zero vertex buffer cloning and full PBR lighting fidelity.
 */
function attachHumanoidVertexRig(
  modelClone: THREE.Object3D,
  bounds: { minY: number; maxY: number; halfW: number },
  disposables: { dispose: () => void }[],
): GpuHumanoidUniforms {
  const uniforms: GpuHumanoidUniforms = {
    uTime: { value: 0 },
    uPhase: { value: 0 },
    uIdleW: { value: 1 },
    uWalkW: { value: 0 },
    uRunW: { value: 0 },
    uJumpW: { value: 0 },
    uLandSquash: { value: 0 },
    uBank: { value: 0 },
    uEmoteWave: { value: 0 },
    uEmoteCheer: { value: 0 },
    uEmoteSit: { value: 0 },
    uEmotePoint: { value: 0 },
    uMinY: { value: bounds.minY },
    uMaxY: { value: bounds.maxY },
    uHalfW: { value: Math.max(0.25, bounds.halfW) },
  };

  const vertexHelperGLSL = `
    uniform float uTime;
    uniform float uPhase;
    uniform float uIdleW;
    uniform float uWalkW;
    uniform float uRunW;
    uniform float uJumpW;
    uniform float uLandSquash;
    uniform float uBank;
    uniform float uEmoteWave;
    uniform float uEmoteCheer;
    uniform float uEmoteSit;
    uniform float uEmotePoint;
    uniform float uMinY;
    uniform float uMaxY;
    uniform float uHalfW;

    mat2 rot2d(float a) {
      float c = cos(a);
      float s = sin(a);
      return mat2(c, -s, s, c);
    }

    // Applies anatomically grounded humanoid deformation (ankle roll, knee bend, hip sway,
    // elbow bend, shoulder counter-twist, dual-harmonic breathing & head stabilization)
    void applyHumanoidRig(inout vec3 pos, inout vec3 norm, float isPos) {
      float height = max(0.05, uMaxY - uMinY);
      float h = clamp((pos.y - uMinY) / height, 0.0, 1.0);
      float nx = pos.x / uHalfW; // +X = character Left, -X = character Right (facing +Z)

      // Asymmetric stride shaping (natural heel-strike cushion & quick toe push-off)
      float sRaw = sin(uPhase);
      float s2 = sin(uPhase * 2.0);
      float sP = sRaw + 0.14 * s2;
      float cP = cos(uPhase);
      float locoW = clamp(uWalkW + uRunW, 0.0, 1.0);

      // Dual-harmonic human breathing (calm rise, softer exhale pause)
      float breath = sin(uTime * 1.65) * 0.72 + sin(uTime * 3.3 - 0.8) * 0.18;
      float idleShift = sin(uTime * 0.52);

      // Joint pivot coordinates in model-local space
      float ankleY = uMinY + height * 0.072;
      float kneeY = uMinY + height * 0.255;
      float hipY = uMinY + height * 0.49;
      float elbowY = uMinY + height * 0.605;
      float shY = uMinY + height * 0.77;
      float headY = uMinY + height * 0.835;
      float shPivotX = uHalfW * 0.34;
      float hipPivotX = uHalfW * 0.16;

      // Smooth anatomical masks (zero mesh cracking or tearing)
      float leftMask = smoothstep(-0.08, 0.16, nx);
      float rightMask = smoothstep(0.08, -0.16, nx);

      float footZone = 1.0 - smoothstep(0.06, 0.13, h);
      float lFootW = footZone * leftMask;
      float rFootW = footZone * rightMask;

      float kneeZone = 1.0 - smoothstep(0.20, 0.31, h);
      float lKneeW = kneeZone * leftMask;
      float rKneeW = kneeZone * rightMask;

      float legZone = 1.0 - smoothstep(0.41, 0.54, h);
      float lLegW = legZone * leftMask;
      float rLegW = legZone * rightMask;

      float armOut = smoothstep(0.24, 0.44, abs(nx));
      float armBand = smoothstep(0.35, 0.47, h) * (1.0 - smoothstep(0.79, 0.88, h));
      float elbowZone = smoothstep(0.35, 0.43, h) * (1.0 - smoothstep(0.55, 0.65, h)) * armOut;
      float lElbowW = elbowZone * step(0.0, nx);
      float rElbowW = elbowZone * step(nx, 0.0);
      float lArmW = armBand * armOut * step(0.0, nx);
      float rArmW = armBand * armOut * step(nx, 0.0);

      float torsoW = smoothstep(0.45, 0.62, h) * (1.0 - smoothstep(0.84, 0.96, h));
      float headW = smoothstep(0.80, 0.89, h);

      // --- 1. ANKLE / FOOT HEEL-TO-TOE ROLL ---
      float lAnkleAngle =
        ((cP * 0.22 - max(0.0, -sRaw) * 0.18) * uWalkW) +
        ((cP * 0.30 - max(0.0, -sRaw) * 0.28) * uRunW) +
        (0.32 * uJumpW);
      float rAnkleAngle =
        ((-cP * 0.22 - max(0.0, sRaw) * 0.18) * uWalkW) +
        ((-cP * 0.30 - max(0.0, sRaw) * 0.28) * uRunW) +
        (0.26 * uJumpW);

      if (lFootW > 0.001 && abs(lAnkleAngle) > 0.001) {
        vec3 p = pos - vec3(hipPivotX, ankleY, 0.0);
        float a = lAnkleAngle * lFootW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(hipPivotX, ankleY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }
      if (rFootW > 0.001 && abs(rAnkleAngle) > 0.001) {
        vec3 p = pos - vec3(-hipPivotX, ankleY, 0.0);
        float a = rAnkleAngle * rFootW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(-hipPivotX, ankleY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }

      // --- 2. KNEE BEND (around +X: positive angle bends lower leg back toward -Z) ---
      float lKneeAngle =
        (max(0.0, -sRaw + 0.16) * 0.56 * uWalkW) +
        (max(0.0, -sRaw + 0.28) * 0.94 * uRunW) +
        (0.92 * uJumpW) +
        (0.84 * uEmoteSit) +
        (uLandSquash * 1.65) +
        (max(0.0, -idleShift) * 0.045 * uIdleW);
      float rKneeAngle =
        (max(0.0, sRaw + 0.16) * 0.56 * uWalkW) +
        (max(0.0, sRaw + 0.28) * 0.94 * uRunW) +
        (0.76 * uJumpW) +
        (0.84 * uEmoteSit) +
        (uLandSquash * 1.65) +
        (max(0.0, idleShift) * 0.045 * uIdleW);

      if (lKneeW > 0.001 && abs(lKneeAngle) > 0.001) {
        vec3 p = pos - vec3(hipPivotX, kneeY, 0.0);
        float a = lKneeAngle * lKneeW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(hipPivotX, kneeY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }
      if (rKneeW > 0.001 && abs(rKneeAngle) > 0.001) {
        vec3 p = pos - vec3(-hipPivotX, kneeY, 0.0);
        float a = rKneeAngle * rKneeW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(-hipPivotX, kneeY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }

      // --- 3. THIGH / LEG SWING (around +X: negative angle swings thigh forward toward +Z) ---
      float lHipAngle =
        (-sP * 0.42 * uWalkW) +
        (-sP * 0.72 * uRunW) +
        (-0.76 * uJumpW) +
        (-0.78 * uEmoteSit) +
        (-uLandSquash * 1.05);
      float rHipAngle =
        (sP * 0.42 * uWalkW) +
        (sP * 0.72 * uRunW) +
        (0.30 * uJumpW) +
        (-0.78 * uEmoteSit) +
        (-uLandSquash * 1.05);

      if (lLegW > 0.001 && abs(lHipAngle) > 0.001) {
        vec3 p = pos - vec3(hipPivotX, hipY, 0.0);
        float a = lHipAngle * lLegW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(hipPivotX, hipY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }
      if (rLegW > 0.001 && abs(rHipAngle) > 0.001) {
        vec3 p = pos - vec3(-hipPivotX, hipY, 0.0);
        float a = rHipAngle * rLegW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(-hipPivotX, hipY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }

      // --- 4. NATURAL ELBOW BEND (eliminates stiff straight board arms!) ---
      float lElbowAngle =
        (-0.14 * uIdleW) +
        ((-0.26 - max(0.0, sRaw) * 0.22) * uWalkW) +
        ((-0.88 - max(0.0, sRaw) * 0.34) * uRunW) +
        (-0.62 * uJumpW) +
        (-0.42 * uEmoteCheer);
      float rElbowAngle =
        (-0.14 * uIdleW) +
        ((-0.26 - max(0.0, -sRaw) * 0.22) * uWalkW) +
        ((-0.88 - max(0.0, -sRaw) * 0.34) * uRunW) +
        (-0.55 * uJumpW) +
        (-0.42 * uEmoteCheer) +
        (-0.22 * uEmoteWave);

      if (lElbowW > 0.001 && abs(lElbowAngle) > 0.001) {
        vec3 p = pos - vec3(shPivotX, elbowY, 0.0);
        float a = lElbowAngle * lElbowW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(shPivotX, elbowY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }
      if (rElbowW > 0.001 && abs(rElbowAngle) > 0.001) {
        vec3 p = pos - vec3(-shPivotX, elbowY, 0.0);
        float a = rElbowAngle * rElbowW;
        if (isPos > 0.5) {
          p.yz = rot2d(a) * p.yz;
          pos = p + vec3(-shPivotX, elbowY, 0.0);
        } else {
          norm.yz = rot2d(a) * norm.yz;
        }
      }

      // --- 5. ARM COUNTER-SWING, JUMP BALANCE LIFT & EMOTES ---
      float lArmSwingX =
        (sP * 0.36 * uWalkW) +
        (sP * 0.72 * uRunW) +
        (-0.68 * uJumpW) +
        (breath * 0.042 * uIdleW) +
        (-1.15 * uEmoteCheer);
      float rArmSwingX =
        (-sP * 0.36 * uWalkW) +
        (-sP * 0.72 * uRunW) +
        (-0.56 * uJumpW) +
        (sin(uTime * 1.65 + 0.6) * 0.038 * uIdleW) +
        (-1.15 * uEmoteCheer) +
        (-1.25 * uEmotePoint) +
        (-1.05 * uEmoteWave);

      float lArmRaiseZ =
        (0.058 * uIdleW) +
        (0.11 * uRunW) +
        (0.58 * uJumpW) +
        (1.05 * uEmoteCheer);
      float rArmRaiseZ =
        (-0.058 * uIdleW) +
        (-0.11 * uRunW) +
        (-0.58 * uJumpW) +
        (-1.05 * uEmoteCheer) +
        ((-1.05 + sin(uTime * 8.4) * 0.38) * uEmoteWave);

      if (lArmW > 0.001) {
        vec3 p = pos - vec3(shPivotX, shY, 0.0);
        float ax = lArmSwingX * lArmW;
        float az = lArmRaiseZ * lArmW;
        if (isPos > 0.5) {
          p.xy = rot2d(az) * p.xy;
          p.yz = rot2d(ax) * p.yz;
          pos = p + vec3(shPivotX, shY, 0.0);
        } else {
          norm.xy = rot2d(az) * norm.xy;
          norm.yz = rot2d(ax) * norm.yz;
        }
      }
      if (rArmW > 0.001) {
        vec3 p = pos - vec3(-shPivotX, shY, 0.0);
        float ax = rArmSwingX * rArmW;
        float az = rArmRaiseZ * rArmW;
        if (isPos > 0.5) {
          p.xy = rot2d(az) * p.xy;
          p.yz = rot2d(ax) * p.yz;
          pos = p + vec3(-shPivotX, shY, 0.0);
        } else {
          norm.xy = rot2d(az) * norm.xy;
          norm.yz = rot2d(ax) * norm.yz;
        }
      }

      // --- 6. TORSO COUNTER-TWIST, PELVIC SWAY, SHOULDER DROP & CHEST BREATHING ---
      float twistY = -sRaw * (0.078 * uWalkW + 0.14 * uRunW) + sin(uTime * 0.58) * 0.028 * uIdleW;
      float leanX = (0.048 * uWalkW + 0.135 * uRunW + 0.11 * uJumpW + 0.08 * uEmoteSit);
      float swayZ = sRaw * (0.032 * uWalkW + 0.052 * uRunW) + uBank * 0.35 + idleShift * 0.022 * uIdleW;
      if (torsoW > 0.001) {
        vec3 p = pos - vec3(0.0, hipY, 0.0);
        float ty = twistY * torsoW;
        float lx = leanX * torsoW;
        float sz = swayZ * torsoW;
        if (isPos > 0.5) {
          float chestBand = smoothstep(0.56, 0.72, h) * (1.0 - smoothstep(0.79, 0.88, h));
          p.xz *= 1.0 + breath * 0.025 * chestBand * (uIdleW * 1.15 + 0.45 * locoW);
          p.xz = rot2d(ty) * p.xz;
          p.yz = rot2d(lx) * p.yz;
          p.xy = rot2d(sz) * p.xy;
          p.y += (abs(cP) * (0.016 * uWalkW + 0.034 * uRunW) * height) * locoW;
          p.y += breath * 0.009 * height * uIdleW;
          pos = p + vec3(0.0, hipY, 0.0);
        } else {
          norm.xz = rot2d(ty) * norm.xz;
          norm.yz = rot2d(lx) * norm.yz;
          norm.xy = rot2d(sz) * norm.xy;
        }
      }

      // --- 7. NATURAL HEAD STABILIZATION & IDLE LOOK-AROUND ---
      float headTurnY = sin(uTime * 0.48) * 0.095 * uIdleW - twistY * 0.55;
      float headNodX = sin(uTime * 0.76) * 0.034 * uIdleW - leanX * 0.42;
      if (headW > 0.001) {
        vec3 p = pos - vec3(0.0, headY, 0.0);
        if (isPos > 0.5) {
          p.xz = rot2d(headTurnY * headW) * p.xz;
          p.yz = rot2d(headNodX * headW) * p.yz;
          pos = p + vec3(0.0, headY, 0.0);
        } else {
          norm.xz = rot2d(headTurnY * headW) * norm.xz;
          norm.yz = rot2d(headNodX * headW) * norm.yz;
        }
      }

      // Lateral weight shift over planted foot & grounded vertical compensation
      if (isPos > 0.5) {
        float hipShiftX =
          (sRaw * (0.018 * uWalkW + 0.026 * uRunW) + idleShift * 0.018 * uIdleW) *
          uHalfW * smoothstep(0.04, 0.48, h);
        pos.x += hipShiftX;
        float footSink = -(uEmoteSit * 0.28 + uLandSquash * 0.14) * height;
        pos.y += footSink;
      }
    }
  `;

  modelClone.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.frustumCulled = false; // Vertices displace beyond static bind-pose bounds

    const cloneMat = (m: THREE.Material) => {
      const cloned = m.clone();
      cloned.onBeforeCompile = (shader) => {
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${vertexHelperGLSL}`)
          .replace(
            '#include <beginnormal_vertex>',
            `#include <beginnormal_vertex>
            vec3 _rigDummyPos = position;
            applyHumanoidRig(_rigDummyPos, objectNormal, 0.0);`,
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            vec3 _rigDummyNorm = objectNormal;
            applyHumanoidRig(transformed, _rigDummyNorm, 1.0);`,
          );
      };
      cloned.customProgramCacheKey = () =>
        `humanoid-gpu-rig-v2-${bounds.minY.toFixed(2)}-${bounds.maxY.toFixed(2)}`;
      disposables.push(cloned);
      return cloned;
    };

    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map(cloneMat);
    } else if (mesh.material) {
      mesh.material = cloneMat(mesh.material);
    }
  });

  return uniforms;
}

export async function loadCharacterTemplate(
  id: CharacterId,
  renderer?: THREE.WebGLRenderer,
): Promise<CharacterModelTemplate> {
  const cached = templateCache.get(id);
  if (cached) return cached;

  const existing = inflightLoads.get(id);
  if (existing) return existing;

  const def = getCharacterDefinition(id);
  const maxAniso = renderer ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 4;

  const promise = (async () => {
    const gltf = await gltfLoader.loadAsync(def.modelUrl);
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    tuneCharacterMaterials(root, maxAniso);

    // Measure exact rest-pose bounding box to normalize height and ground feet cleanly at y = 0
    const box = new THREE.Box3().setFromObject(root);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    const safeHeight = Math.max(0.05, size.y);
    const normalizedScale = def.targetHeight / safeHeight;
    const centerOffset = new THREE.Vector3(
      -center.x * normalizedScale,
      -box.min.y * normalizedScale,
      -center.z * normalizedScale,
    );

    const localBounds = {
      minY: box.min.y,
      maxY: box.max.y,
      halfW: Math.max(Math.abs(box.min.x), Math.abs(box.max.x)),
      halfD: Math.max(Math.abs(box.min.z), Math.abs(box.max.z)),
    };

    const animations = gltf.animations || [];
    const walkClip = findClip(animations, /walk/i);
    const runClip = findClip(animations, /run|sprint|jog/i);
    const idleClip = findClip(animations, /idle|stand|breath/i) ?? buildNaturalIdleClip(walkClip);
    const jumpClip = findClip(animations, /jump|leap/i) ?? buildNaturalJumpClip(runClip, walkClip);

    const tpl: CharacterModelTemplate = {
      def,
      scene: root,
      animations,
      idleClip,
      walkClip,
      runClip,
      jumpClip,
      localBounds,
      normalizedScale,
      centerOffset,
    };

    templateCache.set(id, tpl);
    inflightLoads.delete(id);
    return tpl;
  })();

  inflightLoads.set(id, promise);
  return promise;
}

export async function preloadAllCharacters(
  renderer?: THREE.WebGLRenderer,
  onProgress?: (loaded: number, total: number, name: string) => void,
): Promise<Map<CharacterId, CharacterModelTemplate>> {
  let done = 0;
  const total = CHARACTER_ROSTER.length;
  await Promise.all(
    CHARACTER_ROSTER.map(async (def) => {
      try {
        await loadCharacterTemplate(def.id, renderer);
      } catch (err) {
        console.error(`Failed to load character '${def.id}' (${def.modelUrl}):`, err);
      } finally {
        done++;
        onProgress?.(done, total, def.name);
      }
    }),
  );
  return templateCache;
}

export function getCachedCharacterTemplate(id: CharacterId): CharacterModelTemplate | undefined {
  return templateCache.get(id);
}

export function createPlayableCharacterRig(
  template: CharacterModelTemplate,
  opts: {
    name: string;
    accentColor: string;
    showNameTag: boolean;
    highQuality: boolean;
    enableShadowProxy?: boolean;
    enableChat?: boolean;
  },
): PlayableCharacterRig {
  const { def } = template;
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const disposables: { dispose: () => void }[] = [];

  // Clone safely (SkeletonUtils preserves SkinnedMesh bone bindings for rigged models)
  const modelClone = def.rigged
    ? (SkeletonUtils.clone(template.scene) as THREE.Group)
    : template.scene.clone(true);

  modelClone.scale.setScalar(template.normalizedScale);
  modelClone.position.copy(template.centerOffset);
  modelClone.rotation.y = def.yawOffset;
  bodyPivot.add(modelClone);

  // Per-rig AnimationMixer for rigged models OR GPU vertex-shader skeletal rig for sculpted models
  let mixer: THREE.AnimationMixer | null = null;
  let idleAction: THREE.AnimationAction | null = null;
  let walkAction: THREE.AnimationAction | null = null;
  let runAction: THREE.AnimationAction | null = null;
  let jumpAction: THREE.AnimationAction | null = null;
  let gpuRig: GpuHumanoidUniforms | null = null;

  // Named bones for subtle emote overrides on rigged humanoids
  let rightArmBone: THREE.Object3D | null = null;
  let leftArmBone: THREE.Object3D | null = null;
  let headBone: THREE.Object3D | null = null;
  let hipsBone: THREE.Object3D | null = null;
  let spineBone: THREE.Object3D | null = null;
  const baseHipsY = { value: 0, captured: false };
  const tmpEuler = new THREE.Euler();
  const tmpQuat = new THREE.Quaternion();
  const identityQuat = new THREE.Quaternion();

  if (def.rigged && (template.idleClip || template.walkClip || template.runClip)) {
    mixer = new THREE.AnimationMixer(modelClone);
    if (template.idleClip) {
      idleAction = mixer.clipAction(template.idleClip);
      idleAction.play();
      idleAction.setEffectiveWeight(1);
    }
    if (template.walkClip) {
      walkAction = mixer.clipAction(template.walkClip);
      walkAction.play();
      walkAction.setEffectiveWeight(0);
    }
    if (template.runClip) {
      runAction = mixer.clipAction(template.runClip);
      runAction.play();
      runAction.setEffectiveWeight(0);
    }
    if (template.jumpClip) {
      jumpAction = mixer.clipAction(template.jumpClip);
      jumpAction.play();
      jumpAction.setEffectiveWeight(0);
    }
    // Evaluate initial natural relaxed standing frame immediately (zero A-pose flash!)
    mixer.update(0.01);

    modelClone.traverse((o) => {
      if (o.name === 'RightArm') rightArmBone = o;
      else if (o.name === 'LeftArm') leftArmBone = o;
      else if (o.name === 'Head') headBone = o;
      else if (o.name === 'Hips') hipsBone = o;
      else if (o.name === 'Spine01' || o.name === 'Spine') spineBone = o;
    });

    if (hipsBone) {
      baseHipsY.value = (hipsBone as THREE.Object3D).position.y;
      baseHipsY.captured = true;
    }
  } else {
    gpuRig = attachHumanoidVertexRig(modelClone, template.localBounds, disposables);
  }

  // Lightweight shadow proxy (casts real ground shadows without running 60k tris through shadow map)
  if (opts.highQuality && (opts.enableShadowProxy ?? true)) {
    const proxy = getSharedShadowProxy();
    const proxyMesh = new THREE.Mesh(proxy.geo, proxy.mat);
    proxyMesh.castShadow = true;
    proxyMesh.scale.setScalar(def.targetHeight / 1.96);
    root.add(proxyMesh);
  }

  // Soft contact grounding shadow disc directly beneath character's feet
  const contactGeo = new THREE.PlaneGeometry(1.55, 1.55);
  contactGeo.rotateX(-Math.PI / 2);
  const contactMat = new THREE.MeshBasicMaterial({
    map: getSharedContactShadowTex(),
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const contactPlane = new THREE.Mesh(contactGeo, contactMat);
  contactPlane.position.y = 0.03;
  root.add(contactPlane);
  disposables.push(contactGeo, contactMat);

  // Floating Name Tag (for remote explorers)
  let labelSprite: THREE.Sprite | null = null;
  if (opts.showNameTag) {
    labelSprite = createNameLabelSprite(opts.name, opts.accentColor || def.accentColor, def.targetHeight);
    root.add(labelSprite);
    const lMat = labelSprite.material as THREE.SpriteMaterial;
    disposables.push(lMat);
    if (lMat.map) disposables.push(lMat.map);
  }

  // Floating Chat Speech Bubble
  const enableChat = opts.enableChat ?? true;
  const chatCanvas = document.createElement('canvas');
  chatCanvas.width = 512;
  chatCanvas.height = 96;
  const chatTex = new THREE.CanvasTexture(chatCanvas);
  chatTex.colorSpace = THREE.SRGBColorSpace;
  const chatMat = new THREE.SpriteMaterial({
    map: chatTex,
    transparent: true,
    depthTest: false,
  });
  const chatSprite = new THREE.Sprite(chatMat);
  chatSprite.scale.set(4.5, 0.85, 1);
  chatSprite.position.set(0, def.targetHeight + (opts.showNameTag ? 1.38 : 0.9), 0);
  chatSprite.renderOrder = 12;
  chatSprite.visible = false;
  if (enableChat) {
    root.add(chatSprite);
  }
  disposables.push(chatTex, chatMat);

  let lastBubbleText: string | null = null;
  let phase = Math.random() * Math.PI * 2;
  let idlePhase = Math.random() * Math.PI * 2;
  let emotePhase = 0;
  let idleWeight = 1;
  let walkWeight = 0;
  let runWeight = 0;
  let jumpWeight = 0;
  let wasJumping = false;
  let landSquash = 0;
  let emoteWaveW = 0;
  let emoteCheerW = 0;
  let emoteSitW = 0;
  let emotePointW = 0;

  return {
    characterId: def.id,
    root,
    bodyPivot,
    labelSprite,
    chatSprite,
    setColor: () => {
      // Preserve authentic imported PBR character textures & materials
    },
    setChatBubble: (text: string | null) => {
      if (!enableChat || text === lastBubbleText) return;
      lastBubbleText = text;
      if (!text) {
        chatSprite.visible = false;
        return;
      }
      drawSpeechBubble(chatCanvas, text);
      chatTex.needsUpdate = true;
      chatSprite.visible = true;
    },
    updateAnimation: (speed, isJumping, isSprinting, emote, dt, bankAngle) => {
      const clampedDt = Math.min(dt, 0.05);
      idlePhase += clampedDt * 1.85;
      emotePhase += clampedDt * 4.2;

      // Landing knee-absorption squash feedback for grounded human weight
      if (wasJumping && !isJumping) {
        landSquash = 0.14;
      }
      wasJumping = isJumping;
      landSquash = THREE.MathUtils.damp(landSquash, 0, 10.5, clampedDt);

      // Tuned for realistic GTA-style speeds: walk ~3.0-7.2 m/s, sprint ~9.5-12.8 m/s
      const speedNorm = Math.min(1.35, speed / 7.2);

      // Shared 4-state blend targets (Idle ↔ Walk ↔ Run ↔ Jump)
      let targetIdle = 0;
      let targetWalk = 0;
      let targetRun = 0;
      let targetJump = 0;

      if (isJumping) {
        targetJump = 1.0;
      } else if (speed < 0.25) {
        targetIdle = 1.0;
      } else if (speed < 5.6 && !isSprinting) {
        const w = Math.max(0, Math.min(1, (speed - 0.2) / 1.7));
        targetIdle = 1 - w;
        targetWalk = w;
      } else {
        const r = isSprinting
          ? Math.max(0.55, Math.min(1, (speed - 4.4) / 4.0))
          : Math.max(0, Math.min(1, (speed - 5.2) / 3.6));
        targetWalk = 1 - r;
        targetRun = r;
      }

      const blendRate = isJumping ? 12.5 : speed < 0.3 ? 9.5 : 11.0;
      idleWeight = THREE.MathUtils.damp(idleWeight, targetIdle, blendRate, clampedDt);
      walkWeight = THREE.MathUtils.damp(walkWeight, targetWalk, blendRate, clampedDt);
      runWeight = THREE.MathUtils.damp(runWeight, targetRun, blendRate, clampedDt);
      jumpWeight = THREE.MathUtils.damp(jumpWeight, targetJump, isJumping ? 14 : 11, clampedDt);

      const wSum = idleWeight + walkWeight + runWeight + jumpWeight;
      const norm = wSum > 0.001 ? 1 / wSum : 1;
      const nIdle = idleWeight * norm;
      const nWalk = walkWeight * norm;
      const nRun = runWeight * norm;
      const nJump = jumpWeight * norm;

      if (mixer && (idleAction || walkAction || runAction || jumpAction)) {
        // -------------------------------------------------------------------
        // 4-WAY RIGGED HUMAN LOCOMOTION BLEND (Idle ↔ Walk ↔ Run ↔ Jump)
        // -------------------------------------------------------------------
        if (idleAction) {
          idleAction.setEffectiveWeight(nIdle);
          idleAction.timeScale = 1.0;
        }
        if (walkAction) {
          walkAction.setEffectiveWeight(nWalk);
          // Match foot stride frequency tightly to ground speed (zero sliding even during slow walks!)
          walkAction.timeScale = Math.max(0.4, Math.min(1.55, speed / 3.65));
        }
        if (runAction) {
          runAction.setEffectiveWeight(nRun);
          runAction.timeScale = Math.max(0.58, Math.min(1.48, speed / 8.8));
        }
        if (jumpAction) {
          jumpAction.setEffectiveWeight(nJump);
          jumpAction.timeScale = 1.05;
        }

        // Always advance mixer so Idle breathing, Walk, Run, and Jump stay silky-smooth
        mixer.update(clampedDt);

        // Emote bone overrides when standing (gentle additive/slerp blends)
        if (speed <= 0.35 && !isJumping) {
          if (emote === 'wave' && rightArmBone) {
            tmpEuler.set(-2.05, 0, 0.35 + Math.sin(emotePhase * 2.0) * 0.42);
            tmpQuat.setFromEuler(tmpEuler);
            (rightArmBone as THREE.Object3D).quaternion.slerp(tmpQuat, Math.min(1, clampedDt * 10));
          } else if (emote === 'cheer') {
            if (rightArmBone) {
              tmpEuler.set(-2.35, 0, 0.35);
              tmpQuat.setFromEuler(tmpEuler);
              (rightArmBone as THREE.Object3D).quaternion.slerp(tmpQuat, Math.min(1, clampedDt * 10));
            }
            if (leftArmBone) {
              tmpEuler.set(-2.35, 0, -0.35);
              tmpQuat.setFromEuler(tmpEuler);
              (leftArmBone as THREE.Object3D).quaternion.slerp(tmpQuat, Math.min(1, clampedDt * 10));
            }
          } else if (emote === 'point' && rightArmBone) {
            tmpEuler.set(-1.32, 0, 0);
            tmpQuat.setFromEuler(tmpEuler);
            (rightArmBone as THREE.Object3D).quaternion.slerp(tmpQuat, Math.min(1, clampedDt * 10));
          }
          if (headBone && emote === 'none') {
            tmpEuler.set(
              Math.sin(idlePhase * 0.38) * 0.036,
              Math.sin(idlePhase * 0.27) * 0.095,
              Math.sin(idlePhase * 0.19) * 0.015,
            );
            tmpQuat.setFromEuler(tmpEuler);
            (headBone as THREE.Object3D).quaternion.multiply(
              tmpQuat.slerp(identityQuat, 0.25),
            );
          }
        }

        // Smooth sit crouch & clean return to standing hip height
        if (hipsBone && baseHipsY.captured) {
          const targetHipY =
            emote === 'sit' && speed <= 0.35 && !isJumping
              ? baseHipsY.value * 0.62
              : (hipsBone as THREE.Object3D).position.y;
          if (emote === 'sit' && speed <= 0.35 && !isJumping) {
            (hipsBone as THREE.Object3D).position.y = THREE.MathUtils.damp(
              (hipsBone as THREE.Object3D).position.y,
              targetHipY,
              10,
              clampedDt,
            );
          } else if ((hipsBone as THREE.Object3D).position.y < baseHipsY.value * 0.94 && !isJumping) {
            (hipsBone as THREE.Object3D).position.y = THREE.MathUtils.damp(
              (hipsBone as THREE.Object3D).position.y,
              baseHipsY.value,
              11,
              clampedDt,
            );
          }
        }
        // Additive spine lean + bank + head stabilization while moving
        if (spineBone && speed > 0.6 && !isJumping) {
          const leanFwd = (isSprinting ? 0.095 : 0.038) * Math.min(1.15, speedNorm);
          tmpEuler.set(leanFwd, -bankAngle * 0.22, bankAngle * 0.45);
          tmpQuat.setFromEuler(tmpEuler);
          (spineBone as THREE.Object3D).quaternion.multiply(tmpQuat);
          if (headBone) {
            tmpEuler.set(-leanFwd * 0.55, bankAngle * 0.18, -bankAngle * 0.28);
            tmpQuat.setFromEuler(tmpEuler);
            (headBone as THREE.Object3D).quaternion.multiply(tmpQuat);
          }
        }

        // Grounded body pivot motion (feet stay planted on terrain)
        let targetY = 0;
        let targetPitch = isSprinting && speed > 5 ? 0.075 : speed > 1.5 ? 0.026 : 0;
        let targetRoll = bankAngle * 0.72;
        let targetScaleY = 1 - landSquash;
        let targetScaleXZ = 1 + landSquash * 0.38;

        if (isJumping) {
          targetY = 0.06;
          targetPitch = 0.09;
          targetScaleY = 1.03;
          targetScaleXZ = 0.98;
        } else if (speed <= 0.35) {
          if (emote === 'cheer') {
            targetY = Math.abs(Math.sin(emotePhase * 1.6)) * 0.24;
          } else if (emote === 'sit') {
            targetY = -0.22;
          }
        }

        bodyPivot.position.y = THREE.MathUtils.damp(bodyPivot.position.y, targetY, 12, clampedDt);
        bodyPivot.rotation.x = THREE.MathUtils.damp(bodyPivot.rotation.x, targetPitch, 9, clampedDt);
        bodyPivot.rotation.z = THREE.MathUtils.damp(bodyPivot.rotation.z, targetRoll, 9, clampedDt);
        bodyPivot.scale.set(
          THREE.MathUtils.damp(bodyPivot.scale.x, targetScaleXZ, 14, clampedDt),
          THREE.MathUtils.damp(bodyPivot.scale.y, targetScaleY, 14, clampedDt),
          THREE.MathUtils.damp(bodyPivot.scale.z, targetScaleXZ, 14, clampedDt),
        );
      } else {
        // -------------------------------------------------------------------
        // GPU HUMANOID SKELETAL RIG (draevorn, mordrak, red-riding-hood)
        // Full GPU-deformed ankles, knees, hips, elbows, arms, spine & head!
        // -------------------------------------------------------------------
        const strideFreq = (nRun > 0.3 ? 11.2 : 7.6) * Math.max(0.28, Math.min(1.28, speedNorm));
        if (!isJumping && speed > 0.2) {
          phase += clampedDt * strideFreq;
        } else {
          // Ease phase smoothly toward nearest neutral passing stance (0 or PI) when stopping
          const nearestZero = Math.round(phase / Math.PI) * Math.PI;
          phase = THREE.MathUtils.damp(phase, nearestZero, 6.5, clampedDt);
        }

        emoteWaveW = THREE.MathUtils.damp(emoteWaveW, emote === 'wave' && speed <= 0.35 ? 1 : 0, 10, clampedDt);
        emoteCheerW = THREE.MathUtils.damp(emoteCheerW, emote === 'cheer' && speed <= 0.35 ? 1 : 0, 10, clampedDt);
        emoteSitW = THREE.MathUtils.damp(emoteSitW, emote === 'sit' && speed <= 0.35 ? 1 : 0, 10, clampedDt);
        emotePointW = THREE.MathUtils.damp(emotePointW, emote === 'point' && speed <= 0.35 ? 1 : 0, 10, clampedDt);

        if (gpuRig) {
          gpuRig.uTime.value = idlePhase;
          gpuRig.uPhase.value = phase;
          gpuRig.uIdleW.value = nIdle;
          gpuRig.uWalkW.value = nWalk;
          gpuRig.uRunW.value = nRun;
          gpuRig.uJumpW.value = nJump;
          gpuRig.uLandSquash.value = landSquash;
          gpuRig.uBank.value = bankAngle;
          gpuRig.uEmoteWave.value = emoteWaveW;
          gpuRig.uEmoteCheer.value = emoteCheerW;
          gpuRig.uEmoteSit.value = emoteSitW;
          gpuRig.uEmotePoint.value = emotePointW;
        }

        // Subtle root body momentum complementing the GPU limb articulation
        let targetY = 0;
        let targetPitch = 0;
        let targetRoll = bankAngle * 0.55;
        if (isJumping) {
          targetY = 0.08;
          targetPitch = 0.06;
        } else if (speed > 0.3) {
          const doubleBob = Math.pow(Math.abs(Math.sin(phase)), 1.35);
          targetY = doubleBob * (nRun * 0.075 + nWalk * 0.038);
          targetPitch = (nRun * 0.06 + nWalk * 0.02);
        } else if (emote === 'cheer') {
          targetY = Math.abs(Math.sin(emotePhase * 1.7)) * 0.28;
        }

        bodyPivot.position.y = THREE.MathUtils.damp(bodyPivot.position.y, targetY, 14, clampedDt);
        bodyPivot.rotation.x = THREE.MathUtils.damp(bodyPivot.rotation.x, targetPitch, 10, clampedDt);
        bodyPivot.rotation.z = THREE.MathUtils.damp(bodyPivot.rotation.z, targetRoll, 10, clampedDt);
        bodyPivot.rotation.y = THREE.MathUtils.damp(bodyPivot.rotation.y, 0, 10, clampedDt);
        bodyPivot.scale.setScalar(1);
      }
    },
    dispose: () => {
      if (mixer) {
        mixer.stopAllAction();
        mixer.uncacheRoot(modelClone);
      }
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
