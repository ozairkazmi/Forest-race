import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Check,
  Footprints,
  Play,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import {
  CHARACTER_ROSTER,
  CharacterDefinition,
  CharacterId,
  getCharacterDefinition,
} from '../shared/worldTypes';
import {
  CharacterModelTemplate,
  PlayableCharacterRig,
  createPlayableCharacterRig,
  loadCharacterTemplate,
} from '../game/characterAssets';

interface CharacterSelectionRoomProps {
  initialCharacterId: CharacterId;
  graphicsQuality: 'high' | 'medium';
  onConfirm: (characterId: CharacterId) => void;
  onCancel: () => void;
  cancelLabel?: string;
}

type PreviewAnimMode = 'idle' | 'walk' | 'run';

interface PedestalPlacement {
  def: CharacterDefinition;
  x: number;
  z: number;
  facingYaw: number;
  angle: number;
}

const SANCTUARY_RADIUS = 13.6;
const PEDESTAL_RING_RADIUS = 8.4;
const PEDESTAL_TOP_Y = 0.44;
const PEDESTAL_COLLIDE_RADIUS = 1.65;
const INTERACT_DISTANCE = 4.6;

function buildPedestalPlacements(): PedestalPlacement[] {
  const count = CHARACTER_ROSTER.length;
  const startDeg = -70;
  const endDeg = 70;
  return CHARACTER_ROSTER.map((def, i) => {
    const t = count > 1 ? i / (count - 1) : 0.5;
    const deg = startDeg + t * (endDeg - startDeg);
    const rad = (deg * Math.PI) / 180;
    const x = Math.sin(rad) * PEDESTAL_RING_RADIUS;
    const z = -Math.cos(rad) * PEDESTAL_RING_RADIUS;
    // Face inward toward the center walkway (0, 0)
    const facingYaw = Math.atan2(-x, -z);
    return { def, x, z, facingYaw, angle: rad };
  });
}

function createFloorStoneTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#212b24';
  ctx.fillRect(0, 0, 512, 512);

  // Mossy radial flagstones
  ctx.strokeStyle = '#141d17';
  ctx.lineWidth = 4;
  for (let r = 36; r < 256; r += 36) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();

    const segs = Math.max(8, Math.round(r / 12));
    for (let s = 0; s < segs; s++) {
      const ang = (s / segs) * Math.PI * 2 + (r * 0.013);
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(ang) * (r - 36), 256 + Math.sin(ang) * (r - 36));
      ctx.lineTo(256 + Math.cos(ang) * r, 256 + Math.sin(ang) * r);
      ctx.stroke();
    }
  }

  // Subtle moss speckles & stone grain
  let seed = 88121;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const isMoss = rand() < 0.28;
    const alpha = 0.06 + rand() * 0.14;
    ctx.fillStyle = isMoss
      ? `rgba(54, 102, 62, ${alpha})`
      : `rgba(180, 196, 184, ${alpha * 0.55})`;
    const sz = 1 + rand() * 3.5;
    ctx.fillRect(x, y, sz, sz);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createNamePlaqueSprite(name: string, role: string, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 88;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(9, 18, 13, 0.88)';
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(10, 10, 300, 68, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '700 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name, 160, 36);

  ctx.fillStyle = accentColor;
  ctx.font = '600 15px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(role, 160, 61);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: true,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(2.35, 0.65, 1);
  return sprite;
}

export const CharacterSelectionRoom: React.FC<CharacterSelectionRoomProps> = ({
  initialCharacterId,
  graphicsQuality,
  onConfirm,
  onCancel,
  cancelLabel = 'Back to Menu',
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const placements = useMemo(() => buildPedestalPlacements(), []);

  const [loadCount, setLoadCount] = useState(0);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [nearbyId, setNearbyId] = useState<CharacterId | null>(null);
  const [previewId, setPreviewId] = useState<CharacterId | null>(null);
  const [animMode, setAnimMode] = useState<PreviewAnimMode>('idle');
  const [activeWalkerId, setActiveWalkerId] = useState<CharacterId>(initialCharacterId);

  const previewIdRef = useRef<CharacterId | null>(null);
  const animModeRef = useRef<PreviewAnimMode>('idle');
  const nearbyIdRef = useRef<CharacterId | null>(null);
  const walkerIdRef = useRef<CharacterId>(initialCharacterId);
  const focusRequestRef = useRef<CharacterId | null>(null);
  const onConfirmRef = useRef(onConfirm);

  previewIdRef.current = previewId;
  animModeRef.current = animMode;
  walkerIdRef.current = activeWalkerId;
  onConfirmRef.current = onConfirm;

  const previewDef = previewId ? getCharacterDefinition(previewId) : null;
  const nearbyDef = nearbyId ? getCharacterDefinition(nearbyId) : null;
  const allLoaded = loadCount >= CHARACTER_ROSTER.length;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let disposed = false;
    let frameId = 0;

    const isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const highQ = graphicsQuality === 'high';
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, highQ ? 1.5 : 1.15),
    );
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => e.preventDefault();
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1612);
    scene.fog = new THREE.FogExp2(0x0d1b15, 0.026);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    // Sylvan Sanctuary Lighting
    const hemi = new THREE.HemisphereLight(0xa3d4c2, 0x1b2b1d, 1.05);
    scene.add(hemi);

    const keySun = new THREE.DirectionalLight(0xffe7c2, 2.0);
    keySun.position.set(10, 18, 12);
    keySun.castShadow = !isSoftwareGl;
    keySun.shadow.mapSize.set(1024, 1024);
    keySun.shadow.camera.near = 2;
    keySun.shadow.camera.far = 48;
    const sd = 15;
    keySun.shadow.camera.left = -sd;
    keySun.shadow.camera.right = sd;
    keySun.shadow.camera.top = sd;
    keySun.shadow.camera.bottom = -sd;
    keySun.shadow.bias = -0.0004;
    keySun.shadow.normalBias = 0.025;
    scene.add(keySun);

    const rimLight = new THREE.DirectionalLight(0x6dd3c8, 0.9);
    rimLight.position.set(-12, 9, -14);
    scene.add(rimLight);

    // Warm sanctuary hearth light for the central courtyard
    const centerLight = new THREE.PointLight(0xffcf87, 38, 22, 1.6);
    centerLight.position.set(0, 6.2, -1.5);
    scene.add(centerLight);

    // Soft spotlight that tracks whichever character is hovered/focused for dramatic hero framing
    const focusSpot = new THREE.SpotLight(0xfff1d6, 55, 16, Math.PI * 0.28, 0.65, 1.4);
    focusSpot.position.set(0, 5.5, 0);
    scene.add(focusSpot);
    scene.add(focusSpot.target);

    const camera = new THREE.PerspectiveCamera(
      52,
      container.clientWidth / Math.max(1, container.clientHeight),
      0.15,
      120,
    );
    camera.position.set(0, 4.4, 7.6);

    const localDisposables: { dispose: () => void }[] = [];
    const track = <T extends { dispose: () => void }>(d: T): T => {
      localDisposables.push(d);
      return d;
    };

    // --- Architectural Sylvan Sanctuary Hall ---
    const floorTex = track(createFloorStoneTexture());
    const floorGeo = track(new THREE.CircleGeometry(SANCTUARY_RADIUS, 64));
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = track(
      new THREE.MeshStandardMaterial({
        map: floorTex,
        roughness: 0.86,
        metalness: 0.06,
      }),
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    // Ground extension outside sanctuary so horizon feels natural
    const outerGeo = track(new THREE.CircleGeometry(65, 32));
    outerGeo.rotateX(-Math.PI / 2);
    const outerMat = track(
      new THREE.MeshStandardMaterial({ color: 0x0e1c14, roughness: 0.96, metalness: 0 }),
    );
    const outerFloor = new THREE.Mesh(outerGeo, outerMat);
    outerFloor.position.y = -0.08;
    scene.add(outerFloor);

    // Central brass & moss compass inlay ring
    const inlayGeo = track(new THREE.RingGeometry(2.15, 2.38, 48));
    inlayGeo.rotateX(-Math.PI / 2);
    const inlayMat = track(
      new THREE.MeshStandardMaterial({
        color: 0x8fb89d,
        emissive: 0x164a36,
        emissiveIntensity: 0.5,
        roughness: 0.45,
        metalness: 0.55,
      }),
    );
    const inlay = new THREE.Mesh(inlayGeo, inlayMat);
    inlay.position.y = 0.015;
    scene.add(inlay);

    // Stone border ring + carved timber columns & glowing lanterns framing the hall
    const curbstonesGeo = track(new THREE.TorusGeometry(SANCTUARY_RADIUS - 0.15, 0.34, 10, 64));
    curbstonesGeo.rotateX(Math.PI / 2);
    const stoneMat = track(
      new THREE.MeshStandardMaterial({ color: 0x2c3830, roughness: 0.88, metalness: 0.05 }),
    );
    const curb = new THREE.Mesh(curbstonesGeo, stoneMat);
    curb.position.y = 0.14;
    curb.receiveShadow = true;
    scene.add(curb);

    const pillarGeo = track(new THREE.CylinderGeometry(0.28, 0.38, 6.2, 10));
    const pillarMat = track(
      new THREE.MeshStandardMaterial({ color: 0x38281c, roughness: 0.9, metalness: 0.04 }),
    );
    const capGeo = track(new THREE.BoxGeometry(1.15, 0.35, 1.15));
    const lanternGeo = track(new THREE.OctahedronGeometry(0.22, 0));
    const lanternMat = track(
      new THREE.MeshStandardMaterial({
        color: 0xffe4ad,
        emissive: 0xffb347,
        emissiveIntensity: 2.2,
        roughness: 0.2,
      }),
    );
    const beamGeo = track(new THREE.BoxGeometry(0.32, 0.42, 4.4));

    const pillarCount = 12;
    for (let i = 0; i < pillarCount; i++) {
      const a = (i / pillarCount) * Math.PI * 2;
      const px = Math.sin(a) * (SANCTUARY_RADIUS - 0.4);
      const pz = -Math.cos(a) * (SANCTUARY_RADIUS - 0.4);

      const pillar = new THREE.Mesh(pillarGeo, pillarMat);
      pillar.position.set(px, 3.1, pz);
      pillar.castShadow = !isSoftwareGl;
      pillar.receiveShadow = true;
      scene.add(pillar);

      const base = new THREE.Mesh(capGeo, stoneMat);
      base.position.set(px, 0.18, pz);
      base.receiveShadow = true;
      scene.add(base);

      // Hang a warm lantern inward on alternating pillars
      if (i % 2 === 0) {
        const lantern = new THREE.Mesh(lanternGeo, lanternMat);
        lantern.position.set(
          Math.sin(a) * (SANCTUARY_RADIUS - 1.25),
          4.45,
          -Math.cos(a) * (SANCTUARY_RADIUS - 1.25),
        );
        scene.add(lantern);
      }

      // Upper wooden pergola lintel beams
      const nextA = ((i + 1) / pillarCount) * Math.PI * 2;
      const mx = (px + Math.sin(nextA) * (SANCTUARY_RADIUS - 0.4)) * 0.5;
      const mz = (pz - Math.cos(nextA) * (SANCTUARY_RADIUS - 0.4)) * 0.5;
      const beam = new THREE.Mesh(beamGeo, pillarMat);
      beam.position.set(mx, 6.2, mz);
      beam.rotation.y = a + Math.PI / pillarCount + Math.PI / 2;
      beam.scale.z = 1.68;
      scene.add(beam);
    }

    // Surrounding woodland silhouette pines framing the sanctuary horizon
    const pineTrunkGeo = track(new THREE.CylinderGeometry(0.18, 0.34, 5.5, 6));
    const pineTrunkMat = track(
      new THREE.MeshStandardMaterial({ color: 0x2a1f16, roughness: 0.95 }),
    );
    const pineCrownGeo = track(new THREE.ConeGeometry(2.1, 6.8, 7));
    const pineCrownMat = track(
      new THREE.MeshStandardMaterial({ color: 0x173524, roughness: 0.92 }),
    );
    const pineCount = 26;
    const pineTrunks = new THREE.InstancedMesh(pineTrunkGeo, pineTrunkMat, pineCount);
    const pineCrowns = new THREE.InstancedMesh(pineCrownGeo, pineCrownMat, pineCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < pineCount; i++) {
      const a = (i / pineCount) * Math.PI * 2 + (i % 3) * 0.08;
      const r = SANCTUARY_RADIUS + 4.5 + (i % 4) * 3.8;
      const sc = 0.85 + ((i * 37) % 10) * 0.06;
      dummy.position.set(Math.sin(a) * r, 2.7 * sc, -Math.cos(a) * r);
      dummy.rotation.set(0, a, 0);
      dummy.scale.setScalar(sc);
      dummy.updateMatrix();
      pineTrunks.setMatrixAt(i, dummy.matrix);

      dummy.position.set(Math.sin(a) * r, 7.6 * sc, -Math.cos(a) * r);
      dummy.scale.set(sc, sc * 1.15, sc);
      dummy.updateMatrix();
      pineCrowns.setMatrixAt(i, dummy.matrix);
    }
    pineTrunks.instanceMatrix.needsUpdate = true;
    pineCrowns.instanceMatrix.needsUpdate = true;
    scene.add(pineTrunks, pineCrowns);

    // Floating golden woodland motes inside the sanctuary
    const moteCount = highQ ? 120 : 60;
    const motePos = new Float32Array(moteCount * 3);
    const motePhase = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (SANCTUARY_RADIUS - 1.5);
      motePos[i * 3] = Math.sin(a) * r;
      motePos[i * 3 + 1] = 0.8 + Math.random() * 5.2;
      motePos[i * 3 + 2] = -Math.cos(a) * r;
      motePhase[i] = Math.random() * Math.PI * 2;
    }
    const moteGeo = track(new THREE.BufferGeometry());
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
    moteGeo.setAttribute('aPhase', new THREE.BufferAttribute(motePhase, 1));
    const uMoteTime = { value: 0 };
    const moteMat = track(
      new THREE.ShaderMaterial({
        uniforms: { uTime: uMoteTime },
        vertexShader: `
          attribute float aPhase;
          uniform float uTime;
          varying float vAlpha;
          void main() {
            vec3 p = position;
            p.y += sin(uTime * 0.8 + aPhase) * 0.35;
            p.x += cos(uTime * 0.55 + aPhase) * 0.25;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            vAlpha = 0.35 + 0.35 * sin(uTime * 1.9 + aPhase);
            gl_PointSize = clamp(90.0 / max(-mv.z, 1.0), 2.0, 6.0);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          varying float vAlpha;
          void main() {
            float d = length(gl_PointCoord - vec2(0.5));
            gl_FragColor = vec4(1.0, 0.88, 0.58, smoothstep(0.5, 0.05, d) * vAlpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    );
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // --- 6 Individual Character Display Pedestals ---
    const pedBaseGeo = track(new THREE.CylinderGeometry(1.55, 1.75, 0.22, 24));
    const pedTopGeo = track(new THREE.CylinderGeometry(1.22, 1.32, 0.24, 24));
    const pedRingGeo = track(new THREE.RingGeometry(1.26, 1.44, 32));
    pedRingGeo.rotateX(-Math.PI / 2);
    const hitGeo = track(new THREE.CylinderGeometry(1.35, 1.35, 2.75, 10));
    const hitMat = track(
      new THREE.MeshBasicMaterial({ visible: false }),
    );
    const lightConeGeo = track(new THREE.CylinderGeometry(0.55, 1.9, 6.2, 16, 1, true));

    const pedestalRigs = new Map<CharacterId, PlayableCharacterRig>();
    const pedestalGlowMats = new Map<CharacterId, THREE.MeshBasicMaterial>();
    const pedestalConeMats = new Map<CharacterId, THREE.MeshBasicMaterial>();
    const pickTargets: THREE.Mesh[] = [];
    const templates = new Map<CharacterId, CharacterModelTemplate>();

    placements.forEach((p) => {
      const group = new THREE.Group();
      group.position.set(p.x, 0, p.z);
      scene.add(group);

      const baseMat = track(
        new THREE.MeshStandardMaterial({
          color: 0x26322b,
          roughness: 0.84,
          metalness: 0.08,
        }),
      );
      const base = new THREE.Mesh(pedBaseGeo, baseMat);
      base.position.y = 0.11;
      base.receiveShadow = true;
      base.castShadow = !isSoftwareGl;
      group.add(base);

      const topMat = track(
        new THREE.MeshStandardMaterial({
          color: new THREE.Color(p.def.pedestalColor),
          roughness: 0.62,
          metalness: 0.18,
        }),
      );
      const top = new THREE.Mesh(pedTopGeo, topMat);
      top.position.y = 0.32;
      top.receiveShadow = true;
      top.castShadow = !isSoftwareGl;
      group.add(top);

      // Glowing rune ring highlighting selected / nearby pedestal
      const glowMat = track(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(p.def.accentColor),
          transparent: true,
          opacity: 0.4,
          side: THREE.DoubleSide,
        }),
      );
      const ring = new THREE.Mesh(pedRingGeo, glowMat);
      ring.position.y = 0.23;
      group.add(ring);
      pedestalGlowMats.set(p.def.id, glowMat);

      // Soft vertical showcase light cone above each pedestal
      const coneMat = track(
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(p.def.accentColor),
          transparent: true,
          opacity: 0.045,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        }),
      );
      const cone = new THREE.Mesh(lightConeGeo, coneMat);
      cone.position.y = 3.54;
      group.add(cone);
      pedestalConeMats.set(p.def.id, coneMat);

      // Floating plaque above each character
      const plaque = createNamePlaqueSprite(p.def.name, p.def.role, p.def.accentColor);
      plaque.position.set(0, PEDESTAL_TOP_Y + p.def.targetHeight + 0.62, 0);
      const pm = plaque.material as THREE.SpriteMaterial;
      track(pm);
      if (pm.map) track(pm.map);
      group.add(plaque);

      // Invisible click target cylinder for direct click-to-inspect
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.y = PEDESTAL_TOP_Y + 1.25;
      hitMesh.userData = { characterId: p.def.id };
      group.add(hitMesh);
      pickTargets.push(hitMesh);
    });

    // --- Walkable Player Avatar Controller inside the Character Room ---
    let walkerRig: PlayableCharacterRig | null = null;
    let walkerRigId: CharacterId | null = null;
    const playerPos = new THREE.Vector3(0, 0, 2.2);
    let playerYaw = Math.PI; // Face toward the semicircular gallery (-Z)
    let playerSpeed = 0;

    let camOrbitYaw = 0;
    let camOrbitPitch = 0.19;
    let previewOrbitYaw = 0;
    let isDragging = false;
    let dragMoved = false;
    let downX = 0;
    let downY = 0;
    let lastX = 0;
    let lastY = 0;

    const keys: Record<string, boolean> = {};
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      keys[e.code] = true;
      if (e.code === 'KeyE' && !e.repeat) {
        if (previewIdRef.current) {
          onConfirmRef.current(previewIdRef.current);
        } else if (nearbyIdRef.current) {
          setPreviewId(nearbyIdRef.current);
          setAnimMode('idle');
          previewOrbitYaw = 0;
        }
      } else if (e.code === 'Escape' && !e.repeat && previewIdRef.current) {
        setPreviewId(null);
        setAnimMode('idle');
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keys[e.code] = false;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.target !== renderer.domElement) return;
      isDragging = true;
      dragMoved = false;
      downX = lastX = e.clientX;
      downY = lastY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) dragMoved = true;

      if (previewIdRef.current) {
        previewOrbitYaw -= dx * 0.008;
      } else {
        camOrbitYaw -= dx * 0.006;
        camOrbitPitch = THREE.MathUtils.clamp(camOrbitPitch + dy * 0.0045, 0.06, 0.65);
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (isDragging && !dragMoved && e.target === renderer.domElement) {
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(pickTargets, false);
        if (hits.length > 0) {
          const hitId = hits[0].object.userData.characterId as CharacterId | undefined;
          if (hitId) {
            previewOrbitYaw = 0;
            setPreviewId(hitId);
            setActiveWalkerId(hitId);
            setAnimMode('idle');
          }
        }
      }
      isDragging = false;
    };

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('resize', onResize);

    // Load all 6 real 3D character models onto their pedestals
    let loadedTotal = 0;
    CHARACTER_ROSTER.forEach((def) => {
      const placement = placements.find((pl) => pl.def.id === def.id)!;
      loadCharacterTemplate(def.id, renderer)
        .then((tpl) => {
          if (disposed) return;
          templates.set(def.id, tpl);
          const rig = createPlayableCharacterRig(tpl, {
            name: def.name,
            accentColor: def.accentColor,
            showNameTag: false,
            highQuality: highQ,
            enableShadowProxy: !isSoftwareGl,
            enableChat: false,
          });
          rig.root.position.set(placement.x, PEDESTAL_TOP_Y, placement.z);
          rig.root.rotation.y = placement.facingYaw;
          scene.add(rig.root);
          pedestalRigs.set(def.id, rig);
        })
        .catch((err) => {
          console.error(`Failed to load character '${def.id}':`, err);
          if (!disposed) {
            setLoadErrors((prev) => [...prev, def.name]);
          }
        })
        .finally(() => {
          loadedTotal++;
          if (!disposed) setLoadCount(loadedTotal);
        });
    });

    const clock = new THREE.Clock();
    const camGoal = new THREE.Vector3();
    const camLook = new THREE.Vector3();

    function syncWalkerRig() {
      const desiredId = walkerIdRef.current;
      const tpl = templates.get(desiredId);
      if (!tpl) return;
      if (walkerRig && walkerRigId === desiredId) return;
      if (walkerRig) {
        scene.remove(walkerRig.root);
        walkerRig.dispose();
      }
      walkerRig = createPlayableCharacterRig(tpl, {
        name: tpl.def.name,
        accentColor: tpl.def.accentColor,
        showNameTag: false,
        highQuality: highQ,
        enableShadowProxy: !isSoftwareGl,
        enableChat: false,
      });
      walkerRig.root.position.copy(playerPos);
      walkerRig.root.rotation.y = playerYaw;
      scene.add(walkerRig.root);
      walkerRigId = desiredId;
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
      const dt = Math.min(clock.getDelta(), 0.05);
      const elapsed = clock.elapsedTime;
      uMoteTime.value = elapsed;

      syncWalkerRig();

      // Handle quick-jump focus request from bottom gallery strip
      if (focusRequestRef.current) {
        const targetId = focusRequestRef.current;
        focusRequestRef.current = null;
        previewOrbitYaw = 0;
        const pl = placements.find((x) => x.def.id === targetId);
        if (pl) {
          // Move player smoothly in front of that pedestal
          playerPos.set(pl.x + Math.sin(pl.facingYaw) * 3.1, 0, pl.z + Math.cos(pl.facingYaw) * 3.1);
          playerYaw = pl.facingYaw + Math.PI;
          playerSpeed = 0;
        }
      }

      const activePreviewId = previewIdRef.current;
      const canWalk = !activePreviewId;

      // Walkable movement around the sanctuary
      let forward = 0;
      let turn = 0;
      if (canWalk) {
        if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
        if (keys['KeyS'] || keys['ArrowDown']) forward -= 0.75;
        if (keys['KeyA'] || keys['ArrowLeft']) turn += 1;
        if (keys['KeyD'] || keys['ArrowRight']) turn -= 1;
      }

      const sprinting = canWalk && Boolean(keys['ShiftLeft'] || keys['ShiftRight']) && forward > 0.1;
      const maxSpd = sprinting ? 9.5 : 5.4;
      const targetSpd = forward * maxSpd;
      playerSpeed = THREE.MathUtils.damp(playerSpeed, targetSpd, 10, dt);
      if (Math.abs(playerSpeed) < 0.03) playerSpeed = 0;

      if (Math.abs(turn) > 0.02) {
        playerYaw += turn * 2.7 * dt;
        if (!isDragging) camOrbitYaw = THREE.MathUtils.damp(camOrbitYaw, 0, 1.8, dt);
      }

      if (Math.abs(playerSpeed) > 0.01) {
        playerPos.x += Math.sin(playerYaw) * playerSpeed * dt;
        playerPos.z += Math.cos(playerYaw) * playerSpeed * dt;

        // Keep player inside the stone sanctuary ring
        const r = Math.hypot(playerPos.x, playerPos.z);
        const maxR = SANCTUARY_RADIUS - 1.35;
        if (r > maxR) {
          playerPos.x = (playerPos.x / r) * maxR;
          playerPos.z = (playerPos.z / r) * maxR;
        }

        // Push outside pedestals
        for (const pl of placements) {
          const dx = playerPos.x - pl.x;
          const dz = playerPos.z - pl.z;
          const d = Math.hypot(dx, dz);
          if (d < PEDESTAL_COLLIDE_RADIUS && d > 1e-4) {
            playerPos.x = pl.x + (dx / d) * PEDESTAL_COLLIDE_RADIUS;
            playerPos.z = pl.z + (dz / d) * PEDESTAL_COLLIDE_RADIUS;
          }
        }
      }

      if (walkerRig) {
        walkerRig.root.visible = !activePreviewId;
        walkerRig.root.position.copy(playerPos);
        walkerRig.root.rotation.y = playerYaw;
        walkerRig.updateAnimation(
          Math.abs(playerSpeed),
          false,
          sprinting,
          'none',
          dt,
          -turn * 0.05 * Math.min(1, Math.abs(playerSpeed) / 5),
        );
      }

      // Detect nearest pedestal for "Select Character" interaction prompt
      let closestId: CharacterId | null = null;
      let closestDist = INTERACT_DISTANCE;
      for (const pl of placements) {
        const d = Math.hypot(playerPos.x - pl.x, playerPos.z - pl.z);
        if (d < closestDist) {
          closestDist = d;
          closestId = pl.def.id;
        }
      }
      if (closestId !== nearbyIdRef.current) {
        nearbyIdRef.current = closestId;
        setNearbyId(closestId);
      }

      // Animate all 6 showcase characters + glow rings
      const highlightedId = activePreviewId ?? closestId;
      for (const pl of placements) {
        const rig = pedestalRigs.get(pl.def.id);
        const isFocused = pl.def.id === highlightedId;
        if (rig) {
          if (pl.def.id === activePreviewId) {
            rig.root.rotation.y = pl.facingYaw + previewOrbitYaw;
            const mode = animModeRef.current;
            const previewSpeed = mode === 'run' ? 21 : mode === 'walk' ? 10.5 : 0;
            rig.updateAnimation(previewSpeed, false, mode === 'run', 'none', dt, 0);
          } else {
            // Gentle showcase facing with subtle idle breathing
            const targetYaw = pl.facingYaw + (isFocused ? Math.sin(elapsed * 0.8) * 0.14 : 0);
            rig.root.rotation.y = THREE.MathUtils.damp(rig.root.rotation.y, targetYaw, 5, dt);
            rig.updateAnimation(0, false, false, 'none', dt, 0);
          }
        }

        const glowMat = pedestalGlowMats.get(pl.def.id);
        if (glowMat) {
          const targetOp = isFocused ? 0.95 : pl.def.id === walkerIdRef.current ? 0.62 : 0.28;
          glowMat.opacity = THREE.MathUtils.damp(glowMat.opacity, targetOp, 8, dt);
        }
        const coneMat = pedestalConeMats.get(pl.def.id);
        if (coneMat) {
          const targetOp = isFocused ? 0.14 : 0.04;
          coneMat.opacity = THREE.MathUtils.damp(coneMat.opacity, targetOp, 8, dt);
        }
      }

      // Smoothly move camera: either hero preview framing OR walkable follow cam
      if (activePreviewId) {
        const pl = placements.find((x) => x.def.id === activePreviewId)!;
        const focusHeight = pl.def.targetHeight;
        // Shift camera slightly right so character frames cleanly beside the right-side card
        const viewAngle = pl.facingYaw;
        const rightX = Math.cos(viewAngle) * 0.55;
        const rightZ = -Math.sin(viewAngle) * 0.55;
        const camDist = 3.55 + focusHeight * 0.48;
        camGoal.set(
          pl.x + Math.sin(viewAngle) * camDist + rightX,
          PEDESTAL_TOP_Y + focusHeight * 0.62,
          pl.z + Math.cos(viewAngle) * camDist + rightZ,
        );
        camLook.set(
          pl.x + rightX * 0.55,
          PEDESTAL_TOP_Y + focusHeight * 0.52,
          pl.z + rightZ * 0.55,
        );

        focusSpot.position.set(
          pl.x + Math.sin(viewAngle) * 2.4,
          5.6,
          pl.z + Math.cos(viewAngle) * 2.4,
        );
        focusSpot.target.position.set(pl.x, PEDESTAL_TOP_Y + focusHeight * 0.5, pl.z);
        focusSpot.intensity = THREE.MathUtils.damp(focusSpot.intensity, 65, 6, dt);
      } else {
        const followDist = 5.4;
        const yaw = playerYaw + camOrbitYaw;
        camGoal.set(
          playerPos.x - Math.sin(yaw) * Math.cos(camOrbitPitch) * followDist,
          1.85 + Math.sin(camOrbitPitch) * followDist,
          playerPos.z - Math.cos(yaw) * Math.cos(camOrbitPitch) * followDist,
        );
        const cr = Math.hypot(camGoal.x, camGoal.z);
        if (cr > SANCTUARY_RADIUS - 0.8) {
          camGoal.x = (camGoal.x / cr) * (SANCTUARY_RADIUS - 0.8);
          camGoal.z = (camGoal.z / cr) * (SANCTUARY_RADIUS - 0.8);
        }
        camLook.set(
          playerPos.x + Math.sin(playerYaw) * 1.4,
          1.35,
          playerPos.z + Math.cos(playerYaw) * 1.4,
        );

        if (closestId) {
          const pl = placements.find((x) => x.def.id === closestId)!;
          focusSpot.position.set(pl.x * 0.72, 5.5, pl.z * 0.72);
          focusSpot.target.position.set(pl.x, PEDESTAL_TOP_Y + pl.def.targetHeight * 0.5, pl.z);
          focusSpot.intensity = THREE.MathUtils.damp(focusSpot.intensity, 34, 5, dt);
        } else {
          focusSpot.intensity = THREE.MathUtils.damp(focusSpot.intensity, 8, 5, dt);
        }
      }

      camera.position.lerp(camGoal, Math.min(1, dt * 6.5));
      camera.lookAt(camLook);

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) afterDraw(tick);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);

      walkerRig?.dispose();
      pedestalRigs.forEach((rig) => rig.dispose());
      pedestalRigs.clear();
      localDisposables.forEach((d) => d.dispose());
      envTex.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [graphicsQuality, placements]);

  const handleQuickSelect = (id: CharacterId) => {
    focusRequestRef.current = id;
    setActiveWalkerId(id);
    setPreviewId(id);
    setAnimMode('idle');
  };

  return (
    <div className="fixed inset-0 z-30 bg-[#0b1612] overflow-hidden select-none">
      <div ref={mountRef} className="w-full h-full" />

      {/* Top Bar */}
      <div className="pointer-events-none fixed top-0 left-0 right-0 p-4 sm:p-5 flex items-start justify-between gap-4">
        <div className="pointer-events-auto flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-2 rounded-xl bg-[#09120d]/90 hover:bg-[#14251c] border border-white/15 text-xs font-semibold text-slate-200 flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-emerald-400" />
            <span>{cancelLabel}</span>
          </button>

          <div className="hidden sm:block rounded-xl bg-[#09120d]/85 border border-white/15 px-4 py-2">
            <h1 className="font-display font-bold text-sm text-white leading-none">
              Character Sanctuary
            </h1>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Walk around to inspect all 6 explorers, or click any pedestal
            </p>
          </div>
        </div>

        {!allLoaded && (
          <div className="rounded-xl bg-[#09120d]/90 border border-emerald-500/30 px-4 py-2 text-xs font-semibold text-emerald-300">
            Loading characters ({loadCount}/{CHARACTER_ROSTER.length})...
          </div>
        )}
      </div>

      {/* Load error notice (only shown if a model actually fails) */}
      {loadErrors.length > 0 && (
        <div className="fixed top-20 left-5 rounded-xl bg-rose-950/90 border border-rose-500/40 px-4 py-2 text-xs text-rose-200">
          Failed to load: {loadErrors.join(', ')}
        </div>
      )}

      {/* Right-Side Character Preview & Confirmation Panel */}
      {previewDef && (
        <div className="fixed right-4 sm:right-6 top-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] max-w-sm rounded-2xl bg-[#09120d]/94 border border-white/15 shadow-2xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div
                className="text-xs font-semibold"
                style={{ color: previewDef.accentColor }}
              >
                {previewDef.role}
              </div>
              <h2 className="font-display text-2xl font-extrabold text-white mt-0.5">
                {previewDef.name}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setPreviewId(null);
                setAnimMode('idle');
              }}
              aria-label="Close character preview"
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            {previewDef.description}
          </p>

          {/* Animation Preview Toggle */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold text-slate-400">
              Preview Motion · Drag character to rotate
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(['idle', 'walk', 'run'] as PreviewAnimMode[]).map((mode) => {
                const active = animMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setAnimMode(mode)}
                    className={`py-2 px-3 rounded-lg border text-xs font-semibold capitalize flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/15 border-white/40 text-white'
                        : 'bg-[#0d1912] border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {mode === 'idle' ? (
                      <Sparkles className="w-3.5 h-3.5" />
                    ) : (
                      <Footprints className="w-3.5 h-3.5" />
                    )}
                    <span>{mode}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Primary Confirmation Button */}
          <div className="space-y-2.5 pt-1">
            <button
              type="button"
              onClick={() => onConfirm(previewDef.id)}
              className="w-full py-3.5 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-extrabold text-sm tracking-wide flex items-center justify-center gap-2 transition-colors shadow-lg cursor-pointer"
            >
              <Play className="w-4 h-4 fill-slate-950" />
              <span>PLAY AS THIS CHARACTER</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setPreviewId(null);
                setAnimMode('idle');
              }}
              className="w-full py-2 px-4 rounded-xl bg-[#101e16] hover:bg-[#172c20] border border-white/10 text-xs font-semibold text-slate-300 cursor-pointer"
            >
              Keep Walking Around
            </button>
          </div>
        </div>
      )}

      {/* Bottom Interaction Prompt + Compact Quick-Select Character Strip */}
      <div className="pointer-events-none fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2.5 max-w-[calc(100vw-2rem)]">
        {!previewDef && nearbyDef && (
          <button
            type="button"
            onClick={() => {
              setPreviewId(nearbyDef.id);
              setActiveWalkerId(nearbyDef.id);
              setAnimMode('idle');
            }}
            className="pointer-events-auto px-5 py-2.5 rounded-xl bg-[#09120d]/95 hover:bg-[#13261c] border border-emerald-400/55 text-white text-xs font-bold flex items-center gap-2.5 shadow-2xl transition-colors cursor-pointer"
          >
            <UserCheck className="w-4 h-4 text-emerald-400" />
            <span>Select Character — {nearbyDef.name} (E)</span>
          </button>
        )}

        <div className="pointer-events-auto flex items-center gap-1.5 overflow-x-auto max-w-full rounded-xl bg-[#09120d]/88 border border-white/15 p-1.5 shadow-xl">
          {CHARACTER_ROSTER.map((c) => {
            const isActive = (previewId ?? activeWalkerId) === c.id;
            const isSaved = initialCharacterId === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleQuickSelect(c.id)}
                className={`px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-white/15 border-white/40 text-white'
                    : 'bg-transparent border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: c.accentColor }}
                />
                <span>{c.name}</span>
                {isSaved && <Check className="w-3 h-3 text-emerald-400" />}
              </button>
            );
          })}
        </div>

        {!previewDef && (
          <div className="hidden md:block text-[11px] text-slate-300 bg-[#09120d]/72 border border-white/10 rounded-lg px-3 py-1">
            WASD Walk · Shift Sprint · Drag to Look · Click Character or Press E to Inspect
          </div>
        )}
      </div>
    </div>
  );
};
