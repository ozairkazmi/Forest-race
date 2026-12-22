import * as THREE from 'three';
import {
  FOOTPATH_WIDTH,
  FOREST_FOOTPATHS,
  WORLD_LANDMARKS,
} from '../shared/worldData';
import { Terrain3DDataset } from './terrainData';

export interface TrailVisualsHandle {
  group: THREE.Group;
  dispose: () => void;
}

function createFootpathPbrTextures(maxAniso: number): {
  albedoTex: THREE.CanvasTexture;
  roughnessTex: THREE.DataTexture;
  normalTex: THREE.DataTexture;
} {
  const w = 512;
  const h = 512;

  let seed = 918273;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const heightField = new Float32Array(w * h);
  const puddleField = new Float32Array(w * h);

  for (let y = 0; y < h; y++) {
    const v = (y / h) * Math.PI * 2;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const edgeMask = Math.sin(u * Math.PI);

      // Natural meandering damp trail pockets & rain-soaked earth ruts
      const centerMeander = 0.5 + Math.sin(v * 2.0) * 0.08;
      const puddleMask = Math.exp(-Math.pow((u - centerMeander) * 5.2, 2));
      const waveV =
        Math.sin(v * 2.0 + 0.7) * 0.45 +
        Math.cos(v * 3.0 - u * 6.0) * 0.35 +
        Math.sin(v * 5.0 + u * 9.0) * 0.2;
      const puddle = Math.max(0, Math.min(1, puddleMask * 0.85 * (0.35 + 0.65 * waveV) - 0.28));
      puddleField[y * w + x] = puddle;

      const macroBump =
        Math.sin(v * 4.0 + u * 12.0) * 0.22 +
        Math.cos(v * 8.0 - u * 18.0) * 0.14;
      heightField[y * w + x] = 0.5 + macroBump * 0.25 * edgeMask - puddle * 0.28;
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Organic narrow forest footpath gradient blending softly into surrounding moss
  const grad = ctx.createLinearGradient(0, 0, w, 0);
  grad.addColorStop(0.0, 'rgba(50, 44, 28, 0.0)');
  grad.addColorStop(0.18, 'rgba(72, 60, 38, 0.65)');
  grad.addColorStop(0.35, 'rgba(98, 78, 50, 0.88)');
  grad.addColorStop(0.5, 'rgba(110, 88, 56, 0.92)');
  grad.addColorStop(0.65, 'rgba(98, 78, 50, 0.88)');
  grad.addColorStop(0.82, 'rgba(72, 60, 38, 0.65)');
  grad.addColorStop(1.0, 'rgba(50, 44, 28, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Soil clods, moss encroaching on trail borders, and pebble speckles
  for (let i = 0; i < 3600; i++) {
    const px = 48 + rand() * (w - 96);
    const py = rand() * h;
    const rad = 1.0 + rand() * 3.6;
    const edgeFactor = Math.abs(px / w - 0.5) * 2;
    if (edgeFactor > 0.54 && rand() < 0.52) {
      ctx.fillStyle = 'rgba(52, 84, 34, 0.36)';
    } else if (rand() < 0.36) {
      ctx.fillStyle = 'rgba(42, 31, 20, 0.35)';
    } else {
      ctx.fillStyle = 'rgba(142, 118, 84, 0.24)';
    }
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Scattered fallen forest leaves & needles along footpath shoulders
  for (let i = 0; i < 420; i++) {
    const px = 64 + rand() * (w - 128);
    const py = rand() * h;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(rand() * Math.PI);
    ctx.fillStyle = i % 3 === 0 ? 'rgba(148, 86, 36, 0.5)' : 'rgba(176, 126, 48, 0.38)';
    ctx.fillRect(-3.2, -1.1, 6.4, 2.2);
    ctx.restore();
  }

  const imgData = ctx.getImageData(0, 0, w, h);
  const pxData = imgData.data;
  const rghBytes = new Uint8Array(w * h * 4);
  const nrmBytes = new Uint8Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const p = puddleField[idx];
      const grain = (rand() - 0.5) * 0.08;
      heightField[idx] += grain;

      const wetDark = 1.0 - p * 0.42;
      pxData[idx * 4] = Math.round(pxData[idx * 4] * wetDark);
      pxData[idx * 4 + 1] = Math.round(pxData[idx * 4 + 1] * wetDark);
      pxData[idx * 4 + 2] = Math.round(pxData[idx * 4 + 2] * (wetDark * 0.96));

      const rgh = Math.max(0.06, Math.min(0.98, 0.92 - p * 0.85 + grain * 0.4));
      const rByte = Math.round(rgh * 255);
      rghBytes[idx * 4] = rByte;
      rghBytes[idx * 4 + 1] = rByte;
      rghBytes[idx * 4 + 2] = rByte;
      rghBytes[idx * 4 + 3] = 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);

  for (let y = 0; y < h; y++) {
    const ym = (y - 1 + h) % h;
    const yp = (y + 1) % h;
    for (let x = 0; x < w; x++) {
      const xm = Math.max(0, x - 1);
      const xp = Math.min(w - 1, x + 1);
      const dx = (heightField[y * w + xp] - heightField[y * w + xm]) * 2.8;
      const dy = (heightField[yp * w + x] - heightField[ym * w + x]) * 2.8;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(dx, dy, nz);
      const idx = (y * w + x) * 4;
      nrmBytes[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      nrmBytes[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      nrmBytes[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      nrmBytes[idx + 3] = 255;
    }
  }

  const albedoTex = new THREE.CanvasTexture(canvas);
  albedoTex.colorSpace = THREE.SRGBColorSpace;
  albedoTex.wrapS = THREE.ClampToEdgeWrapping;
  albedoTex.wrapT = THREE.RepeatWrapping;
  albedoTex.anisotropy = maxAniso;

  const roughnessTex = new THREE.DataTexture(rghBytes, w, h, THREE.RGBAFormat);
  roughnessTex.wrapS = THREE.ClampToEdgeWrapping;
  roughnessTex.wrapT = THREE.RepeatWrapping;
  roughnessTex.minFilter = THREE.LinearMipmapLinearFilter;
  roughnessTex.magFilter = THREE.LinearFilter;
  roughnessTex.generateMipmaps = true;
  roughnessTex.anisotropy = maxAniso;
  roughnessTex.needsUpdate = true;

  const normalTex = new THREE.DataTexture(nrmBytes, w, h, THREE.RGBAFormat);
  normalTex.wrapS = THREE.ClampToEdgeWrapping;
  normalTex.wrapT = THREE.RepeatWrapping;
  normalTex.minFilter = THREE.LinearMipmapLinearFilter;
  normalTex.magFilter = THREE.LinearFilter;
  normalTex.generateMipmaps = true;
  normalTex.anisotropy = maxAniso;
  normalTex.needsUpdate = true;

  return { albedoTex, roughnessTex, normalTex };
}

export function createTrailVisuals(
  dataset: Terrain3DDataset,
  renderer: THREE.WebGLRenderer,
  highQuality: boolean,
): TrailVisualsHandle {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());

  const trailTextures = createFootpathPbrTextures(maxAniso);
  const trailMat = new THREE.MeshStandardMaterial({
    map: trailTextures.albedoTex,
    roughnessMap: trailTextures.roughnessTex,
    normalMap: trailTextures.normalTex,
    normalScale: new THREE.Vector2(0.85, 0.85),
    transparent: true,
    roughness: 1.0,
    metalness: 0.02,
    envMapIntensity: 1.25,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  disposables.push(
    trailTextures.albedoTex,
    trailTextures.roughnessTex,
    trailTextures.normalTex,
    trailMat,
  );

  // 1. Render subtle organic woodland footpaths across main forest + Northern Peninsula + Fjord Cove + Tunnel
  const slices = 5;
  const halfW = FOOTPATH_WIDTH * 0.5;
  const tmpNrm = new THREE.Vector3();

  for (const pathSamples of FOREST_FOOTPATHS) {
    const numSamples = pathSamples.length;
    if (numSamples < 2) continue;

    const positions = new Float32Array(numSamples * slices * 3);
    const normals = new Float32Array(numSamples * slices * 3);
    const uvs = new Float32Array(numSamples * slices * 2);

    let accumLen = 0;
    for (let i = 0; i < numSamples; i++) {
      const s = pathSamples[i];
      if (i > 0) {
        accumLen += Math.hypot(s.x - pathSamples[i - 1].x, s.z - pathSamples[i - 1].z);
      }
      for (let j = 0; j < slices; j++) {
        const frac = j / (slices - 1);
        const lateral = (frac - 0.5) * 2 * halfW;
        const wx = s.x + s.nx * lateral;
        const wz = s.z + s.nz * lateral;
        const wy = dataset.getHeightAt(wx, wz) + 0.05;
        dataset.getNormalAt(wx, wz, tmpNrm);

        const vIdx = i * slices + j;
        positions[vIdx * 3] = wx;
        positions[vIdx * 3 + 1] = wy;
        positions[vIdx * 3 + 2] = wz;

        normals[vIdx * 3] = tmpNrm.x;
        normals[vIdx * 3 + 1] = tmpNrm.y;
        normals[vIdx * 3 + 2] = tmpNrm.z;

        uvs[vIdx * 2] = frac;
        uvs[vIdx * 2 + 1] = accumLen * 0.075;
      }
    }

    const indices: number[] = [];
    for (let i = 0; i < numSamples - 1; i++) {
      for (let j = 0; j < slices - 1; j++) {
        const a = i * slices + j;
        const b = a + 1;
        const c = (i + 1) * slices + j;
        const d = c + 1;
        indices.push(a, c, b);
        indices.push(b, c, d);
      }
    }

    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    trailGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    trailGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    trailGeo.setIndex(indices);
    trailGeo.computeBoundingSphere();

    const mesh = new THREE.Mesh(trailGeo, trailMat);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    disposables.push(trailGeo);
  }

  // 2. Natural scattered mossy pebbles & trailside stones along footpaths
  let seed = 77315;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const pebbleGeo = new THREE.DodecahedronGeometry(0.24, 1);
  const pPos = pebbleGeo.attributes.position;
  for (let i = 0; i < pPos.count; i++) {
    pPos.setXYZ(i, pPos.getX(i) * 1.18, pPos.getY(i) * 0.62, pPos.getZ(i) * 0.94);
  }
  pebbleGeo.computeVertexNormals();

  const pebbleMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.04,
  });

  const allSamples = FOREST_FOOTPATHS.flat();
  const pebbleCount = highQuality ? 560 : 280;
  const pebbleInst = new THREE.InstancedMesh(pebbleGeo, pebbleMat, pebbleCount);
  pebbleInst.castShadow = false;
  pebbleInst.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  for (let i = 0; i < pebbleCount; i++) {
    const s = allSamples[Math.floor(rand() * allSamples.length)];
    const side = rand() < 0.5 ? -1 : 1;
    const lat = (halfW * 0.72 + rand() * 2.2) * side;
    const wx = s.x + s.nx * lat + (rand() - 0.5) * 1.4;
    const wz = s.z + s.nz * lat + (rand() - 0.5) * 1.4;
    const wy = dataset.getHeightAt(wx, wz) - 0.02;

    dummy.position.set(wx, wy, wz);
    dummy.rotation.set((rand() - 0.5) * 0.4, rand() * Math.PI * 2, (rand() - 0.5) * 0.4);
    const sc = 0.55 + Math.pow(rand(), 1.6) * 1.85;
    dummy.scale.set(sc * (0.85 + rand() * 0.35), sc * (0.65 + rand() * 0.45), sc * (0.85 + rand() * 0.35));
    dummy.updateMatrix();
    pebbleInst.setMatrixAt(i, dummy.matrix);

    if (rand() < 0.38) col.setHSL(0.26, 0.28, 0.26 + rand() * 0.14);
    else col.setHSL(0.08, 0.06, 0.34 + rand() * 0.22);
    pebbleInst.setColorAt(i, col);
  }
  pebbleInst.instanceMatrix.needsUpdate = true;
  if (pebbleInst.instanceColor) pebbleInst.instanceColor.needsUpdate = true;
  pebbleInst.computeBoundingSphere();
  pebbleInst.matrixAutoUpdate = false;
  pebbleInst.updateMatrix();
  group.add(pebbleInst);
  disposables.push(pebbleGeo, pebbleMat);

  // 3. Weathered wooden trail signposts at key landmarks & trail forks (no race arches or banners)
  const postGeo = new THREE.CylinderGeometry(0.11, 0.14, 2.2, 7);
  postGeo.translate(0, 1.1, 0);
  const armGeo = new THREE.BoxGeometry(0.95, 0.22, 0.09);
  armGeo.translate(0.32, 1.82, 0);
  const signWoodMat = new THREE.MeshStandardMaterial({ color: 0x523a26, roughness: 0.92 });
  disposables.push(postGeo, armGeo, signWoodMat);

  const forkPositions = [
    { x: 446, z: 344, yaw: -0.7 },
    { x: 332, z: -48, yaw: 0.1 },
    { x: 562, z: 374, yaw: 0.5 },
    { x: 786, z: -152, yaw: -1.1 },
  ];
  for (const lm of WORLD_LANDMARKS.slice(0, 4)) {
    forkPositions.push({ x: lm.x + 6.5, z: lm.z + 4.5, yaw: 0.8 });
  }

  for (const fp of forkPositions) {
    const sy = dataset.getHeightAt(fp.x, fp.z) - 0.1;
    const signGroup = new THREE.Group();
    signGroup.position.set(fp.x, sy, fp.z);
    signGroup.rotation.y = fp.yaw;
    const post = new THREE.Mesh(postGeo, signWoodMat);
    post.castShadow = highQuality;
    const arm = new THREE.Mesh(armGeo, signWoodMat);
    arm.castShadow = highQuality;
    signGroup.add(post, arm);
    signGroup.updateMatrix();
    signGroup.matrixAutoUpdate = false;
    group.add(signGroup);
  }

  return {
    group,
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
