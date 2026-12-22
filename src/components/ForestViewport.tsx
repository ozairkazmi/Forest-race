import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import {
  AtmospherePreset,
  CharacterId,
  ClientInputUpdate,
  DEFAULT_CHARACTER_ID,
  EmoteId,
  ExplorerState,
  GameSettings,
  WorldRoomSnapshot,
  getCharacterDefinition,
  isValidCharacterId,
} from '../shared/worldTypes';
import {
  ALL_FOOTPATH_SAMPLES,
  WORLD_LANDMARKS,
  WorldLandmark,
  getCampSpawnPosition,
  getExplorerRegionLabel,
} from '../shared/worldData';
import {
  PlayableCharacterRig,
  createPlayableCharacterRig,
  getCachedCharacterTemplate,
  loadCharacterTemplate,
  preloadAllCharacters,
} from '../game/characterAssets';
import { ExplorerRig, createExplorerCharacter } from '../game/explorerCharacter';
import {
  ForestryRoverAssets,
  ROVER_TRACK_HALF,
  ROVER_WHEELBASE_HALF,
  RoverRig,
  createRoverInstance,
  loadForestryRoverAssets,
} from '../game/forestryRover';
import { createForestEnvironmentProps } from '../game/forestProps';
import { soundEngine } from '../game/soundEngine';
import { Terrain3DDataset } from '../game/terrainData';
import { createTerrain3DWorld } from '../game/terrain3dMesh';
import { createTrailVisuals } from '../game/trailVisuals';
import { createImportedWorldAssets } from '../game/worldAssets';

export interface TouchInputState {
  moveX: number; // -1..1
  moveY: number; // -1..1 (-1 = forward up)
  sprint: boolean;
  jumpPressed: boolean;
  hornPressed?: boolean;
  exitPressed?: boolean;
  accelerate?: boolean;
  reverse?: boolean;
  steerLeft?: boolean;
  steerRight?: boolean;
  brake?: boolean;
}

export interface TeleportRequest {
  x: number;
  z: number;
  yaw?: number;
  nonce: number;
}

export interface VehicleActionRequest {
  type: 'toggleEnter' | 'summon' | 'toggleLights' | 'horn';
  nonce: number;
}

export interface VehicleHudState {
  inVehicle: boolean;
  nearRover: boolean;
  speedKmh: number;
  headlightsOn: boolean;
  roverX: number;
  roverZ: number;
  roverReady: boolean;
}

interface ForestViewportProps {
  world: WorldRoomSnapshot | null;
  playerId: string | null;
  characterId: CharacterId;
  explorersRef: React.MutableRefObject<Map<string, ExplorerState>>;
  latestBubbleByPlayerRef: React.MutableRefObject<Map<string, { text: string; expiresAt: number }>>;
  settings: GameSettings;
  paused: boolean;
  chatInputFocused: boolean;
  touchInputRef: React.MutableRefObject<TouchInputState>;
  teleportRequest: TeleportRequest | null;
  vehicleActionRequest: VehicleActionRequest | null;
  activeEmote: EmoteId;
  onClearEmote: () => void;
  onSendUpdate: (state: ClientInputUpdate) => void;
  onAreaChange: (area: string) => void;
  onLandmarkDiscovered: (landmark: WorldLandmark) => void;
  onStaminaChange: (stamina: number) => void;
  onExplorerCoordsChange: (coords: { x: number; y: number; z: number; yaw: number }) => void;
  onVehicleStateChange: (state: VehicleHudState) => void;
  onDatasetReady: (dataset: Terrain3DDataset | null) => void;
  onLoadProgress: (pct: number, label: string, ready: boolean) => void;
}

interface AtmosphereConfig {
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  skyBottom: THREE.Color;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
  beamColor: THREE.Color;
  beamStrength: number;
  exposure: number;
}

const ATMOSPHERE_PRESETS: Record<AtmospherePreset, AtmosphereConfig> = {
  morning: {
    skyTop: new THREE.Color(0.16, 0.36, 0.66),
    skyHorizon: new THREE.Color(0.68, 0.78, 0.76),
    skyBottom: new THREE.Color(0.14, 0.22, 0.16),
    sunDir: new THREE.Vector3(0.64, 0.54, 0.54).normalize(),
    sunColor: new THREE.Color(1.0, 0.92, 0.74),
    sunIntensity: 2.75,
    hemiSky: new THREE.Color(0xb2daf2),
    hemiGround: new THREE.Color(0x2d421c),
    hemiIntensity: 1.05,
    fogColor: new THREE.Color(0x93b1a8),
    fogDensity: 0.00068,
    beamColor: new THREE.Color(1.0, 0.92, 0.72),
    beamStrength: 1.05,
    exposure: 1.15,
  },
  noon: {
    skyTop: new THREE.Color(0.12, 0.42, 0.78),
    skyHorizon: new THREE.Color(0.7, 0.84, 0.9),
    skyBottom: new THREE.Color(0.16, 0.26, 0.18),
    sunDir: new THREE.Vector3(0.36, 0.86, 0.35).normalize(),
    sunColor: new THREE.Color(1.0, 0.98, 0.92),
    sunIntensity: 3.0,
    hemiSky: new THREE.Color(0xcce9fa),
    hemiGround: new THREE.Color(0x3a4f24),
    hemiIntensity: 1.16,
    fogColor: new THREE.Color(0x9dbcb8),
    fogDensity: 0.00056,
    beamColor: new THREE.Color(1.0, 0.97, 0.88),
    beamStrength: 0.78,
    exposure: 1.16,
  },
  golden: {
    skyTop: new THREE.Color(0.2, 0.25, 0.48),
    skyHorizon: new THREE.Color(0.94, 0.58, 0.36),
    skyBottom: new THREE.Color(0.16, 0.15, 0.12),
    sunDir: new THREE.Vector3(-0.78, 0.28, 0.56).normalize(),
    sunColor: new THREE.Color(1.0, 0.72, 0.4),
    sunIntensity: 2.6,
    hemiSky: new THREE.Color(0xf0bc8e),
    hemiGround: new THREE.Color(0x302916),
    hemiIntensity: 0.92,
    fogColor: new THREE.Color(0xc48a62),
    fogDensity: 0.00084,
    beamColor: new THREE.Color(1.0, 0.74, 0.44),
    beamStrength: 1.38,
    exposure: 1.12,
  },
  twilight: {
    skyTop: new THREE.Color(0.05, 0.11, 0.28),
    skyHorizon: new THREE.Color(0.28, 0.35, 0.52),
    skyBottom: new THREE.Color(0.04, 0.08, 0.11),
    sunDir: new THREE.Vector3(-0.75, 0.18, -0.64).normalize(),
    sunColor: new THREE.Color(0.72, 0.82, 1.0),
    sunIntensity: 1.38,
    hemiSky: new THREE.Color(0x5b78a8),
    hemiGround: new THREE.Color(0x142218),
    hemiIntensity: 0.86,
    fogColor: new THREE.Color(0x33445e),
    fogDensity: 0.00096,
    beamColor: new THREE.Color(0.68, 0.82, 1.0),
    beamStrength: 0.5,
    exposure: 1.08,
  },
};

// Reusable scratch math objects (zero GC in render loop)
const _camTarget = new THREE.Vector3();
const _camGoal = new THREE.Vector3();
const _upVec = new THREE.Vector3(0, 1, 0);
const _curSunDir = new THREE.Vector3(0.66, 0.56, 0.5).normalize();
const _beamQuat = new THREE.Quaternion();

