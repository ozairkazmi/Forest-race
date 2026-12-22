import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

export const ROVER_SCALE = 4.4;
export const ROVER_LENGTH = 4.38;
export const ROVER_WIDTH = 2.18;
export const ROVER_WHEELBASE_HALF = 1.48;
export const ROVER_TRACK_HALF = 0.88;

export interface ForestryRoverAssets {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localOffset: THREE.Vector3; // applied after -PI/2 Y rotation & scale
  shadowGeo: THREE.BufferGeometry;
  shadowProxyMat: THREE.MeshBasicMaterial;
  contactShadowTex: THREE.CanvasTexture;
  contactShadowGeo: THREE.PlaneGeometry;
  headlightGlowGeo: THREE.CircleGeometry;
  taillightGeo: THREE.BoxGeometry;
  dustGeo: THREE.IcosahedronGeometry;
  dispose: () => void;
}

export interface RoverRigOptions {
  name?: string;
  accentColor?: string;
  showNameTag: boolean;
  enableHeadlightBeam: boolean;
  enableDustPlume: boolean;
  highQuality: boolean;
}

export interface RoverRig {
  root: THREE.Group;
  tiltPivot: THREE.Group;
  setHeadlights: (on: boolean) => void;
  setBraking: (braking: boolean, reversing: boolean) => void;
  setChatBubble: (text: string | null) => void;
  setColor: (hex: string) => void;
  updateEffects: (
    dt: number,
    speed: number,
    steer: number,
    throttle: number,
    terrainPitch: number,
    terrainRoll: number,
    grounded: boolean,
    worldX: number,
    worldY: number,
    worldZ: number,
    yaw: number,
    elapsed?: number,
  ) => void;
  setVisible: (v: boolean) => void;
  dispose: () => void;
}

function createRoverContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 128, 12, 64, 128, 62);
  g.addColorStop(0, 'rgba(0, 0, 0, 0.62)');
  g.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  g.addColorStop(1, 'rgba(0, 0, 0, 0.0)');
  ctx.save();
  ctx.translate(64, 128);
  ctx.scale(0.95, 1.85);
  ctx.translate(-64, -128);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  ctx.restore();
  return new THREE.CanvasTexture(canvas);
}

function createRoverNameSprite(name: string, accentColor: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(10, 18, 14, 0.82)';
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
  sprite.scale.set(3.1, 0.78, 1);
  sprite.position.set(0, 3.45, 0);
  sprite.renderOrder = 10;
  return sprite;
}

function drawRoverSpeechBubble(canvas: HTMLCanvasElement, text: string) {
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

export async function loadForestryRoverAssets(
  renderer: THREE.WebGLRenderer,
): Promise<ForestryRoverAssets | null> {
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.loadAsync('/assets/world/forestry_rover.glb');
    let roverMesh: THREE.Mesh | null = null;
    gltf.scene.traverse((obj) => {
      if (!roverMesh && (obj as THREE.Mesh).isMesh) {
        roverMesh = obj as THREE.Mesh;
      }
    });

    if (!roverMesh) return null;

    const mesh = roverMesh as THREE.Mesh;
    const geometry = mesh.geometry;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();

    const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) std.map.anisotropy = maxAniso;
      if (std.normalMap) std.normalMap.anisotropy = maxAniso;
      if (std.roughnessMap) std.roughnessMap.anisotropy = maxAniso;
      if (std.metalnessMap) std.metalnessMap.anisotropy = maxAniso;
      std.envMapIntensity = 1.15;
    }

    // Center X/Z and rest tires cleanly on y = 0 after -PI/2 Y rotation & scale
    const b = geometry.boundingBox!;
    const cx = (b.min.x + b.max.x) * 0.5;
    const cz = (b.min.z + b.max.z) * 0.5;
    const localOffset = new THREE.Vector3(
      -cz * ROVER_SCALE,
      -b.min.y * ROVER_SCALE - 0.04,
      cx * ROVER_SCALE,
    );

    // Lightweight 12-triangle shadow-caster proxy so the 977k-tri car body never chokes the shadow map pass
    const shadowGeo = new THREE.BoxGeometry(1.92, 1.45, 4.08);
    shadowGeo.translate(0, 1.15, 0);
    const shadowProxyMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
    });

    const contactShadowTex = createRoverContactShadowTexture();
    const contactShadowGeo = new THREE.PlaneGeometry(3.15, 5.35);
    contactShadowGeo.rotateX(-Math.PI / 2);

    const headlightGlowGeo = new THREE.CircleGeometry(0.14, 10);
    const taillightGeo = new THREE.BoxGeometry(0.28, 0.12, 0.06);
    const dustGeo = new THREE.IcosahedronGeometry(0.26, 0);

    return {
      geometry,
      material: mesh.material,
      localOffset,
      shadowGeo,
      shadowProxyMat,
      contactShadowTex,
      contactShadowGeo,
      headlightGlowGeo,
      taillightGeo,
      dustGeo,
      dispose: () => {
        geometry.dispose();
        mats.forEach((m) => m?.dispose());
        shadowGeo.dispose();
        shadowProxyMat.dispose();
        contactShadowTex.dispose();
        contactShadowGeo.dispose();
        headlightGlowGeo.dispose();
        taillightGeo.dispose();
        dustGeo.dispose();
      },
    };
  } catch (err) {
    console.warn('Could not load forestry_rover.glb:', err);
    return null;
  }
}

