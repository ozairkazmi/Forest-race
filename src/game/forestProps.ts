import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  ALL_FOOTPATH_SAMPLES,
  FOOTPATH_WIDTH,
  WORLD_LANDMARKS,
  getClosestFootpathDistSq,
} from '../shared/worldData';
import { Terrain3DDataset } from './terrainData';

export interface ForestPropsHandle {
  group: THREE.Group;
  update: (elapsed: number) => void;
  dispose: () => void;
}

interface TreeSpeciesAssets {
  name: string;
  trunkGeo: THREE.BufferGeometry;
  trunkMat: THREE.MeshStandardMaterial;
  branchesGeo: THREE.BufferGeometry;
  branchesMat: THREE.MeshStandardMaterial;
  foliageGeo: THREE.BufferGeometry;
  foliageMat: THREE.MeshStandardMaterial;
  foliageDepthMat: THREE.MeshDepthMaterial;
  weight: number;
  minScale: number;
  maxScale: number;
}

function applyWindSway(
  mat: THREE.Material,
  windUniform: { value: number },
  swayAmp: number,
  heightNorm: number,
  cacheKey: string,
) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec2 wInstXZ = instanceMatrix[3].xz;
        #else
          vec2 wInstXZ = vec2(0.0);
        #endif
        float swayPhase = uWindTime * 1.45 + wInstXZ.x * 0.13 + wInstXZ.y * 0.17;
        float hF = clamp(transformed.y / ${heightNorm.toFixed(1)}, 0.0, 1.45);
        float wMask = hF * hF;
        transformed.x += sin(swayPhase + transformed.y * 0.32) * ${swayAmp.toFixed(3)} * wMask;
        transformed.z += cos(swayPhase * 0.85 + transformed.x * 0.38) * ${(swayAmp * 0.78).toFixed(3)} * wMask;`,
      );
  };
  mat.customProgramCacheKey = () => cacheKey;
}

function createFernFrondTexture(maxAniso: number): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const stemGrad = ctx.createLinearGradient(0, h, 0, 0);
  stemGrad.addColorStop(0, '#3a541d');
  stemGrad.addColorStop(1, '#6d9b34');
  ctx.strokeStyle = stemGrad;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(w * 0.5, h);
  ctx.lineTo(w * 0.5, 14);
  ctx.stroke();

  const pairs = 19;
  for (let i = 0; i < pairs; i++) {
    const t = i / (pairs - 1);
    const y = h - 28 - t * (h - 52);
    const span =
      (1.0 - Math.pow(t, 1.25)) *
      (w * 0.45) *
      (0.55 + 0.45 * Math.sin(Math.min(1, t * 2.2) * Math.PI * 0.5));
    const leafletH = 14 * (1 - t * 0.52);

    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(w * 0.5, y);
      ctx.rotate(side * (-0.22 - t * 0.14));
      const g = ctx.createLinearGradient(0, 0, side * span, 0);
      g.addColorStop(0, '#2a591c');
      g.addColorStop(0.55, '#3f7b27');
      g.addColorStop(1, '#679e33');
      ctx.fillStyle = g;

      ctx.beginPath();
      ctx.moveTo(0, leafletH * 0.45);
      ctx.quadraticCurveTo(side * span * 0.5, -leafletH * 0.75, side * span, 0);
      ctx.quadraticCurveTo(side * span * 0.55, leafletH * 0.7, 0, -leafletH * 0.25);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = 'rgba(170, 215, 95, 0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(side * span * 0.85, 0);
      ctx.stroke();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.needsUpdate = true;
  return tex;
}

function createFernRosetteGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const frondCount = 7;
  const segs = 5;

  for (let f = 0; f < frondCount; f++) {
    const yaw = (f / frondCount) * Math.PI * 2 + (f % 2) * 0.22;
    const len = 1.05 + (f % 3) * 0.16;
    const width = 0.46 + (f % 2) * 0.08;
    const lift = 0.62 + (f % 2) * 0.18;

    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const baseVert = positions.length / 3;

    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const dist = t * len;
      const y = Math.sin(t * Math.PI * 0.72) * lift - t * t * 0.16;
      const halfW = width * (0.4 + 0.6 * Math.sin(Math.min(1, t * 1.15) * Math.PI));

      const rx = cosY * halfW;
      const rz = -sinY * halfW;
      const fx = sinY * dist;
      const fz = cosY * dist;

      const edgeY = y + 0.03 * t;
      positions.push(fx - rx, edgeY, fz - rz);
      positions.push(fx + rx, edgeY, fz + rz);

      normals.push(0, 1, 0, 0, 1, 0);
      uvs.push(0, t, 1, t);
    }

    for (let s = 0; s < segs; s++) {
      const a = baseVert + s * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function createGrassTuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const blades = 6;
  for (let b = 0; b < blades; b++) {
    const yaw = (b / blades) * Math.PI * 2 + b * 0.41;
    const bx = Math.cos(yaw) * 0.14;
    const bz = Math.sin(yaw) * 0.14;
    const lean = 0.22 + (b % 3) * 0.1;
    const h = 0.44 + (b % 3) * 0.15;
    const w = 0.055;
    const perpX = -Math.sin(yaw) * w;
    const perpZ = Math.cos(yaw) * w;
    const leanX = Math.cos(yaw) * lean;
    const leanZ = Math.sin(yaw) * lean;

    const base = positions.length / 3;
    positions.push(bx - perpX, -0.02, bz - perpZ);
    positions.push(bx + perpX, -0.02, bz + perpZ);
    positions.push(bx + leanX * 0.35 - perpX * 0.65, h * 0.55, bz + leanZ * 0.35 - perpZ * 0.65);
    positions.push(bx + leanX * 0.35 + perpX * 0.65, h * 0.55, bz + leanZ * 0.35 + perpZ * 0.65);
    positions.push(bx + leanX, h, bz + leanZ);

    uvs.push(0, 0, 1, 0, 0, 0.55, 1, 0.55, 0.5, 1);
    indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3, base + 2, base + 4, base + 3);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function createAmanitaCapTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(128, 128, 12, 128, 128, 128);
  grad.addColorStop(0, '#991b1b');
  grad.addColorStop(0.65, '#dc2626');
  grad.addColorStop(1, '#f97316');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  let s = 42;
  const r = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  ctx.fillStyle = '#fef3c7';
  for (let i = 0; i < 42; i++) {
    const a = r() * Math.PI * 2;
    const rad = 18 + r() * 98;
    const px = 128 + Math.cos(a) * rad;
    const py = 128 + Math.sin(a) * rad;
    ctx.beginPath();
    ctx.arc(px, py, 3 + r() * 7, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

async function loadImportedTreeSpecies(
  maxAniso: number,
  windUniform: { value: number },
  highQuality: boolean,
): Promise<{
  species: TreeSpeciesAssets[];
  sharedBarkMaterials: THREE.MeshStandardMaterial[];
  disposables: { dispose: () => void }[];
}> {
  const gltfLoader = new GLTFLoader();
  const loadGlb = (url: string) =>
    new Promise<THREE.Group>((resolve, reject) => {
      gltfLoader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
    });

  const [coniferKit, japanKit] = await Promise.all([
    loadGlb('/assets/trees/nature-tree-conifer-kit.glb'),
    loadGlb('/assets/trees/nature-tree-japan-conifer-kit.glb'),
  ]);

  const specs: Array<{
    root: THREE.Group;
    prefix: string;
    weight: number;
    minScale: number;
    maxScale: number;
  }> = [
    { root: japanKit, prefix: 'JSG', weight: 0.24, minScale: 0.82, maxScale: 1.15 },
    { root: japanKit, prefix: 'JHN', weight: 0.18, minScale: 0.8, maxScale: 1.12 },
    { root: japanKit, prefix: 'JAK', weight: 0.12, minScale: 0.78, maxScale: 1.08 },
    { root: japanKit, prefix: 'JKR', weight: 0.1, minScale: 0.75, maxScale: 1.08 },
    { root: coniferKit, prefix: 'CFI', weight: 0.14, minScale: 0.82, maxScale: 1.16 },
    { root: coniferKit, prefix: 'CSP', weight: 0.12, minScale: 0.82, maxScale: 1.15 },
    { root: coniferKit, prefix: 'CPS', weight: 0.1, minScale: 0.8, maxScale: 1.12 },
  ];

  const disposables: { dispose: () => void }[] = [];
  const leafMatsConfigured = new Set<THREE.MeshStandardMaterial>();
  const leafDepthMap = new Map<THREE.MeshStandardMaterial, THREE.MeshDepthMaterial>();
  const sharedBarkMaterials: THREE.MeshStandardMaterial[] = [];

  const tuneTex = (tex: THREE.Texture | null) => {
    if (!tex) return;
    tex.anisotropy = maxAniso;
    tex.needsUpdate = true;
    disposables.push(tex);
  };

  const species: TreeSpeciesAssets[] = [];

  for (const cfg of specs) {
    const trunkMesh = cfg.root.getObjectByName(`${cfg.prefix}_Trunk`) as THREE.Mesh | undefined;
    const branchesMesh = cfg.root.getObjectByName(`${cfg.prefix}_Branches`) as THREE.Mesh | undefined;
    const foliageMesh = cfg.root.getObjectByName(`${cfg.prefix}_Foliage`) as THREE.Mesh | undefined;
    if (!trunkMesh || !branchesMesh || !foliageMesh) continue;

    trunkMesh.geometry.computeBoundingBox();
    const tBox = trunkMesh.geometry.boundingBox!;
    const cx = (tBox.min.x + tBox.max.x) * 0.5;
    const minY = tBox.min.y;
    const cz = (tBox.min.z + tBox.max.z) * 0.5;

    const trunkGeo = trunkMesh.geometry.clone();
    trunkGeo.translate(-cx, -minY, -cz);
    trunkGeo.computeBoundingSphere();

    const branchesGeo = branchesMesh.geometry.clone();
    branchesGeo.translate(-cx, -minY, -cz);
    branchesGeo.computeBoundingSphere();

    const foliageGeo = foliageMesh.geometry.clone();
    foliageGeo.translate(-cx, -minY, -cz);
    foliageGeo.computeBoundingSphere();

    const trunkMat = trunkMesh.material as THREE.MeshStandardMaterial;
    const branchesMat = (branchesMesh.material as THREE.MeshStandardMaterial).clone();
    const foliageMat = foliageMesh.material as THREE.MeshStandardMaterial;

    tuneTex(trunkMat.map);
    tuneTex(trunkMat.normalMap);
    tuneTex(trunkMat.roughnessMap);
    trunkMat.roughness = 0.94;
    trunkMat.envMapIntensity = 0.85;

    branchesMat.roughness = 0.94;
    branchesMat.envMapIntensity = 0.85;
    applyWindSway(branchesMat, windUniform, 0.14, 22.0, `tree-branch-sway-${cfg.prefix}`);

    if (!leafMatsConfigured.has(foliageMat)) {
      leafMatsConfigured.add(foliageMat);
      tuneTex(foliageMat.map);
      tuneTex(foliageMat.normalMap);
      tuneTex(foliageMat.roughnessMap);
      foliageMat.alphaTest = 0.42;
      foliageMat.transparent = false;
      foliageMat.side = THREE.DoubleSide;
      foliageMat.shadowSide = THREE.DoubleSide;
      foliageMat.roughness = 0.72;
      foliageMat.metalness = 0.0;
      foliageMat.envMapIntensity = 1.1;
      applyWindSway(foliageMat, windUniform, 0.22, 22.0, `tree-leaf-sway-${foliageMat.uuid}`);

      const depthMat = new THREE.MeshDepthMaterial({
        depthPacking: THREE.RGBADepthPacking,
        map: foliageMat.map,
        alphaTest: 0.42,
      });
      if (highQuality) {
        applyWindSway(depthMat, windUniform, 0.22, 22.0, `tree-leaf-depth-${foliageMat.uuid}`);
      }
      leafDepthMap.set(foliageMat, depthMat);
      disposables.push(foliageMat, depthMat);
    }

    if (cfg.prefix === 'JSG' || cfg.prefix === 'CSP' || cfg.prefix === 'CFI') {
      sharedBarkMaterials.push(trunkMat);
    }

    disposables.push(trunkGeo, branchesGeo, foliageGeo, trunkMat, branchesMat);
    species.push({
      name: cfg.prefix,
      trunkGeo,
      trunkMat,
      branchesGeo,
      branchesMat,
      foliageGeo,
      foliageMat,
      foliageDepthMat: leafDepthMap.get(foliageMat)!,
      weight: cfg.weight,
      minScale: cfg.minScale,
      maxScale: cfg.maxScale,
    });
  }

  return { species, sharedBarkMaterials, disposables };
}

export async function createForestEnvironmentProps(
  dataset: Terrain3DDataset,
  renderer: THREE.WebGLRenderer,
  highQuality: boolean,
): Promise<ForestPropsHandle> {
  const group = new THREE.Group();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const windUniform = { value: 0 };

  let seed = 428891;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // 1. Load imported high-res conifer & Japanese cedar GLB tree kits
  const { species, sharedBarkMaterials, disposables } = await loadImportedTreeSpecies(
    maxAniso,
    windUniform,
    highQuality,
  );

  const barkMat =
    sharedBarkMaterials[0] ??
    new THREE.MeshStandardMaterial({ color: 0x4b3626, roughness: 0.94 });
  if (sharedBarkMaterials.length === 0) disposables.push(barkMat);

  interface TreeSpot {
    x: number;
    y: number;
    z: number;
    scale: number;
    rotY: number;
    tiltX: number;
    tiltZ: number;
    speciesIdx: number;
    tint: THREE.Color;
  }

  const pickSpecies = (heroBias: boolean): number => {
    if (species.length === 0) return 0;
    const r = rand();
    if (heroBias && r < 0.55) {
      return Math.floor(rand() * Math.min(3, species.length));
    }
    let acc = 0;
    for (let i = 0; i < species.length; i++) {
      acc += species[i].weight;
      if (r <= acc) return i;
    }
    return 0;
  };

  const spots: TreeSpot[] = [];
  const pathClearSq = (FOOTPATH_WIDTH * 0.5 + 2.4) ** 2;
  const tmpNormal = new THREE.Vector3();

  const tryPlaceTree = (x: number, z: number, heroBias: boolean, minDistSq: number) => {
    const y = dataset.getHeightAt(x, z);
    if (y < 14 || y > 245) return;
    dataset.getNormalAt(x, z, tmpNormal);
    if (tmpNormal.y < 0.78) return;

    if (getClosestFootpathDistSq(x, z) < pathClearSq) return;

    // Keep campfires, tunnel mouth, treehouse & ranger outpost clear
    for (const lm of WORLD_LANDMARKS) {
      const clearR =
        lm.id === 'canopy-treehouse'
          ? 24
          : lm.id === 'ranger-outpost'
            ? 22
            : lm.id === 'stone-tunnel'
              ? 24
              : lm.id === 'whispering-creek'
                ? 13
                : lm.hasCampfire
                  ? 10.5
                  : 9.0;
      if (Math.hypot(x - lm.x, z - lm.z) < clearR) return;
    }

    for (let k = Math.max(0, spots.length - 45); k < spots.length; k++) {
      const dx = spots[k].x - x;
      const dz = spots[k].z - z;
      if (dx * dx + dz * dz < minDistSq) return;
    }

    const sIdx = pickSpecies(heroBias);
    const sp = species[sIdx];
    const scale = sp ? sp.minScale + rand() * (sp.maxScale - sp.minScale) : 1.0;
    const tint = new THREE.Color().setHSL(0.27 + (rand() - 0.5) * 0.05, 0.14 + rand() * 0.14, 0.88 + rand() * 0.18);

    spots.push({
      x,
      y: y - 0.28,
      z,
      scale,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.055,
      tiltZ: (rand() - 0.5) * 0.055,
      speciesIdx: sIdx,
      tint,
    });
  };

  // Zone A: Forest canopy framing footpaths & hidden trails
  const stride = highQuality ? 2 : 3;
  for (let i = 0; i < ALL_FOOTPATH_SAMPLES.length; i += stride) {
    const s = ALL_FOOTPATH_SAMPLES[i];
    for (const side of [-1, 1]) {
      const d1 = 6.5 + rand() * 11.0;
      const j1 = (rand() - 0.5) * 5.0;
      tryPlaceTree(s.x + s.nx * d1 * side + s.tx * j1, s.z + s.nz * d1 * side + s.tz * j1, true, 24);

      const d2 = 18.0 + rand() * 24.0;
      const j2 = (rand() - 0.5) * 8.0;
      tryPlaceTree(s.x + s.nx * d2 * side + s.tx * j2, s.z + s.nz * d2 * side + s.tz * j2, false, 28);
    }
  }

  // Zone B: Vast open-world expanse across hills, Lost Northern Peninsula, and South Alpine slopes
  const worldTarget = highQuality ? 520 : 340;
  let hillAttempts = 0;
  while (spots.length < worldTarget && hillAttempts < 5200) {
    hillAttempts++;
    const x = 140 + rand() * 800;
    const z = -580 + rand() * 1140;
    tryPlaceTree(x, z, false, 36);
  }

  const buckets: TreeSpot[][] = species.map(() => []);
  for (const spot of spots) {
    buckets[spot.speciesIdx]?.push(spot);
  }

  const dummy = new THREE.Object3D();
  const rootSpots: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];

  for (let sIdx = 0; sIdx < species.length; sIdx++) {
    const sp = species[sIdx];
    const list = buckets[sIdx];
    if (!list || list.length === 0) continue;

    const trunkInst = new THREE.InstancedMesh(sp.trunkGeo, sp.trunkMat, list.length);
    const branchInst = new THREE.InstancedMesh(sp.branchesGeo, sp.branchesMat, list.length);
    const foliageInst = new THREE.InstancedMesh(sp.foliageGeo, sp.foliageMat, list.length);
    foliageInst.customDepthMaterial = sp.foliageDepthMat;

    // Casting shadows only from solid trunks & skipping PCF sampling on dense alpha foliage cards cuts fragment cost dramatically
    trunkInst.castShadow = highQuality;
    trunkInst.receiveShadow = true;
    branchInst.castShadow = false;
    branchInst.receiveShadow = false;
    foliageInst.castShadow = false;
    foliageInst.receiveShadow = false;

    list.forEach((t, idx) => {
      dummy.position.set(t.x, t.y, t.z);
      dummy.rotation.set(t.tiltX, t.rotY, t.tiltZ);
      dummy.scale.setScalar(t.scale);
      dummy.updateMatrix();

      trunkInst.setMatrixAt(idx, dummy.matrix);
      branchInst.setMatrixAt(idx, dummy.matrix);
      foliageInst.setMatrixAt(idx, dummy.matrix);
      foliageInst.setColorAt(idx, t.tint);

      if ((sp.name === 'JSG' || sp.name === 'JHN') && rootSpots.length < 120) {
        rootSpots.push({ x: t.x, y: t.y + 0.15, z: t.z, scale: t.scale, rotY: t.rotY });
      }
    });

    [trunkInst, branchInst, foliageInst].forEach((inst) => {
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.matrixAutoUpdate = false;
      inst.updateMatrix();
      group.add(inst);
    });
  }

  // 2. Mossy Material & Root Buttresses
  const velvetMossMat = new THREE.MeshStandardMaterial({
    color: 0x3b6b26,
    roughness: 0.94,
    metalness: 0.0,
  });
  disposables.push(velvetMossMat);

  if (rootSpots.length > 0) {
    const rootGeo = new THREE.CylinderGeometry(0.14, 0.42, 1.85, 6);
    rootGeo.rotateZ(0.88);
    rootGeo.translate(0.72, 0.32, 0);
    const rootsPerTree = 4;
    const rootInst = new THREE.InstancedMesh(rootGeo, barkMat, rootSpots.length * rootsPerTree);
    rootInst.castShadow = false;
    rootInst.receiveShadow = false;

    let rIdx = 0;
    for (const rs of rootSpots) {
      for (let k = 0; k < rootsPerTree; k++) {
        dummy.position.set(rs.x, rs.y, rs.z);
        dummy.rotation.set(0, rs.rotY + (k / rootsPerTree) * Math.PI * 2 + 0.3, 0);
        dummy.scale.setScalar(rs.scale * (0.8 + (k % 2) * 0.25));
        dummy.updateMatrix();
        rootInst.setMatrixAt(rIdx++, dummy.matrix);
      }
    }
    rootInst.castShadow = false;
    rootInst.instanceMatrix.needsUpdate = true;
    rootInst.computeBoundingSphere();
    rootInst.matrixAutoUpdate = false;
    rootInst.updateMatrix();
    group.add(rootInst);
    disposables.push(rootGeo);
  }

  // 3. Exploration Campfires (hearth stones, logs, glowing embers, flickering firelight) & Waystone Cairns
  const campfireStoneGeo = new THREE.DodecahedronGeometry(0.28, 0);
  const campfireStoneMat = new THREE.MeshStandardMaterial({ color: 0x52575c, roughness: 0.88 });
  const flameMat = new THREE.MeshBasicMaterial({ color: 0xf97316, transparent: true, opacity: 0.9 });
  const emberMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });
  const flameGeo = new THREE.ConeGeometry(0.42, 1.25, 7);
  flameGeo.translate(0, 0.55, 0);
  const innerFlameGeo = new THREE.ConeGeometry(0.24, 0.85, 6);
  innerFlameGeo.translate(0, 0.42, 0);
  const benchLogGeo = new THREE.CylinderGeometry(0.24, 0.26, 2.4, 8);
  benchLogGeo.rotateZ(Math.PI / 2);

  const animatedFlames: Array<{ outer: THREE.Mesh; inner: THREE.Mesh; light: THREE.PointLight | null; phase: number }> = [];
  disposables.push(campfireStoneGeo, campfireStoneMat, flameMat, emberMat, flameGeo, innerFlameGeo, benchLogGeo);

  for (const lm of WORLD_LANDMARKS) {
    if (!lm.hasCampfire) continue;
    const cy = dataset.getHeightAt(lm.x, lm.z);
    const campGroup = new THREE.Group();
    campGroup.position.set(lm.x, cy, lm.z);

    // Stone circle
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const stone = new THREE.Mesh(campfireStoneGeo, campfireStoneMat);
      stone.position.set(Math.cos(a) * 1.1, 0.14, Math.sin(a) * 1.1);
      stone.rotation.set(a, k * 0.7, 0);
      stone.scale.set(1.1, 0.75, 0.95);
      campGroup.add(stone);
    }

    // Crossed hearth logs + nearby log seating benches
    for (let k = 0; k < 3; k++) {
      const log = new THREE.Mesh(benchLogGeo, barkMat);
      log.position.set(0, 0.16, 0);
      log.rotation.y = (k * Math.PI) / 3;
      log.scale.set(0.45, 0.55, 0.45);
      campGroup.add(log);
    }

    for (let b = 0; b < 2; b++) {
      const a = b * Math.PI * 0.85 + 0.5;
      const bench = new THREE.Mesh(benchLogGeo, barkMat);
      const bx = Math.cos(a) * 3.1;
      const bz = Math.sin(a) * 3.1;
      bench.position.set(bx, dataset.getHeightAt(lm.x + bx, lm.z + bz) - cy + 0.2, bz);
      bench.rotation.y = -a + Math.PI / 2;
      bench.castShadow = highQuality;
      campGroup.add(bench);
    }

    const outer = new THREE.Mesh(flameGeo, flameMat);
    const inner = new THREE.Mesh(innerFlameGeo, emberMat);
    campGroup.add(outer, inner);

    // Warm proximity lighting is consolidated into 1 shared PointLight inside ForestViewport.tsx
    animatedFlames.push({ outer, inner, light: null, phase: lm.x * 0.1 });
    group.add(campGroup);
  }

  // Ancient Mossy Waystone Cairns at key non-campfire overlooks
  const cairnBaseGeo = new THREE.CylinderGeometry(0.45, 0.65, 1.6, 7);
  cairnBaseGeo.translate(0, 0.8, 0);
  const cairnGemGeo = new THREE.OctahedronGeometry(0.24, 0);
  cairnGemGeo.translate(0, 1.88, 0);
  disposables.push(cairnBaseGeo, cairnGemGeo);

  for (const lm of WORLD_LANDMARKS) {
    if (lm.hasCampfire || lm.id === 'stone-tunnel') continue;
    const cy = dataset.getHeightAt(lm.x, lm.z);
    const cairn = new THREE.Group();
    cairn.position.set(lm.x, cy - 0.08, lm.z);
    const stone = new THREE.Mesh(cairnBaseGeo, campfireStoneMat);
    stone.castShadow = highQuality;
    const gemMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(lm.color),
      emissive: new THREE.Color(lm.color),
      emissiveIntensity: 0.75,
      roughness: 0.25,
    });
    disposables.push(gemMat);
    const gem = new THREE.Mesh(cairnGemGeo, gemMat);
    cairn.add(stone, gem);
    group.add(cairn);
  }

  // 4. Weathered Tree Stumps & Fallen Mossy Nurse Logs
  const stumpGeo = new THREE.CylinderGeometry(0.42, 0.62, 1.45, 9);
  stumpGeo.translate(0, 0.62, 0);
  const stumpCapGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.16, 9);
  stumpCapGeo.translate(0, 1.32, 0);
  const stumpSpots: Array<{ x: number; y: number; z: number; scale: number; rotY: number }> = [];

  for (let i = 0; i < (highQuality ? 85 : 44); i++) {
    const s = ALL_FOOTPATH_SAMPLES[Math.floor(rand() * ALL_FOOTPATH_SAMPLES.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = 5.5 + rand() * 18.0;
    const wx = s.x + s.nx * dist * side;
    const wz = s.z + s.nz * dist * side;
    if (getClosestFootpathDistSq(wx, wz) < (FOOTPATH_WIDTH * 0.5 + 1.4) ** 2) continue;
    const wy = dataset.getHeightAt(wx, wz);
    if (wy < 22 || wy > 180) continue;
    stumpSpots.push({ x: wx, y: wy - 0.12, z: wz, scale: 0.7 + rand() * 0.85, rotY: rand() * Math.PI * 2 });
  }

  if (stumpSpots.length > 0) {
    const stumpInst = new THREE.InstancedMesh(stumpGeo, barkMat, stumpSpots.length);
    const capInst = new THREE.InstancedMesh(stumpCapGeo, velvetMossMat, stumpSpots.length);
    stumpInst.castShadow = false;
    stumpInst.receiveShadow = false;
    capInst.receiveShadow = false;
    stumpSpots.forEach((st, idx) => {
      dummy.position.set(st.x, st.y, st.z);
      dummy.rotation.set((rand() - 0.5) * 0.08, st.rotY, (rand() - 0.5) * 0.08);
      dummy.scale.setScalar(st.scale);
      dummy.updateMatrix();
      stumpInst.setMatrixAt(idx, dummy.matrix);
      capInst.setMatrixAt(idx, dummy.matrix);
    });
    stumpInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    stumpInst.computeBoundingSphere();
    capInst.computeBoundingSphere();
    stumpInst.matrixAutoUpdate = false;
    stumpInst.updateMatrix();
    capInst.matrixAutoUpdate = false;
    capInst.updateMatrix();
    group.add(stumpInst, capInst);
  }
  disposables.push(stumpGeo, stumpCapGeo);

  const logGeo = new THREE.CylinderGeometry(0.38, 0.48, 7.2, 10);
  logGeo.rotateZ(Math.PI / 2);
  const logMossGeo = new THREE.CylinderGeometry(0.41, 0.46, 5.4, 8, 1, false, -0.9, 1.8);
  logMossGeo.rotateZ(Math.PI / 2);
  logMossGeo.translate(0, 0.09, 0);

  interface LogAnchor {
    x: number;
    y: number;
    z: number;
    yaw: number;
    scale: number;
  }
  const logAnchors: LogAnchor[] = [];

  for (let i = 0; i < (highQuality ? 56 : 30); i++) {
    const s = ALL_FOOTPATH_SAMPLES[Math.floor(rand() * ALL_FOOTPATH_SAMPLES.length)];
    const side = i % 2 === 0 ? -1 : 1;
    const dist = 6.2 + rand() * 14.0;
    const wx = s.x + s.nx * dist * side;
    const wz = s.z + s.nz * dist * side;
    if (getClosestFootpathDistSq(wx, wz) < (FOOTPATH_WIDTH * 0.5 + 2.2) ** 2) continue;
    const wy = dataset.getHeightAt(wx, wz);
    if (wy < 22 || wy > 165) continue;
    logAnchors.push({
      x: wx,
      y: wy + 0.24,
      z: wz,
      yaw: Math.atan2(s.tx, s.tz) + (rand() - 0.5) * 1.1,
      scale: 0.78 + rand() * 0.52,
    });
  }

  if (logAnchors.length > 0) {
    const logInst = new THREE.InstancedMesh(logGeo, barkMat, logAnchors.length);
    const logMossInst = new THREE.InstancedMesh(logMossGeo, velvetMossMat, logAnchors.length);
    logInst.castShadow = false;
    logInst.receiveShadow = false;
    logMossInst.receiveShadow = false;
    logAnchors.forEach((l, idx) => {
      dummy.position.set(l.x, l.y, l.z);
      dummy.rotation.set(0, l.yaw, 0);
      dummy.scale.setScalar(l.scale);
      dummy.updateMatrix();
      logInst.setMatrixAt(idx, dummy.matrix);
      logMossInst.setMatrixAt(idx, dummy.matrix);
    });
    logInst.instanceMatrix.needsUpdate = true;
    logMossInst.instanceMatrix.needsUpdate = true;
    logInst.computeBoundingSphere();
    logMossInst.computeBoundingSphere();
    logInst.matrixAutoUpdate = false;
    logInst.updateMatrix();
    logMossInst.matrixAutoUpdate = false;
    logMossInst.updateMatrix();
    group.add(logInst, logMossInst);
  }
  disposables.push(logGeo, logMossGeo);

  // Two fallen mossy tree-bridges arching overhead across woodland paths
  const bridgeLogGeo = new THREE.CylinderGeometry(0.42, 0.54, 16.0, 10);
  bridgeLogGeo.rotateZ(Math.PI / 2);
  const bridgeMossGeo = new THREE.CylinderGeometry(0.45, 0.52, 12.0, 8, 1, false, -0.85, 1.7);
  bridgeMossGeo.rotateZ(Math.PI / 2);
  bridgeMossGeo.translate(0, 0.12, 0);
  disposables.push(bridgeLogGeo, bridgeMossGeo);

  for (const idxRatio of [0.16, 0.58]) {
    const s = ALL_FOOTPATH_SAMPLES[Math.floor(idxRatio * ALL_FOOTPATH_SAMPLES.length)];
    const roadY = dataset.getHeightAt(s.x, s.z);
    const archGroup = new THREE.Group();
    archGroup.position.set(s.x, roadY + 4.85, s.z);
    archGroup.rotation.set(0.06, Math.atan2(s.tx, s.tz) + 0.24, 0.04);
    const trunkSpan = new THREE.Mesh(bridgeLogGeo, barkMat);
    trunkSpan.castShadow = highQuality;
    const mossSpan = new THREE.Mesh(bridgeMossGeo, velvetMossMat);
    archGroup.add(trunkSpan, mossSpan);
    group.add(archGroup);
  }

  // 5. Arching Woodland Ferns
  const fernTex = createFernFrondTexture(maxAniso);
  const fernGeo = createFernRosetteGeometry();
  const fernMat = new THREE.MeshStandardMaterial({
    map: fernTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    roughness: 0.72,
    metalness: 0.0,
    envMapIntensity: 1.05,
  });
  applyWindSway(fernMat, windUniform, 0.09, 1.4, 'forest-fern-sway-v1');
  disposables.push(fernTex, fernGeo, fernMat);

  const fernSpots: Array<{ x: number; y: number; z: number; scale: number; rotY: number; tint: THREE.Color }> = [];
  const targetFerns = highQuality ? 460 : 260;

  for (const l of logAnchors) {
    for (let k = 0; k < (highQuality ? 5 : 3); k++) {
      const fx = l.x + (rand() - 0.5) * 6.5;
      const fz = l.z + (rand() - 0.5) * 6.5;
      if (getClosestFootpathDistSq(fx, fz) < (FOOTPATH_WIDTH * 0.5 + 0.5) ** 2) continue;
      fernSpots.push({
        x: fx,
        y: dataset.getHeightAt(fx, fz) - 0.04,
        z: fz,
        scale: 0.75 + rand() * 0.75,
        rotY: rand() * Math.PI * 2,
        tint: new THREE.Color().setHSL(0.26 + rand() * 0.05, 0.22, 0.78 + rand() * 0.28),
      });
    }
  }

  let fernAttempts = 0;
  while (fernSpots.length < targetFerns && fernAttempts < 4500) {
    fernAttempts++;
    const s = ALL_FOOTPATH_SAMPLES[Math.floor(rand() * ALL_FOOTPATH_SAMPLES.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = FOOTPATH_WIDTH * 0.5 + 0.5 + rand() * 28.0;
    const fx = s.x + s.nx * dist * side + (rand() - 0.5) * 8;
    const fz = s.z + s.nz * dist * side + (rand() - 0.5) * 8;
    if (getClosestFootpathDistSq(fx, fz) < (FOOTPATH_WIDTH * 0.5 + 0.4) ** 2) continue;
    const fy = dataset.getHeightAt(fx, fz);
    if (fy < 18 || fy > 175) continue;
    dataset.getNormalAt(fx, fz, tmpNormal);
    if (tmpNormal.y < 0.82) continue;
    fernSpots.push({
      x: fx,
      y: fy - 0.05,
      z: fz,
      scale: 0.65 + rand() * 0.95,
      rotY: rand() * Math.PI * 2,
      tint: new THREE.Color().setHSL(0.26 + rand() * 0.06, 0.2 + rand() * 0.14, 0.76 + rand() * 0.3),
    });
  }

  if (fernSpots.length > 0) {
    const fernInst = new THREE.InstancedMesh(fernGeo, fernMat, fernSpots.length);
    fernInst.receiveShadow = false;
    fernSpots.forEach((f, idx) => {
      dummy.position.set(f.x, f.y, f.z);
      dummy.rotation.set(0, f.rotY, 0);
      dummy.scale.setScalar(f.scale);
      dummy.updateMatrix();
      fernInst.setMatrixAt(idx, dummy.matrix);
      fernInst.setColorAt(idx, f.tint);
    });
    fernInst.instanceMatrix.needsUpdate = true;
    if (fernInst.instanceColor) fernInst.instanceColor.needsUpdate = true;
    fernInst.computeBoundingSphere();
    fernInst.matrixAutoUpdate = false;
    fernInst.updateMatrix();
    group.add(fernInst);
  }

  // 6. Wild Swaying Grass Tufts
  const grassGeo = createGrassTuftGeometry();
  const grassMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.0,
    side: THREE.DoubleSide,
  });
  grassMat.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uWindTime;
        varying float vGrassTip;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vGrassTip = uv.y;
        #ifdef USE_INSTANCING
          vec2 gInstXZ = instanceMatrix[3].xz;
        #else
          vec2 gInstXZ = vec2(0.0);
        #endif
        float gSway = sin(uWindTime * 2.1 + gInstXZ.x * 0.45 + gInstXZ.y * 0.37) * 0.14 * uv.y * uv.y;
        transformed.x += gSway;
        transformed.z += gSway * 0.55;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying float vGrassTip;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 baseCol = vec3(0.14, 0.27, 0.08);
        vec3 tipCol = vec3(0.42, 0.58, 0.19);
        diffuseColor.rgb *= mix(baseCol, tipCol, smoothstep(0.0, 1.0, vGrassTip));`,
      );
  };
  grassMat.customProgramCacheKey = () => 'forest-grass-tuft-v1';
  disposables.push(grassGeo, grassMat);

  const grassTarget = highQuality ? 1050 : 580;
  const grassSpots: Array<{ x: number; y: number; z: number; scale: number; rotY: number; tint: THREE.Color }> = [];
  let gAttempts = 0;
  while (grassSpots.length < grassTarget && gAttempts < 8000) {
    gAttempts++;
    const s = ALL_FOOTPATH_SAMPLES[Math.floor(rand() * ALL_FOOTPATH_SAMPLES.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const dist = FOOTPATH_WIDTH * 0.46 + rand() * 26.0;
    const gx = s.x + s.nx * dist * side + (rand() - 0.5) * 6;
    const gz = s.z + s.nz * dist * side + (rand() - 0.5) * 6;
    if (getClosestFootpathDistSq(gx, gz) < (FOOTPATH_WIDTH * 0.44) ** 2) continue;
    const gy = dataset.getHeightAt(gx, gz);
    if (gy < 18 || gy > 165) continue;
    dataset.getNormalAt(gx, gz, tmpNormal);
    if (tmpNormal.y < 0.85) continue;
    grassSpots.push({
      x: gx,
      y: gy - 0.03,
      z: gz,
      scale: 0.75 + rand() * 1.15,
      rotY: rand() * Math.PI * 2,
      tint: new THREE.Color().setHSL(0.24 + rand() * 0.05, 0.15, 0.82 + rand() * 0.25),
    });
  }

  if (grassSpots.length > 0) {
    const grassInst = new THREE.InstancedMesh(grassGeo, grassMat, grassSpots.length);
    grassInst.receiveShadow = false;
    grassSpots.forEach((g, idx) => {
      dummy.position.set(g.x, g.y, g.z);
      dummy.rotation.set(0, g.rotY, 0);
      dummy.scale.setScalar(g.scale);
      dummy.updateMatrix();
      grassInst.setMatrixAt(idx, dummy.matrix);
      grassInst.setColorAt(idx, g.tint);
    });
    grassInst.instanceMatrix.needsUpdate = true;
    if (grassInst.instanceColor) grassInst.instanceColor.needsUpdate = true;
    grassInst.computeBoundingSphere();
    grassInst.matrixAutoUpdate = false;
    grassInst.updateMatrix();
    group.add(grassInst);
  }

  // 7. 4 Woodland Mushroom Varieties
  const stemGeo = new THREE.CylinderGeometry(0.032, 0.048, 0.26, 7);
  stemGeo.translate(0, 0.13, 0);
  const stemMat = new THREE.MeshStandardMaterial({ color: 0xf1ece1, roughness: 0.72 });

  const amanitaCapGeo = new THREE.SphereGeometry(0.18, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.56);
  amanitaCapGeo.scale(1.1, 0.72, 1.1);
  amanitaCapGeo.translate(0, 0.24, 0);
  const amanitaTex = createAmanitaCapTexture();
  const amanitaMat = new THREE.MeshStandardMaterial({ map: amanitaTex, roughness: 0.45 });

  const orangeCapGeo = new THREE.ConeGeometry(0.14, 0.11, 10);
  orangeCapGeo.translate(0, 0.26, 0);
  const orangeMat = new THREE.MeshStandardMaterial({
    color: 0xf97316,
    emissive: 0xea580c,
    emissiveIntensity: 0.28,
    roughness: 0.38,
  });

  const whiteFunnelGeo = new THREE.CylinderGeometry(0.24, 0.06, 0.14, 12, 1, true);
  whiteFunnelGeo.translate(0, 0.22, 0);
  const whiteFunnelMat = new THREE.MeshStandardMaterial({
    color: 0xf5f5ef,
    roughness: 0.55,
    side: THREE.DoubleSide,
  });

  const blueCapGeo = new THREE.SphereGeometry(0.16, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  blueCapGeo.scale(1.1, 0.65, 1.1);
  blueCapGeo.translate(0, 0.24, 0);
  const blueMat = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x0284c7,
    emissiveIntensity: 0.45,
    roughness: 0.32,
  });

  disposables.push(
    stemGeo,
    stemMat,
    amanitaCapGeo,
    amanitaTex,
    amanitaMat,
    orangeCapGeo,
    orangeMat,
    whiteFunnelGeo,
    whiteFunnelMat,
    blueCapGeo,
    blueMat,
  );

  interface MushSpot {
    x: number;
    y: number;
    z: number;
    scale: number;
    rotY: number;
    tiltX: number;
  }
  const amanitas: MushSpot[] = [];
  const oranges: MushSpot[] = [];
  const funnels: MushSpot[] = [];
  const blues: MushSpot[] = [];

  for (const l of logAnchors) {
    for (let k = 0; k < (highQuality ? 5 : 3); k++) {
      const mx = l.x + (rand() - 0.5) * 3.8;
      const mz = l.z + (rand() - 0.5) * 3.8;
      if (getClosestFootpathDistSq(mx, mz) < (FOOTPATH_WIDTH * 0.5 + 0.4) ** 2) continue;
      const spot: MushSpot = {
        x: mx,
        y: dataset.getHeightAt(mx, mz) - 0.02,
        z: mz,
        scale: 0.8 + rand() * 0.8,
        rotY: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.22,
      };
      if (k % 3 === 0) amanitas.push(spot);
      else if (k % 3 === 1) oranges.push(spot);
      else funnels.push(spot);
    }
  }

  for (const st of stumpSpots) {
    for (let k = 0; k < (highQuality ? 4 : 2); k++) {
      const a = rand() * Math.PI * 2;
      const r = 0.55 + rand() * 1.1;
      const mx = st.x + Math.cos(a) * r;
      const mz = st.z + Math.sin(a) * r;
      oranges.push({
        x: mx,
        y: dataset.getHeightAt(mx, mz) - 0.02,
        z: mz,
        scale: 0.65 + rand() * 0.65,
        rotY: rand() * Math.PI * 2,
        tiltX: (rand() - 0.5) * 0.18,
      });
    }
  }

  for (let i = 0; i < (highQuality ? 40 : 20); i++) {
    const mx = 758 + rand() * 92;
    const mz = -182 + rand() * 88;
    if (getClosestFootpathDistSq(mx, mz) < (FOOTPATH_WIDTH * 0.5 + 0.4) ** 2) continue;
    const spot: MushSpot = {
      x: mx,
      y: dataset.getHeightAt(mx, mz) - 0.02,
      z: mz,
      scale: 0.85 + rand() * 0.85,
      rotY: rand() * Math.PI * 2,
      tiltX: (rand() - 0.5) * 0.15,
    };
    if (i % 2 === 0) blues.push(spot);
    else amanitas.push(spot);
  }

  const allStemSpots = [...amanitas, ...oranges, ...funnels, ...blues];
  if (allStemSpots.length > 0) {
    const stemInst = new THREE.InstancedMesh(stemGeo, stemMat, allStemSpots.length);
    allStemSpots.forEach((m, idx) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(m.tiltX, m.rotY, 0);
      dummy.scale.setScalar(m.scale);
      dummy.updateMatrix();
      stemInst.setMatrixAt(idx, dummy.matrix);
    });
    stemInst.instanceMatrix.needsUpdate = true;
    stemInst.computeBoundingSphere();
    stemInst.matrixAutoUpdate = false;
    stemInst.updateMatrix();
    group.add(stemInst);
  }

  const buildCapLayer = (list: MushSpot[], geo: THREE.BufferGeometry, mat: THREE.Material) => {
    if (list.length === 0) return;
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, idx) => {
      dummy.position.set(m.x, m.y, m.z);
      dummy.rotation.set(m.tiltX, m.rotY, 0);
      dummy.scale.setScalar(m.scale);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.matrixAutoUpdate = false;
    inst.updateMatrix();
    group.add(inst);
  };

  buildCapLayer(amanitas, amanitaCapGeo, amanitaMat);
  buildCapLayer(oranges, orangeCapGeo, orangeMat);
  buildCapLayer(funnels, whiteFunnelGeo, whiteFunnelMat);
  buildCapLayer(blues, blueCapGeo, blueMat);

  return {
    group,
    update: (elapsed: number) => {
      windUniform.value = elapsed;
      for (const f of animatedFlames) {
        const flicker = 0.85 + Math.sin(elapsed * 9.5 + f.phase) * 0.12 + Math.cos(elapsed * 14.3 + f.phase) * 0.08;
        f.outer.scale.set(0.95 + flicker * 0.08, flicker, 0.95 + flicker * 0.08);
        f.inner.scale.set(1, 0.9 + flicker * 0.18, 1);
        if (f.light) f.light.intensity = 12 * flicker;
      }
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