function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    topColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    bottomColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
  };
} {
  const geo = new THREE.SphereGeometry(1850, 28, 18);
  const uniforms = {
    topColor: { value: ATMOSPHERE_PRESETS.morning.skyTop.clone() },
    horizonColor: { value: ATMOSPHERE_PRESETS.morning.skyHorizon.clone() },
    bottomColor: { value: ATMOSPHERE_PRESETS.morning.skyBottom.clone() },
    sunDir: { value: ATMOSPHERE_PRESETS.morning.sunDir.clone() },
    sunColor: { value: ATMOSPHERE_PRESETS.morning.sunColor.clone() },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPosition = worldPos.xyz;
        gl_Position = projectionMatrix * viewMatrix * worldPos;
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 horizonColor;
      uniform vec3 bottomColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldPosition;
      void main() {
        vec3 dir = normalize(vWorldPosition);
        float h = dir.y;
        vec3 col = h >= 0.0
          ? mix(horizonColor, topColor, pow(clamp(h, 0.0, 1.0), 0.52))
          : mix(horizonColor, bottomColor, pow(clamp(-h, 0.0, 1.0), 0.45));
        float sunCos = max(0.0, dot(dir, normalize(sunDir)));
        float mieGlow = pow(sunCos, 6.0) * 0.28 + pow(sunCos, 42.0) * 0.55;
        float sunDisk = smoothstep(0.9985, 0.9996, sunCos) * 1.4;
        col += sunColor * (mieGlow + sunDisk);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return { mesh: new THREE.Mesh(geo, mat), uniforms };
}

// Custom Forest IBL scene rendered into PMREM so wet mud puddles, bark & foliage reflect sunlit canopy + moss bounce
function createForestEnvironmentTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(20, 24, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uSunDir: { value: ATMOSPHERE_PRESETS.morning.sunDir.clone() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        vec3 skyTop = vec3(0.36, 0.58, 0.88);
        vec3 mistHoriz = vec3(0.76, 0.86, 0.8);
        vec3 mossGround = vec3(0.13, 0.24, 0.1);
        vec3 col = y >= 0.0
          ? mix(mistHoriz, skyTop, pow(y, 0.5))
          : mix(mistHoriz * 0.52, mossGround, pow(-y, 0.42));
        float sunSpot = pow(max(0.0, dot(normalize(vDir), uSunDir)), 20.0) * 3.0;
        col += vec3(1.0, 0.9, 0.72) * sunSpot;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  const domeMesh = new THREE.Mesh(domeGeo, domeMat);
  envScene.add(domeMesh);

  const envTex = pmrem.fromScene(envScene, 0.035).texture;
  domeGeo.dispose();
  domeMat.dispose();
  pmrem.dispose();
  return envTex;
}

// Soft additive volumetric sunbeams piercing the woodland canopy across glades & trails
function createVolumetricSunbeams(
  dataset: Terrain3DDataset,
  highQuality: boolean,
): {
  group: THREE.Group;
  update: (elapsed: number, sunDir: THREE.Vector3, color: THREE.Color, strength: number) => void;
  dispose: () => void;
} {
  const group = new THREE.Group();
  const count = highQuality ? 26 : 14;
  const coneGeo = new THREE.CylinderGeometry(3.2, 8.8, 42, 16, 1, true);
  coneGeo.translate(0, 21, 0);

  const uTime = { value: 0 };
  const uColor = { value: new THREE.Color(1.0, 0.91, 0.68) };
  const uStrength = { value: 1.0 };

  const beamMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uColor,
      uStrength,
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vViewNorm;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vViewNorm = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uStrength;
      varying vec2 vUv;
      varying vec3 vViewNorm;
      varying vec3 vViewPos;
      void main() {
        vec3 vDir = normalize(vViewPos);
        float fresnel = pow(abs(dot(normalize(vViewNorm), vDir)), 1.75);
        float vertFade = smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.2, vUv.y);
        float shimmer = 0.78 + 0.22 * sin(uTime * 0.65 + vUv.x * 12.566);
        float alpha = fresnel * vertFade * shimmer * 0.064 * uStrength;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });

  const inst = new THREE.InstancedMesh(coneGeo, beamMat, count);
  inst.frustumCulled = false;

  const beamAnchors: { x: number; y: number; z: number; sc: number }[] = [];
  for (let i = 0; i < count; i++) {
    let wx: number;
    let wz: number;
    if (i < WORLD_LANDMARKS.length) {
      const lm = WORLD_LANDMARKS[i];
      wx = lm.x + ((i % 2 === 0 ? 1 : -1) * 8);
      wz = lm.z + ((i % 3 === 0 ? 1 : -1) * 8);
    } else {
      const sampleIdx = Math.floor(((i - WORLD_LANDMARKS.length) / Math.max(1, count - WORLD_LANDMARKS.length)) * ALL_FOOTPATH_SAMPLES.length);
      const s = ALL_FOOTPATH_SAMPLES[Math.min(ALL_FOOTPATH_SAMPLES.length - 1, sampleIdx)];
      const offset = ((i % 3) - 1) * 7.5;
      wx = s.x + s.nx * offset;
      wz = s.z + s.nz * offset;
    }
    const wy = dataset.getHeightAt(wx, wz) - 1.5;
    beamAnchors.push({ x: wx, y: wy, z: wz, sc: 0.85 + (i % 3) * 0.25 });
  }

  const dummy = new THREE.Object3D();
  const applyOrientation = (sunDir: THREE.Vector3) => {
    _beamQuat.setFromUnitVectors(_upVec, sunDir);
    for (let i = 0; i < beamAnchors.length; i++) {
      const a = beamAnchors[i];
      dummy.position.set(a.x, a.y, a.z);
      dummy.quaternion.copy(_beamQuat);
      dummy.scale.set(a.sc, 1.0, a.sc);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
  };
  applyOrientation(ATMOSPHERE_PRESETS.morning.sunDir);
  group.add(inst);

  let lastDirX = ATMOSPHERE_PRESETS.morning.sunDir.x;

  return {
    group,
    update: (elapsed: number, sunDir: THREE.Vector3, color: THREE.Color, strength: number) => {
      uTime.value = elapsed;
      uColor.value.copy(color);
      uStrength.value = strength;
      if (Math.abs(sunDir.x - lastDirX) > 0.008) {
        lastDirX = sunDir.x;
        applyOrientation(sunDir);
      }
    },
    dispose: () => {
      coneGeo.dispose();
      beamMat.dispose();
    },
  };
}

// Golden forest pollen / woodland spores drifting lazily across footpaths & landmark glades
function createForestDustMotes(
  dataset: Terrain3DDataset,
  highQuality: boolean,
): { points: THREE.Points; update: (elapsed: number) => void; dispose: () => void } {
  const count = highQuality ? 640 : 280;
  const positions = new Float32Array(count * 3);
  const phases = new Float32Array(count);

  let s = 51923;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    let wx: number;
    let wz: number;
    if (i % 4 === 0) {
      const lm = WORLD_LANDMARKS[Math.floor(rand() * WORLD_LANDMARKS.length)];
      const ang = rand() * Math.PI * 2;
      const rad = rand() * 24;
      wx = lm.x + Math.cos(ang) * rad;
      wz = lm.z + Math.sin(ang) * rad;
    } else {
      const sample = ALL_FOOTPATH_SAMPLES[Math.floor(rand() * ALL_FOOTPATH_SAMPLES.length)];
      const lat = (rand() - 0.5) * 34.0;
      wx = sample.x + sample.nx * lat;
      wz = sample.z + sample.nz * lat;
    }
    const wy = dataset.getHeightAt(wx, wz) + 0.6 + rand() * 9.0;
    positions[i * 3] = wx;
    positions[i * 3 + 1] = wy;
    positions[i * 3 + 2] = wz;
    phases[i] = rand() * Math.PI * 2;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

  const uTime = { value: 0 };
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTime,
      uColor: { value: new THREE.Color(1.0, 0.94, 0.72) },
    },
    vertexShader: `
      attribute float aPhase;
      uniform float uTime;
      varying float vAlpha;
      void main() {
        vec3 pos = position;
        pos.x += sin(uTime * 0.45 + aPhase) * 1.4;
        pos.y += sin(uTime * 0.62 + aPhase * 1.7) * 0.7;
        pos.z += cos(uTime * 0.41 + aPhase * 1.3) * 1.4;
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        float dist = -mvPos.z;
        vAlpha = smoothstep(75.0, 22.0, dist) * smoothstep(1.2, 4.5, dist) * (0.45 + 0.35 * sin(uTime * 1.4 + aPhase));
        gl_PointSize = clamp(240.0 / max(dist, 1.0), 1.5, 6.5);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying float vAlpha;
      void main() {
        float d = length(gl_PointCoord - vec2(0.5));
        float soft = smoothstep(0.5, 0.05, d);
        gl_FragColor = vec4(uColor, soft * vAlpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;

  return {
    points,
    update: (elapsed: number) => {
      uTime.value = elapsed;
    },
    dispose: () => {
      geo.dispose();
      mat.dispose();
    },
  };
}

function shortestAngleDiff(current: number, target: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

const OBSTACLE_CIRCLES: Array<{ x: number; z: number; r: number }> = [
  { x: 518, z: 348, r: 5.0 },   // Canopy Treehouse host trunk
  { x: 435, z: -35, r: 5.2 },   // Ranger Outpost Cabin
  { x: 421, z: -40, r: 3.4 },   // Radio Shack
  { x: 445, z: -47, r: 3.0 },   // Lookout Tower
  { x: 793.5, z: -146.5, r: 4.0 }, // Whispering Creek Mill Deck
];

function resolveObstacleCollision(
  x: number,
  z: number,
  actorRadius: number,
): { x: number; z: number; hit: boolean } {
  let outX = x;
  let outZ = z;
  let hit = false;
  for (let i = 0; i < OBSTACLE_CIRCLES.length; i++) {
    const o = OBSTACLE_CIRCLES[i];
    const minD = o.r + actorRadius;
    const dx = outX - o.x;
    const dz = outZ - o.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < minD * minD && d2 > 1e-6) {
      const d = Math.sqrt(d2);
      const push = minD / d;
      outX = o.x + dx * push;
      outZ = o.z + dz * push;
      hit = true;
    }
  }
  return { x: outX, z: outZ, hit };
}

function resolveCameraCollision(
  originX: number,
  originZ: number,
  goalX: number,
  goalZ: number,
): { x: number; z: number } {
  let outX = goalX;
  let outZ = goalZ;
  const segX = goalX - originX;
  const segZ = goalZ - originZ;
  const segLenSq = segX * segX + segZ * segZ;
  if (segLenSq < 1e-5) return { x: outX, z: outZ };

  let bestT = 1.0;
  for (let i = 0; i < OBSTACLE_CIRCLES.length; i++) {
    const o = OBSTACLE_CIRCLES[i];
    const r = o.r + 0.55;
    const fX = originX - o.x;
    const fZ = originZ - o.z;
    const b = 2 * (fX * segX + fZ * segZ);
    const c = fX * fX + fZ * fZ - r * r;
    const disc = b * b - 4 * segLenSq * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / (2 * segLenSq);
      if (t >= 0.08 && t < bestT) {
        bestT = Math.max(0.16, t - 0.06);
      }
    }
  }
  if (bestT < 1.0) {
    outX = originX + segX * bestT;
    outZ = originZ + segZ * bestT;
  }
  return { x: outX, z: outZ };
}

export const ForestViewport: React.FC<ForestViewportProps> = ({
  world,
  playerId,
  characterId,
  explorersRef,
  latestBubbleByPlayerRef,
  settings,
  paused,
  chatInputFocused,
  touchInputRef,
  teleportRequest,
  vehicleActionRequest,
  activeEmote,
  onClearEmote,
  onSendUpdate,
  onAreaChange,
  onLandmarkDiscovered,
  onStaminaChange,
  onExplorerCoordsChange,
  onVehicleStateChange,
  onDatasetReady,
  onLoadProgress,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const worldRef = useRef(world);
  const playerIdRef = useRef(playerId);
  const characterIdRef = useRef<CharacterId>(characterId);
  const settingsRef = useRef(settings);
  const pausedRef = useRef(paused);
  const chatFocusedRef = useRef(chatInputFocused);
  const teleportRef = useRef(teleportRequest);
  const vehicleActionRef = useRef(vehicleActionRequest);
  const activeEmoteRef = useRef(activeEmote);
  const onClearEmoteRef = useRef(onClearEmote);
  const onSendRef = useRef(onSendUpdate);
  const onAreaRef = useRef(onAreaChange);
  const onDiscoverRef = useRef(onLandmarkDiscovered);
  const onStaminaRef = useRef(onStaminaChange);
  const onCoordsRef = useRef(onExplorerCoordsChange);
  const onVehicleStateRef = useRef(onVehicleStateChange);
  const onDatasetReadyRef = useRef(onDatasetReady);
  const onLoadRef = useRef(onLoadProgress);

  worldRef.current = world;
  playerIdRef.current = playerId;
  characterIdRef.current = characterId;
  settingsRef.current = settings;
  pausedRef.current = paused;
  chatFocusedRef.current = chatInputFocused;
  teleportRef.current = teleportRequest;
  vehicleActionRef.current = vehicleActionRequest;
  activeEmoteRef.current = activeEmote;
  onClearEmoteRef.current = onClearEmote;
  onSendRef.current = onSendUpdate;
  onAreaRef.current = onAreaChange;
  onDiscoverRef.current = onLandmarkDiscovered;
  onStaminaRef.current = onStaminaChange;
  onCoordsRef.current = onExplorerCoordsChange;
  onVehicleStateRef.current = onVehicleStateChange;
  onDatasetReadyRef.current = onDatasetReady;
  onLoadRef.current = onLoadProgress;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;

    // Detect software WebGL strictly for rendering cost tuning (never change scene content)
    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const initialHighQ = settingsRef.current.graphicsQuality === 'high';
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    const maxAllowedDpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, initialHighQ ? 1.2 : 0.95);
    const minAllowedDpr = isSoftwareGl ? 1 : 0.7;
    let currentDpr = maxAllowedDpr;
    renderer.setPixelRatio(currentDpr);
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = ATMOSPHERE_PRESETS.morning.fogColor.clone();
    const fog = new THREE.FogExp2(
      ATMOSPHERE_PRESETS.morning.fogColor.getHex(),
      ATMOSPHERE_PRESETS.morning.fogDensity,
    );
    scene.fog = fog;

    const envTex = createForestEnvironmentTexture(renderer);
    scene.environment = envTex;

    const sky = createSkyDome();
    scene.add(sky.mesh);

    const hemiLight = new THREE.HemisphereLight(0xaad2e6, 0x2b3e1b, 0.92);
    hemiLight.position.set(0, 300, 0);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xffeed4, 2.75);
    sunLight.position.set(420, 340, 260);
    sunLight.castShadow = !isSoftwareGl;
    const shadowSize = initialHighQ ? 1024 : 512;
    sunLight.shadow.mapSize.width = shadowSize;
    sunLight.shadow.mapSize.height = shadowSize;
    sunLight.shadow.camera.near = 25;
    sunLight.shadow.camera.far = 290;
    // Tighter shadow frustum keeps shadows crisp around player & Rover while slashing fillrate
    const d = 32;
    sunLight.shadow.camera.left = -d;
    sunLight.shadow.camera.right = d;
    sunLight.shadow.camera.top = d;
    sunLight.shadow.camera.bottom = -d;
    sunLight.shadow.bias = -0.00035;
    sunLight.shadow.normalBias = 0.025;
    scene.add(sunLight);
    scene.add(sunLight.target);

    // Single shared proximity warm PointLight (replaces 3 static world lights -> 3x less per-fragment loop cost)
    const warmPointLight = new THREE.PointLight(0xffa44a, 0, 34, 1.6);
    warmPointLight.position.set(454, 103, 353);
    scene.add(warmPointLight);
    const warmAnchors: Array<{ x: number; yOffset: number; z: number; color: number; intensity: number; flicker: boolean }> = [
      { x: 518, yOffset: 4.8, z: 348, color: 0xffb35c, intensity: 16, flicker: false }, // Canopy Treehouse lantern
      { x: 437.5, yOffset: 3.4, z: -33, color: 0xffb86b, intensity: 14, flicker: false }, // Ranger Outpost porch
    ];
    for (const lm of WORLD_LANDMARKS) {
      if (lm.hasCampfire) {
        warmAnchors.push({ x: lm.x, yOffset: 1.35, z: lm.z, color: 0xff8c2b, intensity: 14, flicker: true });
      }
    }

    const camera = new THREE.PerspectiveCamera(
      56,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.25,
      2200,
    );
    camera.position.set(468, 106, 366);
    camera.lookAt(454.5, 102.5, 353.5);

    // Input state (GTA-style third-person free camera + multi-touch support)
    const keys: Record<string, boolean> = {};
    let cameraYaw = -2.18; // World-space camera forward yaw aligned cleanly behind spawn looking at Rover
    let cameraPitch = 0.14; // Eye-level GTA over-the-shoulder angle (NOT isometric/overhead)
    let cameraDistanceIdx = 0;
    const walkCamDistances = [3.95, 5.65, 2.75];
    const driveCamDistances = [6.9, 9.4, 4.95];
    let camPointerId: number | null = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let userDraggedRecently = 0;
    let pendingEnterToggle = false;
    let pendingSummonRover = false;
    let pendingLightsToggle = false;
    let pendingHorn = false;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      keys[e.code] = true;
      if (e.code === 'KeyC' && !e.repeat) {
        cameraDistanceIdx = (cameraDistanceIdx + 1) % walkCamDistances.length;
      } else if (e.code === 'KeyF' && !e.repeat) {
        pendingEnterToggle = true;
      } else if (e.code === 'KeyV' && !e.repeat) {
        pendingSummonRover = true;
      } else if (e.code === 'KeyL' && !e.repeat) {
        pendingLightsToggle = true;
      } else if (e.code === 'KeyH' && !e.repeat) {
        pendingHorn = true;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== renderer.domElement) return;
      if (camPointerId !== null) return;
      camPointerId = e.pointerId;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (camPointerId !== e.pointerId) return;
      const dx = e.clientX - lastPointerX;
      const dy = e.clientY - lastPointerY;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      const sens = 0.0058 * settingsRef.current.cameraSensitivity;
      cameraYaw -= dx * sens;
      cameraPitch = THREE.MathUtils.clamp(cameraPitch + dy * sens * 0.72, -0.26, 0.74);
      userDraggedRecently = 1.6;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (camPointerId === e.pointerId) {
        camPointerId = null;
      }
    };
    const onContextMenu = (e: MouseEvent) => {
      if (e.target === renderer.domElement) e.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Local explorer physics, Forestry Rover & remote explorers
    const localPos = new THREE.Vector3(463.8, 102, 359.2);
    let localYaw = Math.atan2(454.5 - 463.8, 353.5 - 359.2);
    let localSpeed = 0;
    let localVelY = 0;
    let isGrounded = true;
    let stamina = 100;
    let smoothedCamAnchorY = 102;
    let lastTeleportNonce = -1;
    let lastVehicleActionNonce = -1;
    let currentAreaName = 'Elderwood Hearth';
    const discoveredIds = new Set<string>();
    let lastSendAt = 0;
    let lastHudEmitAt = 0;
    let lastEmittedStamina = 100;
    let lastEmittedX = 0;
    let lastEmittedZ = 0;
    let lastEmittedYaw = 0;
    let lastEmittedInVehicle = false;
    let lastEmittedNearRover = false;
    let lastEmittedSpeedKmh = -1;
    let lastEmittedLights = false;
    let lastEmittedRoverReady = false;
    let lastEmittedRoverX = 0;
    let lastEmittedRoverZ = 0;
    let frameCounter = 0;
    let forceShadowUpdate = true;
    let lastShadowSnapX = Number.NaN;
    let lastShadowSnapY = Number.NaN;
    let lastShadowSnapZ = Number.NaN;
    let menuWarmupRendered = false;
    let dprSampleSum = 0;
    let dprSampleCount = 0;
    let lastDprAdjustAt = 0;
    let lastWarmCheckAt = 0;
    const _waterAtmo = {
      sunDir: sky.uniforms.sunDir.value,
      sunColor: sky.uniforms.sunColor.value,
      skyTop: sky.uniforms.topColor.value,
      skyHorizon: sky.uniforms.horizonColor.value,
      fogColor: fog.color,
      fogDensity: fog.density,
    };

    // Forestry Rover parked prominently right in front of the player's starting sightline
    const roverPos = new THREE.Vector3(454.5, 101.4, 353.5);
    let roverYaw = -Math.PI * 0.42;
    let roverSpeed = 0;
    let roverVelY = 0;
    let roverGrounded = true;
    let roverPitch = 0;
    let roverRoll = 0;
    let inVehicle = false;
    let headlightsOn = false;
    let localRoverRig: RoverRig | null = null;
    let roverAssets: ForestryRoverAssets | null = null;

    type AnyRig = PlayableCharacterRig | ExplorerRig;
    let localRig: AnyRig | null = null;
    let localRigCharId: CharacterId | null = null;
    let localRigIsFallback = false;
    let localSpawnedOnce = false;
    let loadingLocalCharId: CharacterId | null = null;
    const loadingRemoteChars = new Set<CharacterId>();
    const remoteRigs = new Map<
      string,
      {
        rig: AnyRig;
        charId: CharacterId | null;
        isFallback: boolean;
        roverRig: RoverRig | null;
        pos: THREE.Vector3;
        yaw: number;
      }
    >();

    let dataset: Terrain3DDataset | null = null;
    let terrainWorld: Awaited<ReturnType<typeof createTerrain3DWorld>> | null = null;
    let forestProps: Awaited<ReturnType<typeof createForestEnvironmentProps>> | null = null;
    let worldAssets: Awaited<ReturnType<typeof createImportedWorldAssets>> | null = null;
    let trailVisuals: ReturnType<typeof createTrailVisuals> | null = null;
    let sunbeams: ReturnType<typeof createVolumetricSunbeams> | null = null;
    let dustMotes: ReturnType<typeof createForestDustMotes> | null = null;

    const clock = new THREE.Clock();

    function sampleRoverTerrain(rx: number, rz: number, ryaw: number) {
      if (!dataset) return { y: 101.4, pitch: 0, roll: 0 };
      const sinY = Math.sin(ryaw);
      const cosY = Math.cos(ryaw);
      // Forward = (sinY, cosY), Left = (cosY, -sinY)
      const fx = sinY * ROVER_WHEELBASE_HALF;
      const fz = cosY * ROVER_WHEELBASE_HALF;
      const lx = cosY * ROVER_TRACK_HALF;
      const lz = -sinY * ROVER_TRACK_HALF;

      const fl = dataset.getHeightAt(rx + fx + lx, rz + fz + lz);
      const fr = dataset.getHeightAt(rx + fx - lx, rz + fz - lz);
      const rl = dataset.getHeightAt(rx - fx + lx, rz - fz + lz);
      const rr = dataset.getHeightAt(rx - fx - lx, rz - fz - lz);
      const center = dataset.getHeightAt(rx, rz);

      const avg = Math.max(center, (fl + fr + rl + rr) * 0.25);
      const frontAvg = (fl + fr) * 0.5;
      const rearAvg = (rl + rr) * 0.5;
      const leftAvg = (fl + rl) * 0.5;
      const rightAvg = (fr + rr) * 0.5;

      const pitch = THREE.MathUtils.clamp(
        Math.atan2(rearAvg - frontAvg, ROVER_WHEELBASE_HALF * 2),
        -0.55,
        0.55,
      );
      const roll = THREE.MathUtils.clamp(
        Math.atan2(leftAvg - rightAvg, ROVER_TRACK_HALF * 2),
        -0.45,
        0.45,
      );
      return { y: avg, pitch, roll };
    }

    function ensureParkedRoverPlaced() {
      if (!roverAssets || localRoverRig || !dataset) return;
      localRoverRig = createRoverInstance(roverAssets, {
        showNameTag: false,
        enableHeadlightBeam: true,
        enableDustPlume: true,
        highQuality: settingsRef.current.graphicsQuality === 'high',
      });
      const sample = sampleRoverTerrain(roverPos.x, roverPos.z, roverYaw);
      roverPos.y = sample.y;
      roverPitch = sample.pitch;
      roverRoll = sample.roll;
      localRoverRig.root.position.copy(roverPos);
      localRoverRig.root.rotation.y = roverYaw;
      localRoverRig.updateEffects(0.016, 0, 0, 0, roverPitch, roverRoll, true, roverPos.x, roverPos.y, roverPos.z, roverYaw);
      scene.add(localRoverRig.root);
    }

    function buildCharacterRig(
      charId: CharacterId,
      name: string,
      accentColor: string,
      showNameTag: boolean,
    ): { rig: AnyRig; isFallback: boolean } {
      const tpl = getCachedCharacterTemplate(charId);
      if (tpl) {
        return {
          rig: createPlayableCharacterRig(tpl, {
            name,
            accentColor,
            showNameTag,
            highQuality: settingsRef.current.graphicsQuality === 'high',
            enableShadowProxy: !isSoftwareGl,
            enableChat: true,
          }),
          isFallback: false,
        };
      }
      return {
        rig: createExplorerCharacter(name, accentColor, showNameTag),
        isFallback: true,
      };
    }

    function requestCharacterTemplateLoad(charId: CharacterId, isLocal: boolean) {
      if (getCachedCharacterTemplate(charId)) return;
      if (isLocal) {
        if (loadingLocalCharId === charId) return;
        loadingLocalCharId = charId;
        loadCharacterTemplate(charId, renderer)
          .catch((err) => console.error(`Could not load local character '${charId}':`, err))
          .finally(() => {
            if (loadingLocalCharId === charId) loadingLocalCharId = null;
          });
      } else {
        if (loadingRemoteChars.has(charId)) return;
        loadingRemoteChars.add(charId);
        loadCharacterTemplate(charId, renderer)
          .catch((err) => console.error(`Could not load remote character '${charId}':`, err))
          .finally(() => {
            loadingRemoteChars.delete(charId);
          });
      }
    }

    function syncExplorersWithWorld() {
      const wr = worldRef.current;
      const myId = playerIdRef.current;
      if (!wr || !myId) {
        inVehicle = false;
        localSpawnedOnce = false;
        soundEngine.updateEngineSound(0, 0, false, false);
        if (localRig) {
          scene.remove(localRig.root);
          localRig.dispose();
          localRig = null;
          localRigCharId = null;
          localRigIsFallback = false;
        }
        remoteRigs.forEach((r) => {
          scene.remove(r.rig.root);
          r.rig.dispose();
          if (r.roverRig) {
            scene.remove(r.roverRig.root);
            r.roverRig.dispose();
          }
        });
        remoteRigs.clear();
        discoveredIds.clear();
        return;
      }

      ensureParkedRoverPlaced();

      const myState = wr.players.find((p) => p.id === myId);
      const myIdx = Math.max(0, wr.players.findIndex((p) => p.id === myId));
      const desiredLocalCharId = characterIdRef.current || DEFAULT_CHARACTER_ID;

      if (!localSpawnedOnce && myState) {
        localSpawnedOnce = true;
        const spawn = getCampSpawnPosition(myIdx);
        const spawnY = dataset ? dataset.getHeightAt(spawn.x, spawn.z) : 101.4;
        localPos.set(spawn.x, spawnY, spawn.z);
        smoothedCamAnchorY = spawnY;
        localYaw = spawn.yaw;
        cameraYaw = spawn.yaw;
        cameraPitch = 0.14;
        camera.position.set(
          spawn.x - Math.sin(spawn.yaw) * walkCamDistances[0],
          spawnY + 2.25,
          spawn.z - Math.cos(spawn.yaw) * walkCamDistances[0],
        );
      }

      const desiredLocalCached = Boolean(getCachedCharacterTemplate(desiredLocalCharId));
      if (!desiredLocalCached) {
        requestCharacterTemplateLoad(desiredLocalCharId, true);
      }

      const needsLocalSwap =
        Boolean(myState) &&
        (!localRig ||
          localRigCharId !== desiredLocalCharId ||
          (localRigIsFallback && desiredLocalCached));

      if (needsLocalSwap && myState) {
        if (localRig) {
          scene.remove(localRig.root);
          localRig.dispose();
        }
        const built = buildCharacterRig(desiredLocalCharId, myState.name, myState.color, false);
        localRig = built.rig;
        localRigIsFallback = built.isFallback;
        localRigCharId = desiredLocalCharId;
        localRig.root.position.copy(localPos);
        localRig.root.rotation.y = localYaw;
        localRig.root.visible = !inVehicle;
        scene.add(localRig.root);
      } else if (localRig && myState) {
        localRig.setColor(myState.color);
      }

      const activeRemoteIds = new Set<string>();
      for (const p of wr.players) {
        if (p.id === myId) continue;
        activeRemoteIds.add(p.id);
        const rs = explorersRef.current.get(p.id) ?? p;
        const desiredRemoteCharId: CharacterId = isValidCharacterId(rs.characterId)
          ? rs.characterId
          : isValidCharacterId(p.characterId)
            ? p.characterId
            : DEFAULT_CHARACTER_ID;
        const remoteTplReady = Boolean(getCachedCharacterTemplate(desiredRemoteCharId));
        if (!remoteTplReady) {
          requestCharacterTemplateLoad(desiredRemoteCharId, false);
        }

        const existing = remoteRigs.get(p.id);
        if (!existing) {
          const built = buildCharacterRig(desiredRemoteCharId, p.name, p.color, true);
          const initX = rs.x ?? 460;
          const initZ = rs.z ?? 356;
          const initY = rs.y ?? (dataset ? dataset.getHeightAt(initX, initZ) : 101.4);
          built.rig.root.position.set(initX, initY, initZ);
          scene.add(built.rig.root);

          let rRover: RoverRig | null = null;
          if (roverAssets) {
            rRover = createRoverInstance(roverAssets, {
              name: p.name,
              accentColor: p.color,
              showNameTag: true,
              enableHeadlightBeam: false,
              enableDustPlume: false,
              highQuality: settingsRef.current.graphicsQuality === 'high',
            });
            rRover.setVisible(Boolean(rs.inVehicle));
            rRover.root.position.set(initX, initY, initZ);
            scene.add(rRover.root);
          }

          remoteRigs.set(p.id, {
            rig: built.rig,
            charId: desiredRemoteCharId,
            isFallback: built.isFallback,
            roverRig: rRover,
            pos: new THREE.Vector3(initX, initY, initZ),
            yaw: rs.yaw ?? 0,
          });
        } else if (
          existing.charId !== desiredRemoteCharId ||
          (existing.isFallback && remoteTplReady)
        ) {
          scene.remove(existing.rig.root);
          existing.rig.dispose();
          const built = buildCharacterRig(desiredRemoteCharId, rs.name || p.name, rs.color || p.color, true);
          built.rig.root.position.copy(existing.pos);
          built.rig.root.rotation.y = existing.yaw;
          built.rig.root.visible = !(rs.inVehicle && existing.roverRig);
          scene.add(built.rig.root);
          existing.rig = built.rig;
          existing.charId = desiredRemoteCharId;
          existing.isFallback = built.isFallback;
        }
      }

      for (const [id, entry] of remoteRigs.entries()) {
        if (!activeRemoteIds.has(id)) {
          scene.remove(entry.rig.root);
          entry.rig.dispose();
          if (entry.roverRig) {
            scene.remove(entry.roverRig.root);
            entry.roverRig.dispose();
          }
          remoteRigs.delete(id);
        }
      }
    }

    function updateAtmosphere(dt: number, elapsed: number) {
      const preset = ATMOSPHERE_PRESETS[settingsRef.current.atmosphere] ?? ATMOSPHERE_PRESETS.morning;
      const lerpAlpha = Math.min(1, dt * 2.4);

      sky.uniforms.topColor.value.lerp(preset.skyTop, lerpAlpha);
      sky.uniforms.horizonColor.value.lerp(preset.skyHorizon, lerpAlpha);
      sky.uniforms.bottomColor.value.lerp(preset.skyBottom, lerpAlpha);
      sky.uniforms.sunColor.value.lerp(preset.sunColor, lerpAlpha);
      _curSunDir.lerp(preset.sunDir, lerpAlpha).normalize();
      sky.uniforms.sunDir.value.copy(_curSunDir);

      sunLight.color.lerp(preset.sunColor, lerpAlpha);
      sunLight.intensity = THREE.MathUtils.damp(sunLight.intensity, preset.sunIntensity, 3.0, dt);

      hemiLight.color.lerp(preset.hemiSky, lerpAlpha);
      hemiLight.groundColor.lerp(preset.hemiGround, lerpAlpha);
      hemiLight.intensity = THREE.MathUtils.damp(hemiLight.intensity, preset.hemiIntensity, 3.0, dt);

      fog.color.lerp(preset.fogColor, lerpAlpha);
      fog.density = THREE.MathUtils.damp(fog.density, preset.fogDensity, 3.0, dt);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(fog.color);
      }

      renderer.toneMappingExposure = THREE.MathUtils.damp(
        renderer.toneMappingExposure,
        preset.exposure,
        3.0,
        dt,
      );

      sunbeams?.update(elapsed, _curSunDir, preset.beamColor, preset.beamStrength);
    }

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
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

    function tick() {
      if (disposed) return;

      // Skip heavy GPU rendering when tab is hidden
      if (document.hidden) {
        clock.getDelta();
        frameId = requestAnimationFrame(tick);
        return;
      }

      const wr = worldRef.current;
      const myId = playerIdRef.current;

      // When opaque Menu / Browser / Room Lobby / Loader covers the viewport, render 1 warm-up frame then idle cheaply
      if (!wr || !myId) {
        clock.getDelta();
        if (menuWarmupRendered || !dataset) {
          if (isSoftwareGl) frameId = window.setTimeout(tick, 180);
          else frameId = requestAnimationFrame(tick);
          return;
        }
        menuWarmupRendered = true;
      } else {
        menuWarmupRendered = false;
      }

      frameCounter++;
      const rawDt = clock.getDelta();
      const dt = Math.min(rawDt, 0.05);
      const elapsed = clock.elapsedTime;
      if (userDraggedRecently > 0) userDraggedRecently = Math.max(0, userDraggedRecently - dt);

      // Hysteresis-gated Dynamic Resolution Scaler keeping gameplay silky smooth on any GPU
      if (!isSoftwareGl && wr && myId && rawDt > 0.001 && rawDt < 0.25) {
        dprSampleSum += rawDt;
        dprSampleCount++;
        const nowCheck = performance.now();
        if (dprSampleCount >= 40 && nowCheck - lastDprAdjustAt > 1600) {
          const avgMs = (dprSampleSum / dprSampleCount) * 1000;
          dprSampleSum = 0;
          dprSampleCount = 0;
          let nextDpr = currentDpr;
          if (avgMs > 23.5 && currentDpr > minAllowedDpr) {
            nextDpr = Math.max(minAllowedDpr, Math.round((currentDpr - 0.1) * 20) / 20);
          } else if (avgMs < 13.5 && currentDpr < maxAllowedDpr) {
            nextDpr = Math.min(maxAllowedDpr, Math.round((currentDpr + 0.05) * 20) / 20);
          }
          if (Math.abs(nextDpr - currentDpr) >= 0.04) {
            currentDpr = nextDpr;
            renderer.setPixelRatio(currentDpr);
            renderer.setSize(container!.clientWidth, container!.clientHeight);
            lastDprAdjustAt = nowCheck;
          }
        }
      }

      updateAtmosphere(dt, elapsed);
      _waterAtmo.fogDensity = fog.density;
      terrainWorld?.update(elapsed, _waterAtmo);
      forestProps?.update(elapsed);
      worldAssets?.update(elapsed);
      dustMotes?.update(elapsed);
      syncExplorersWithWorld();

      if (dataset && wr && localRig && myId) {
        // Consume UI-triggered vehicle actions
        const vAct = vehicleActionRef.current;
        if (vAct && vAct.nonce !== lastVehicleActionNonce) {
          lastVehicleActionNonce = vAct.nonce;
          if (vAct.type === 'toggleEnter') pendingEnterToggle = true;
          else if (vAct.type === 'summon') pendingSummonRover = true;
          else if (vAct.type === 'toggleLights') pendingLightsToggle = true;
          else if (vAct.type === 'horn') pendingHorn = true;
        }

        // Handle fast-travel / friend meet-up requests
        const tp = teleportRef.current;
        if (tp && tp.nonce !== lastTeleportNonce) {
          lastTeleportNonce = tp.nonce;
          const tx = THREE.MathUtils.clamp(tp.x, 36, 988);
          const tz = THREE.MathUtils.clamp(tp.z, -980, 980);
          const ty = dataset.getHeightAt(tx, tz);
          localPos.set(tx, ty, tz);
          if (typeof tp.yaw === 'number') {
            localYaw = tp.yaw;
          }
          localSpeed = 0;
          localVelY = 0;
          isGrounded = true;
          smoothedCamAnchorY = ty;
          if (inVehicle && localRoverRig) {
            roverYaw = localYaw;
            const s = sampleRoverTerrain(tx, tz, roverYaw);
            roverPos.set(tx, s.y, tz);
            roverPitch = s.pitch;
            roverRoll = s.roll;
            roverSpeed = 0;
            roverVelY = 0;
            roverGrounded = true;
            localRoverRig.root.position.copy(roverPos);
            localRoverRig.root.rotation.y = roverYaw;
          }
          cameraYaw = localYaw;
          cameraPitch = 0.14;
          camera.position.set(
            tx - Math.sin(localYaw) * (inVehicle ? driveCamDistances[0] : walkCamDistances[0]),
            ty + 2.4,
            tz - Math.cos(localYaw) * (inVehicle ? driveCamDistances[0] : walkCamDistances[0]),
          );
          forceShadowUpdate = true;
        }

        const canControl = !pausedRef.current && !chatFocusedRef.current;
        const touch = touchInputRef.current;

        if (touch.hornPressed) {
          touch.hornPressed = false;
          pendingHorn = true;
        }
        if (touch.exitPressed) {
          touch.exitPressed = false;
          pendingEnterToggle = true;
        }

        // Handle Rover summon (V)
        if (pendingSummonRover) {
          pendingSummonRover = false;
          if (canControl && !inVehicle && localRoverRig) {
            const sx = THREE.MathUtils.clamp(localPos.x + Math.sin(localYaw) * 5.2, 36, 988);
            const sz = THREE.MathUtils.clamp(localPos.z + Math.cos(localYaw) * 5.2, -980, 980);
            const sy = dataset.getHeightAt(sx, sz);
            if (sy > 5.5) {
              const resolved = resolveObstacleCollision(sx, sz, 2.2);
              roverYaw = localYaw - Math.PI * 0.35;
              const s = sampleRoverTerrain(resolved.x, resolved.z, roverYaw);
              roverPos.set(resolved.x, s.y, resolved.z);
              roverPitch = s.pitch;
              roverRoll = s.roll;
              roverSpeed = 0;
              roverVelY = 0;
              roverGrounded = true;
              soundEngine.playDoorChime(true);
            }
          }
        }

        // Handle Enter / Exit Forestry Rover (F)
        const distToRover = Math.hypot(localPos.x - roverPos.x, localPos.z - roverPos.z);
        if (pendingEnterToggle) {
          pendingEnterToggle = false;
          if (canControl && localRoverRig) {
            if (!inVehicle && distToRover <= 7.2) {
              inVehicle = true;
              localRig.root.visible = false;
              localSpeed = 0;
              roverSpeed = 0;
              if (
                settingsRef.current.atmosphere === 'golden' ||
                settingsRef.current.atmosphere === 'twilight'
              ) {
                headlightsOn = true;
                localRoverRig.setHeadlights(true);
              }
              onClearEmoteRef.current();
              soundEngine.playDoorChime(true);
            } else if (inVehicle) {
              inVehicle = false;
              const exitX = THREE.MathUtils.clamp(roverPos.x + Math.cos(roverYaw) * 2.5, 30, 994);
              const exitZ = THREE.MathUtils.clamp(roverPos.z - Math.sin(roverYaw) * 2.5, -994, 994);
              const exitY = dataset.getHeightAt(exitX, exitZ);
              localPos.set(exitX, exitY, exitZ);
              localYaw = roverYaw;
              localSpeed = 0;
              localVelY = 0;
              isGrounded = true;
              localRig.root.visible = true;
              soundEngine.playDoorChime(false);
            }
          }
        }

        if (pendingLightsToggle) {
          pendingLightsToggle = false;
          if (canControl && inVehicle && localRoverRig) {
            headlightsOn = !headlightsOn;
            localRoverRig.setHeadlights(headlightsOn);
          }
        }

        if (pendingHorn) {
          pendingHorn = false;
          if (canControl && inVehicle) {
            soundEngine.playHorn();
          }
        }

        // Keyboard + Mobile Touch input fusion (supports dedicated mobile driving buttons!)
        let forwardInput = 0;
        let rightInput = 0;
        if (canControl) {
          if (keys['KeyW'] || keys['ArrowUp']) forwardInput += 1;
          if (keys['KeyS'] || keys['ArrowDown']) forwardInput -= 1;
          if (keys['KeyD'] || keys['ArrowRight']) rightInput += 1;
          if (keys['KeyA'] || keys['ArrowLeft']) rightInput -= 1;

          if (inVehicle) {
            if (touch.accelerate) forwardInput += 1;
            if (touch.reverse) forwardInput -= 1;
            if (touch.steerRight) rightInput += 1;
            if (touch.steerLeft) rightInput -= 1;
          }
          if (Math.abs(touch.moveY) > 0.08) forwardInput += -touch.moveY;
          if (Math.abs(touch.moveX) > 0.08) rightInput += touch.moveX;
        }
        forwardInput = THREE.MathUtils.clamp(forwardInput, -1.0, 1.0);
        rightInput = THREE.MathUtils.clamp(rightInput, -1.0, 1.0);

        // Vehicle steering convention: +1 left, -1 right
        const throttle = THREE.MathUtils.clamp(forwardInput, -0.82, 1.0);
        const steer = THREE.MathUtils.clamp(-rightInput, -1.0, 1.0);

        if (canControl) {
          if (keys['KeyQ']) {
            cameraYaw += 2.0 * dt;
            userDraggedRecently = 1.2;
          }
          if (keys['KeyE']) {
            cameraYaw -= 2.0 * dt;
            userDraggedRecently = 1.2;
          }
        }

        let isBoostingOrSprinting = false;
        let activeActorSpeed = 0;
        let activeActorGrounded = true;

        if (inVehicle && localRoverRig) {
          // -------------------------------------------------------------------
          // FORESTRY ROVER DRIVING PHYSICS (PC + Dedicated Mobile Driving Buttons)
          // -------------------------------------------------------------------
          const handbrake = canControl && (Boolean(keys['Space']) || Boolean(touch.brake));
          const wantsBoost =
            canControl &&
            (keys['ShiftLeft'] || keys['ShiftRight'] || touch.sprint) &&
            throttle > 0.12 &&
            !handbrake;
          isBoostingOrSprinting = wantsBoost && stamina > 3;

          if (isBoostingOrSprinting) {
            stamina = Math.max(0, stamina - 16 * dt);
          } else {
            stamina = Math.min(100, stamina + 24 * dt);
          }

          const maxForward = isBoostingOrSprinting ? 34.5 : 24.5;
          const maxReverse = -11.5;
          const braking =
            handbrake || (throttle < -0.1 && roverSpeed > 1.2) || (throttle > 0.1 && roverSpeed < -1.2);
          const reversing = roverSpeed < -0.8 && throttle < -0.1;

          if (handbrake) {
            roverSpeed = THREE.MathUtils.damp(roverSpeed, 0, 6.2, dt);
          } else if (Math.abs(throttle) > 0.04) {
            const targetSpd = throttle >= 0 ? throttle * maxForward : throttle * Math.abs(maxReverse);
            const rate = braking ? 8.0 : isBoostingOrSprinting ? 4.6 : 3.4;
            roverSpeed = THREE.MathUtils.damp(roverSpeed, targetSpd, rate, dt);
          } else {
            roverSpeed = THREE.MathUtils.damp(roverSpeed, 0, 1.9, dt);
            if (Math.abs(roverSpeed) < 0.08) roverSpeed = 0;
          }

          const absSpd = Math.abs(roverSpeed);
          if (canControl && Math.abs(steer) > 0.02 && absSpd > 0.3) {
            const dirSign = roverSpeed >= -0.1 ? 1 : -1;
            const speedCurve = Math.min(1, absSpd / 5.0) * (1.0 - 0.32 * Math.min(1, absSpd / 34));
            const driftBonus = handbrake ? 1.42 : 1.0;
            roverYaw += steer * 2.05 * speedCurve * driftBonus * dirSign * dt;
          }
          // Gentle GTA driving auto-chase behind Rover heading when player isn't orbiting manually
          if (absSpd > 2.2 && camPointerId === null && userDraggedRecently <= 0) {
            cameraYaw += shortestAngleDiff(cameraYaw, roverYaw) * Math.min(1, dt * 3.8);
          }

          const nextX = THREE.MathUtils.clamp(roverPos.x + Math.sin(roverYaw) * roverSpeed * dt, 32, 992);
          const nextZ = THREE.MathUtils.clamp(roverPos.z + Math.cos(roverYaw) * roverSpeed * dt, -992, 992);
          const currY = dataset.getHeightAt(roverPos.x, roverPos.z);

          const canDriveTo = (tx: number, tz: number) => {
            const gy = dataset!.getHeightAt(tx, tz);
            const dist = Math.max(0.05, Math.hypot(tx - roverPos.x, tz - roverPos.z));
            const slope = (gy - currY) / dist;
            return gy > 5.35 && slope < 1.35;
          };

          if (canDriveTo(nextX, nextZ)) {
            roverPos.x = nextX;
            roverPos.z = nextZ;
          } else if (canDriveTo(nextX, roverPos.z)) {
            roverPos.x = nextX;
            roverSpeed *= 0.65;
          } else if (canDriveTo(roverPos.x, nextZ)) {
            roverPos.z = nextZ;
            roverSpeed *= 0.65;
          } else {
            roverSpeed *= 0.2;
          }

          const colCheck = resolveObstacleCollision(roverPos.x, roverPos.z, 2.15);
          if (colCheck.hit) {
            roverPos.x = colCheck.x;
            roverPos.z = colCheck.z;
            roverSpeed *= 0.72;
          }

          const sample = sampleRoverTerrain(roverPos.x, roverPos.z, roverYaw);
          if (roverGrounded) {
            if (roverPos.y - sample.y > 0.65 && absSpd > 14) {
              roverGrounded = false;
              roverVelY = -1.5;
            } else {
              roverPos.y = THREE.MathUtils.damp(roverPos.y, sample.y, 18, dt);
            }
          } else {
            roverVelY -= 22.0 * dt;
            roverPos.y += roverVelY * dt;
            if (roverPos.y <= sample.y) {
              roverPos.y = sample.y;
              roverVelY = 0;
              roverGrounded = true;
            }
          }

          roverPitch = sample.pitch;
          roverRoll = sample.roll;

          localRoverRig.root.position.copy(roverPos);
          localRoverRig.root.rotation.y = roverYaw;
          localRoverRig.setBraking(braking, reversing);
          localRoverRig.updateEffects(
            dt,
            roverSpeed,
            steer,
            throttle,
            roverPitch,
            roverRoll,
            roverGrounded,
            roverPos.x,
            roverPos.y,
            roverPos.z,
            roverYaw,
            elapsed,
          );

          localPos.copy(roverPos);
          localYaw = roverYaw;
          activeActorSpeed = Math.abs(roverSpeed);
          activeActorGrounded = roverGrounded;

          soundEngine.updateEngineSound(roverSpeed, throttle, isBoostingOrSprinting, canControl);
        } else {
          // -------------------------------------------------------------------
          // GTA CAMERA-RELATIVE HUMAN ON-FOOT MOVEMENT (matched to real walk/run gait!)
          // -------------------------------------------------------------------
          soundEngine.updateEngineSound(0, 0, false, false);

          if (localRoverRig) {
            localRoverRig.setBraking(false, false);
            localRoverRig.updateEffects(
              dt,
              0,
              0,
              0,
              roverPitch,
              roverRoll,
              true,
              roverPos.x,
              roverPos.y,
              roverPos.z,
              roverYaw,
              elapsed,
            );
          }

          const moveMag = Math.min(1.0, Math.hypot(forwardInput, rightInput));
          const wantsSprint =
            (keys['ShiftLeft'] || keys['ShiftRight'] || touch.sprint) && moveMag > 0.25;
          isBoostingOrSprinting = canControl && wantsSprint && stamina > 3;

          if (isBoostingOrSprinting) {
            stamina = Math.max(0, stamina - 18 * dt);
          } else {
            stamina = Math.min(100, stamina + 22 * dt);
          }

          // Realistic human locomotion speeds matching real animation cycle strides (zero sliding!)
          const maxSpeed = isBoostingOrSprinting ? 12.6 : 7.0;
          const targetSpeed = canControl ? moveMag * maxSpeed : 0;
          const accelRate = targetSpeed > localSpeed ? 9.5 : 12.0;
          localSpeed = THREE.MathUtils.damp(localSpeed, targetSpeed, accelRate, dt);
          if (Math.abs(localSpeed) < 0.04 && targetSpeed < 0.04) localSpeed = 0;

          // Camera-relative travel direction (just like GTA V / modern third-person games)
          let bankAngle = 0;
          if (canControl && moveMag > 0.08) {
            const fwdX = Math.sin(cameraYaw);
            const fwdZ = Math.cos(cameraYaw);
            const rgtX = -Math.cos(cameraYaw);
            const rgtZ = Math.sin(cameraYaw);
            const moveX = fwdX * forwardInput + rgtX * rightInput;
            const moveZ = fwdZ * forwardInput + rgtZ * rightInput;
            const desiredYaw = Math.atan2(moveX, moveZ);
            const angleErr = shortestAngleDiff(localYaw, desiredYaw);
            localYaw += angleErr * Math.min(1, dt * 10.5);
            bankAngle = THREE.MathUtils.clamp(-angleErr * 0.22, -0.14, 0.14) * Math.min(1, localSpeed / 6);
          }

          const wantsJump = keys['Space'] || touch.jumpPressed;
          if (touch.jumpPressed) touch.jumpPressed = false;
          if (canControl && wantsJump && isGrounded) {
            localVelY = 9.2;
            isGrounded = false;
          }

          if ((localSpeed > 0.9 || !isGrounded) && activeEmoteRef.current !== 'none') {
            onClearEmoteRef.current();
          }

          const nextX = THREE.MathUtils.clamp(localPos.x + Math.sin(localYaw) * localSpeed * dt, 30, 994);
          const nextZ = THREE.MathUtils.clamp(localPos.z + Math.cos(localYaw) * localSpeed * dt, -994, 994);
          const currGroundY = dataset.getHeightAt(localPos.x, localPos.z);

          const canStep = (tx: number, tz: number) => {
            const gy = dataset!.getHeightAt(tx, tz);
            const dist = Math.max(0.05, Math.hypot(tx - localPos.x, tz - localPos.z));
            const slope = (gy - currGroundY) / dist;
            return gy > 5.4 && slope < 1.65;
          };

          if (canStep(nextX, nextZ)) {
            localPos.x = nextX;
            localPos.z = nextZ;
          } else if (canStep(nextX, localPos.z)) {
            localPos.x = nextX;
            localSpeed *= 0.65;
          } else if (canStep(localPos.x, nextZ)) {
            localPos.z = nextZ;
            localSpeed *= 0.65;
          } else {
            localSpeed *= 0.25;
          }

          const colCheck = resolveObstacleCollision(localPos.x, localPos.z, 0.7);
          if (colCheck.hit) {
            localPos.x = colCheck.x;
            localPos.z = colCheck.z;
          }

          const groundY = dataset.getHeightAt(localPos.x, localPos.z);
          if (!isGrounded) {
            localVelY -= 23.0 * dt;
            localPos.y += localVelY * dt;
            if (localPos.y <= groundY) {
              localPos.y = groundY;
              localVelY = 0;
              isGrounded = true;
            }
          } else {
            localPos.y = groundY;
          }

          const myBubble = latestBubbleByPlayerRef.current.get(myId);
          localRig.setChatBubble(
            myBubble && performance.now() < myBubble.expiresAt ? myBubble.text : null,
          );

          localRig.root.position.copy(localPos);
          localRig.root.rotation.y = localYaw;
          localRig.updateAnimation(
            Math.abs(localSpeed),
            !isGrounded,
            isBoostingOrSprinting,
            activeEmoteRef.current,
            dt,
            bankAngle,
          );

          if (isGrounded && Math.abs(localSpeed) > 1.8) {
            soundEngine.playFootstep(Math.abs(localSpeed));
          }

          activeActorSpeed = Math.abs(localSpeed);
          activeActorGrounded = isGrounded;
        }

        const nowMs = performance.now();

        // -------------------------------------------------------------------
        // GTA-STYLE THIRD-PERSON OVER-THE-SHOULDER CAMERA + COLLISION CLAMPING
        // -------------------------------------------------------------------
        smoothedCamAnchorY = THREE.MathUtils.damp(smoothedCamAnchorY, localPos.y, 13.0, dt);
        const activeCharHeight = getCharacterDefinition(characterIdRef.current).targetHeight;
        const pivotY = smoothedCamAnchorY + (inVehicle ? 2.15 : Math.max(1.42, activeCharHeight * 0.8));
        const shoulderOffset = inVehicle ? 0.0 : 0.56; // Classic GTA right-shoulder framing
        const rightX = -Math.cos(cameraYaw) * shoulderOffset;
        const rightZ = Math.sin(cameraYaw) * shoulderOffset;

        const pivotX = localPos.x + rightX;
        const pivotZ = localPos.z + rightZ;

        const camDistances = inVehicle ? driveCamDistances : walkCamDistances;
        const camDist = camDistances[cameraDistanceIdx];
        const horizDist = Math.cos(cameraPitch) * camDist;
        const vertOffset = Math.sin(cameraPitch) * camDist + (inVehicle ? 0.85 : 0.25);

        const rawGoalX = pivotX - Math.sin(cameraYaw) * horizDist;
        const rawGoalZ = pivotZ - Math.cos(cameraYaw) * horizDist;

        // Prevent clipping through cabins, treehouse trunk, lookout tower, or mill deck
        const clampedCam = resolveCameraCollision(pivotX, pivotZ, rawGoalX, rawGoalZ);
        let goalY = pivotY + vertOffset;
        const camGround = dataset.getHeightAt(clampedCam.x, clampedCam.z);
        if (goalY < camGround + 0.72) {
          goalY = camGround + 0.72;
        }

        _camGoal.set(clampedCam.x, goalY, clampedCam.z);

        const camFollowRate = inVehicle ? 13.5 : 12.5;
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _camGoal.x, camFollowRate, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _camGoal.y, 11.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _camGoal.z, camFollowRate, dt);

        // Look slightly past shoulder down the camera forward vector for natural cinematic sightline
        _camTarget.set(
          pivotX + Math.sin(cameraYaw) * (inVehicle ? 5.0 : 4.2),
          pivotY - Math.sin(cameraPitch) * (inVehicle ? 1.0 : 1.35),
          pivotZ + Math.cos(cameraYaw) * (inVehicle ? 5.0 : 4.2),
        );
        camera.lookAt(_camTarget);

        const targetFov = inVehicle
          ? 60 + Math.min(12, (activeActorSpeed / 34) * 12)
          : isBoostingOrSprinting
            ? 62
            : 56;
        if (Math.abs(camera.fov - targetFov) > 0.05) {
          camera.fov = THREE.MathUtils.damp(camera.fov, targetFov, 7, dt);
          camera.updateProjectionMatrix();
        }

        // Dirty-checked texel-snapped shadow frustum (0 shadow redraws when standing still!)
        const snapStep = 1.0;
        const snapX = Math.round(localPos.x / snapStep) * snapStep;
        const snapY = Math.round(localPos.y / snapStep) * snapStep;
        const snapZ = Math.round(localPos.z / snapStep) * snapStep;
        const shadowMoved =
          snapX !== lastShadowSnapX ||
          snapY !== lastShadowSnapY ||
          snapZ !== lastShadowSnapZ;
        if (shadowMoved || forceShadowUpdate) {
          lastShadowSnapX = snapX;
          lastShadowSnapY = snapY;
          lastShadowSnapZ = snapZ;
          sunLight.position.set(
            snapX + _curSunDir.x * 135,
            snapY + _curSunDir.y * 135,
            snapZ + _curSunDir.z * 135,
          );
          sunLight.target.position.set(snapX, snapY, snapZ);
          sunLight.target.updateMatrixWorld();
        }
        const actorMoving = activeActorSpeed > 0.15 || !activeActorGrounded;
        const shadowEvery = settingsRef.current.graphicsQuality === 'high' ? 4 : 6;
        if (
          !isSoftwareGl &&
          (forceShadowUpdate || shadowMoved || (actorMoving && frameCounter % shadowEvery === 0))
        ) {
          forceShadowUpdate = false;
          renderer.shadowMap.needsUpdate = true;
        }

        // Update single shared warm proximity PointLight smoothly (throttled landmark search)
        if (nowMs - lastWarmCheckAt > 250) {
          lastWarmCheckAt = nowMs;
          let bestDistSq = 40 * 40;
          let bestAnchor: (typeof warmAnchors)[number] | null = null;
          for (const a of warmAnchors) {
            const dx = localPos.x - a.x;
            const dz = localPos.z - a.z;
            const d2 = dx * dx + dz * dz;
            if (d2 < bestDistSq) {
              bestDistSq = d2;
              bestAnchor = a;
            }
          }
          if (bestAnchor) {
            warmPointLight.color.setHex(bestAnchor.color);
            warmPointLight.position.set(
              bestAnchor.x,
              dataset.getHeightAt(bestAnchor.x, bestAnchor.z) + bestAnchor.yOffset,
              bestAnchor.z,
            );
            warmPointLight.intensity = bestAnchor.flicker
              ? bestAnchor.intensity * (0.9 + Math.sin(elapsed * 9.5) * 0.1)
              : bestAnchor.intensity;
          } else {
            warmPointLight.intensity = 0;
          }
        }

        // Interpolate remote explorers & remote Forestry Rovers
        for (const [id, entry] of remoteRigs.entries()) {
          const rs = explorersRef.current.get(id);
          if (!rs) continue;
          entry.pos.x = THREE.MathUtils.damp(entry.pos.x, rs.x, 14, dt);
          entry.pos.y = THREE.MathUtils.damp(entry.pos.y, rs.y, 14, dt);
          entry.pos.z = THREE.MathUtils.damp(entry.pos.z, rs.z, 14, dt);
          entry.yaw += shortestAngleDiff(entry.yaw, rs.yaw) * Math.min(1, 14 * dt);

          const remBubble = latestBubbleByPlayerRef.current.get(id);
          const bubbleText = remBubble && nowMs < remBubble.expiresAt ? remBubble.text : null;

          const driving = Boolean(rs.inVehicle && entry.roverRig);
          entry.rig.root.visible = !driving;
          if (entry.roverRig) {
            entry.roverRig.setVisible(driving);
          }

          if (driving && entry.roverRig) {
            const s = sampleRoverTerrain(entry.pos.x, entry.pos.z, entry.yaw);
            entry.roverRig.root.position.set(entry.pos.x, s.y, entry.pos.z);
            entry.roverRig.root.rotation.y = entry.yaw;
            entry.roverRig.setChatBubble(bubbleText);
            entry.roverRig.updateEffects(
              dt,
              rs.speed,
              0,
              rs.speed > 1 ? 0.6 : 0,
              s.pitch,
              s.roll,
              true,
              entry.pos.x,
              s.y,
              entry.pos.z,
              entry.yaw,
              elapsed,
            );
          } else {
            entry.rig.root.position.copy(entry.pos);
            entry.rig.root.rotation.y = entry.yaw;
            entry.rig.setColor(rs.color);
            entry.rig.setChatBubble(bubbleText);
            entry.rig.updateAnimation(rs.speed, rs.isJumping, rs.isSprinting, rs.emote, dt, 0);
          }
        }

        // Landmark discovery & region tracking
        for (const lm of WORLD_LANDMARKS) {
          if (!discoveredIds.has(lm.id)) {
            const dist = Math.hypot(localPos.x - lm.x, localPos.z - lm.z);
            if (dist <= lm.radius) {
              discoveredIds.add(lm.id);
              soundEngine.playDiscovery();
              onDiscoverRef.current(lm);
            }
          }
        }

        // Broadcast local explorer/rover position at ~20 Hz
        if (nowMs - lastSendAt >= 50) {
          lastSendAt = nowMs;
          const area = getExplorerRegionLabel(localPos.x, localPos.z);
          if (area !== currentAreaName) {
            currentAreaName = area;
            onAreaRef.current(area);
          }
          onSendRef.current({
            x: localPos.x,
            y: localPos.y,
            z: localPos.z,
            yaw: localYaw,
            speed: activeActorSpeed,
            isJumping: !activeActorGrounded,
            isSprinting: isBoostingOrSprinting,
            inVehicle,
            characterId: characterIdRef.current,
            emote: activeEmoteRef.current,
            areaName: area,
            discoveredCount: discoveredIds.size,
          });
        }

        // Throttled HUD updates (only emit changed values to keep React idle at 60 FPS)
        if (nowMs - lastHudEmitAt >= 95) {
          lastHudEmitAt = nowMs;
          if (Math.abs(stamina - lastEmittedStamina) >= 1) {
            lastEmittedStamina = stamina;
            onStaminaRef.current(stamina);
          }
          if (
            Math.abs(localPos.x - lastEmittedX) > 0.25 ||
            Math.abs(localPos.z - lastEmittedZ) > 0.25 ||
            Math.abs(localYaw - lastEmittedYaw) > 0.03
          ) {
            lastEmittedX = localPos.x;
            lastEmittedZ = localPos.z;
            lastEmittedYaw = localYaw;
            onCoordsRef.current({
              x: localPos.x,
              y: localPos.y,
              z: localPos.z,
              yaw: localYaw,
            });
          }
          const nearRoverNow =
            !inVehicle && Math.hypot(localPos.x - roverPos.x, localPos.z - roverPos.z) <= 7.2;
          const speedKmhNow = Math.round(activeActorSpeed * 3.6);
          const roverReadyNow = Boolean(localRoverRig);
          if (
            inVehicle !== lastEmittedInVehicle ||
            nearRoverNow !== lastEmittedNearRover ||
            speedKmhNow !== lastEmittedSpeedKmh ||
            headlightsOn !== lastEmittedLights ||
            roverReadyNow !== lastEmittedRoverReady ||
            Math.abs(roverPos.x - lastEmittedRoverX) > 1.2 ||
            Math.abs(roverPos.z - lastEmittedRoverZ) > 1.2
          ) {
            lastEmittedInVehicle = inVehicle;
            lastEmittedNearRover = nearRoverNow;
            lastEmittedSpeedKmh = speedKmhNow;
            lastEmittedLights = headlightsOn;
            lastEmittedRoverReady = roverReadyNow;
            lastEmittedRoverX = roverPos.x;
            lastEmittedRoverZ = roverPos.z;
            onVehicleStateRef.current({
              inVehicle,
              nearRover: nearRoverNow,
              speedKmh: speedKmhNow,
              headlightsOn,
              roverX: roverPos.x,
              roverZ: roverPos.z,
              roverReady: roverReadyNow,
            });
          }
        }
      } else {
        // Low scenic showcase sweep framing the campfire, parked Forestry Rover, and Treehouse glade
        const angle = elapsed * 0.14;
        const focusX = 458.5;
        const focusZ = 354.5;
        const radius = 20;
        const camX = focusX + Math.cos(angle) * radius;
        const camZ = focusZ + Math.sin(angle) * radius;
        const terrainH = dataset ? dataset.getHeightAt(camX, camZ) : 101;
        const camY = Math.max(terrainH + 4.8, 107.2 + Math.sin(elapsed * 0.35) * 1.1);

        camera.position.set(camX, camY, camZ);
        _camTarget.set(454.5, terrainH + 1.8, 353.5);
        camera.lookAt(_camTarget);
      }

      sky.mesh.position.copy(camera.position);
      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    (async () => {
      try {
        onLoadRef.current(5, 'Loading Terrain3D wilderness maps...', false);
        dataset = await Terrain3DDataset.load((pct, label) => {
          if (!disposed) onLoadRef.current(Math.round(pct * 0.6), label, false);
        });
        if (disposed) return;
        onDatasetReadyRef.current(dataset);

        onLoadRef.current(66, 'Compiling Terrain3D PBR materials...', false);
        const isHighQ = settingsRef.current.graphicsQuality === 'high';
        terrainWorld = await createTerrain3DWorld(dataset, renderer, isHighQ);
        if (disposed) return;
        scene.add(terrainWorld.group);

        onLoadRef.current(74, 'Planting ancient conifer & cedar groves...', false);
        forestProps = await createForestEnvironmentProps(dataset, renderer, isHighQ);
        if (disposed) return;
        scene.add(forestProps.group);

        onLoadRef.current(82, 'Importing treehouse, outpost, water mill & pine groves...', false);
        worldAssets = await createImportedWorldAssets(dataset, renderer, isHighQ);
        if (disposed) return;
        scene.add(worldAssets.group);

        onLoadRef.current(90, 'Preparing Forestry Rover 4x4 & character...', false);
        roverAssets = await loadForestryRoverAssets(renderer);
        if (disposed) return;
        // Place the Forestry Rover visibly in the starting clearing immediately on startup!
        ensureParkedRoverPlaced();

        try {
          await loadCharacterTemplate(characterIdRef.current, renderer);
        } catch (err) {
          console.error(`Failed to preload selected character '${characterIdRef.current}':`, err);
        }
        if (disposed) return;

        // Warm remaining playable characters in the background so multiplayer swaps stay instant
        void preloadAllCharacters(renderer);

        onLoadRef.current(96, 'Carving footpaths, campfires & woodland light...', false);
        trailVisuals = createTrailVisuals(dataset, renderer, isHighQ);
        scene.add(trailVisuals.group);

        sunbeams = createVolumetricSunbeams(dataset, isHighQ);
        scene.add(sunbeams.group);
        dustMotes = createForestDustMotes(dataset, isHighQ);
        scene.add(dustMotes.points);

        if (!isSoftwareGl) {
          renderer.compile(scene, camera);
        }

        onLoadRef.current(100, 'Ready', true);
        if (!disposed) {
          if (isSoftwareGl) afterDraw(tick);
          else frameId = requestAnimationFrame(tick);
        }
      } catch (err) {
        console.error('Failed to initialize Forest Race open world:', err);
      }
    })();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      soundEngine.updateEngineSound(0, 0, false, false);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      onDatasetReadyRef.current(null);
      localRig?.dispose();
      localRoverRig?.dispose();
      roverAssets?.dispose();
      remoteRigs.forEach((e) => {
        e.rig.dispose();
        e.roverRig?.dispose();
      });
      remoteRigs.clear();
      dustMotes?.dispose();
      sunbeams?.dispose();
      trailVisuals?.dispose();
      worldAssets?.dispose();
      forestProps?.dispose();
      terrainWorld?.dispose();
      dataset?.dispose();
      sky.mesh.geometry.dispose();
      (sky.mesh.material as THREE.Material).dispose();
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={mountRef} className="fixed inset-0 w-full h-full z-0" />;
};