export function createRoverInstance(
  assets: ForestryRoverAssets,
  opts: RoverRigOptions,
): RoverRig {
  const root = new THREE.Group();
  const tiltPivot = new THREE.Group();
  root.add(tiltPivot);

  const disposables: { dispose: () => void }[] = [];

  // 1. Original high-detail Tripo PBR Forestry Rover mesh (aligned +Z forward)
  const bodyMesh = new THREE.Mesh(assets.geometry, assets.material);
  bodyMesh.rotation.y = -Math.PI / 2;
  bodyMesh.scale.setScalar(ROVER_SCALE);
  bodyMesh.position.copy(assets.localOffset);
  bodyMesh.castShadow = false; // Handled by 12-tri shadowProxy for 60 FPS
  bodyMesh.receiveShadow = true;
  tiltPivot.add(bodyMesh);

  // 2. Lightweight shadow proxy
  if (opts.highQuality) {
    const shadowProxy = new THREE.Mesh(assets.shadowGeo, assets.shadowProxyMat);
    shadowProxy.castShadow = true;
    tiltPivot.add(shadowProxy);
  }

  // 3. Soft contact grounding shadow underneath chassis
  const contactMat = new THREE.MeshBasicMaterial({
    map: assets.contactShadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const contactPlane = new THREE.Mesh(assets.contactShadowGeo, contactMat);
  contactPlane.position.y = 0.05;
  root.add(contactPlane);
  disposables.push(contactMat);

  // 4. Working Headlights & Brake/Reverse Tail Lamps
  const headlightMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });
  const taillightMat = new THREE.MeshBasicMaterial({ color: 0x991b1b });
  disposables.push(headlightMat, taillightMat);

  const leftHead = new THREE.Mesh(assets.headlightGlowGeo, headlightMat);
  leftHead.position.set(-0.68, 0.96, 2.12);
  const rightHead = new THREE.Mesh(assets.headlightGlowGeo, headlightMat);
  rightHead.position.set(0.68, 0.96, 2.12);
  tiltPivot.add(leftHead, rightHead);

  const leftTail = new THREE.Mesh(assets.taillightGeo, taillightMat);
  leftTail.position.set(-0.74, 1.04, -2.06);
  const rightTail = new THREE.Mesh(assets.taillightGeo, taillightMat);
  rightTail.position.set(0.74, 1.04, -2.06);
  tiltPivot.add(leftTail, rightTail);

  let spotLight: THREE.SpotLight | null = null;
  if (opts.enableHeadlightBeam) {
    spotLight = new THREE.SpotLight(0xfff1c9, 0, 58, Math.PI * 0.24, 0.55, 1.35);
    spotLight.position.set(0, 1.05, 1.95);
    spotLight.target.position.set(0, 0.2, 22);
    spotLight.castShadow = false;
    tiltPivot.add(spotLight);
    tiltPivot.add(spotLight.target);
  }

  let headlightsOn = false;
  const setHeadlights = (on: boolean) => {
    headlightsOn = on;
    headlightMat.color.setHex(on ? 0xfffbeb : 0x64748b);
    leftHead.visible = on;
    rightHead.visible = on;
    if (spotLight) {
      spotLight.intensity = on ? 42 : 0;
    }
  };
  setHeadlights(false);

  // 5. Pooled off-road dust plume behind rear tires (attached to scene parent or lazily added via group)
  const dustCount = opts.enableDustPlume ? 18 : 0;
  const dustParticles: Array<{
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    life: number;
    maxLife: number;
  }> = [];
  let dustCursor = 0;
  let dustAccum = 0;
  let dustGroup: THREE.Group | null = null;

  if (dustCount > 0) {
    dustGroup = new THREE.Group();
    const dustMat = new THREE.MeshBasicMaterial({
      color: 0xa39274,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    disposables.push(dustMat);
    for (let i = 0; i < dustCount; i++) {
      const m = new THREE.Mesh(assets.dustGeo, dustMat.clone());
      m.visible = false;
      dustGroup.add(m);
      disposables.push(m.material as THREE.Material);
      dustParticles.push({ mesh: m, vx: 0, vy: 0, vz: 0, life: 0, maxLife: 0.6 });
    }
    // Note: ForestViewport adds dustGroup cleanly or we keep local offset relative to root?
    // Keeping dustParticles in local root space requires inverse transform, OR keep them in local space using negative speed!
    // Local space behind rear tires (-Z) is ultra-fast & zero extra scene node management!
    root.add(dustGroup);
  }

  // 6. Optional Driver Name Tag & Speech Bubble (for remote multiplayer drivers)
  if (opts.showNameTag && opts.name) {
    const label = createRoverNameSprite(opts.name, opts.accentColor || '#34d399');
    root.add(label);
    const lMat = label.material as THREE.SpriteMaterial;
    disposables.push(lMat);
    if (lMat.map) disposables.push(lMat.map);
  }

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
  chatSprite.scale.set(4.8, 0.9, 1);
  chatSprite.position.set(0, opts.showNameTag ? 4.25 : 3.55, 0);
  chatSprite.renderOrder = 12;
  chatSprite.visible = false;
  root.add(chatSprite);
  disposables.push(chatTex, chatMat);

  let lastBubbleText: string | null = null;
  let suspPitch = 0;
  let suspRoll = 0;
  let suspBounce = 0;
  let prevSpeed = 0;

  return {
    root,
    tiltPivot,
    setHeadlights,
    setBraking: (braking, reversing) => {
      if (reversing) {
        taillightMat.color.setHex(0xfef08a);
      } else if (braking) {
        taillightMat.color.setHex(0xff2b2b);
      } else {
        taillightMat.color.setHex(headlightsOn ? 0xdc2626 : 0x5c1414);
      }
    },
    setChatBubble: (text) => {
      if (text === lastBubbleText) return;
      lastBubbleText = text;
      if (!text) {
        chatSprite.visible = false;
        return;
      }
      drawRoverSpeechBubble(chatCanvas, text);
      chatTex.needsUpdate = true;
      chatSprite.visible = true;
    },
    setColor: () => {
      // Preserves original Forestry Rover PBR livery
    },
    updateEffects: (
      dt,
      speed,
      steer,
      throttle,
      terrainPitch,
      terrainRoll,
      grounded,
      _wx,
      _wy,
      _wz,
      _yaw,
      elapsed = 0,
    ) => {
      const accel = (speed - prevSpeed) / Math.max(0.008, dt);
      prevSpeed = speed;

      // Dynamic squat under acceleration, dive under braking, body roll on turns
      const targetDynPitch = THREE.MathUtils.clamp(-accel * 0.0038 - throttle * 0.028, -0.08, 0.08);
      const speedFactor = Math.min(1, Math.abs(speed) / 22);
      const targetDynRoll = THREE.MathUtils.clamp(-steer * speedFactor * 0.072, -0.085, 0.085);
      const targetBounce = grounded ? Math.sin(elapsed * 22.0) * 0.012 * speedFactor : -0.045;

      suspPitch = THREE.MathUtils.damp(suspPitch, terrainPitch + targetDynPitch, 9.5, dt);
      suspRoll = THREE.MathUtils.damp(suspRoll, terrainRoll + targetDynRoll, 9.5, dt);
      suspBounce = THREE.MathUtils.damp(suspBounce, targetBounce, 11, dt);

      tiltPivot.rotation.x = suspPitch;
      tiltPivot.rotation.z = suspRoll;
      tiltPivot.position.y = suspBounce;

      // Update local-space dust plume particles behind rear tires
      if (dustCount > 0) {
        if (grounded && Math.abs(speed) > 6.5) {
          dustAccum += dt * Math.min(28, Math.abs(speed) * 0.85);
          while (dustAccum >= 1) {
            dustAccum -= 1;
            const p = dustParticles[dustCursor];
            dustCursor = (dustCursor + 1) % dustCount;
            const side = dustCursor % 2 === 0 ? -0.82 : 0.82;
            p.mesh.position.set(side + (Math.random() - 0.5) * 0.2, 0.22, -1.95);
            p.mesh.scale.setScalar(0.55 + Math.random() * 0.35);
            p.vx = (Math.random() - 0.5) * 0.9;
            p.vy = 0.7 + Math.random() * 0.9;
            p.vz = -Math.sign(speed || 1) * (2.5 + Math.abs(speed) * 0.24);
            p.life = 0;
            p.maxLife = 0.45 + Math.random() * 0.25;
            p.mesh.visible = true;
          }
        }

        for (let i = 0; i < dustCount; i++) {
          const p = dustParticles[i];
          if (!p.mesh.visible) continue;
          p.life += dt;
          if (p.life >= p.maxLife) {
            p.mesh.visible = false;
            continue;
          }
          const t = p.life / p.maxLife;
          p.mesh.position.x += p.vx * dt;
          p.mesh.position.y += p.vy * dt;
          p.mesh.position.z += p.vz * dt;
          p.mesh.scale.setScalar(0.6 + t * 1.45);
          (p.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.34;
        }
      }
    },
    setVisible: (v) => {
      root.visible = v;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
