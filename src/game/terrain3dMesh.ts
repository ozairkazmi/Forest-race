import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { REGION_SIZE, Terrain3DDataset } from './terrainData';

export interface WaterAtmosphereState {
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  skyTop: THREE.Color;
  skyHorizon: THREE.Color;
  fogColor: THREE.Color;
  fogDensity: number;
}

export interface Terrain3DWorld {
  group: THREE.Group;
  waterMesh: THREE.Mesh;
  update: (elapsed: number, atmo?: WaterAtmosphereState) => void;
  dispose: () => void;
}

function createMacroNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  const hash = (x: number, y: number) => {
    const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const sampleSmooth = (u: number, v: number, freq: number) => {
    const x = u * freq;
    const y = v * freq;
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const x0 = ((ix % freq) + freq) % freq;
    const x1 = (((ix + 1) % freq) + freq) % freq;
    const y0 = ((iy % freq) + freq) % freq;
    const y1 = (((iy + 1) % freq) + freq) % freq;
    const n00 = hash(x0, y0);
    const n10 = hash(x1, y0);
    const n01 = hash(x0, y1);
    const n11 = hash(x1, y1);
    return (n00 + (n10 - n00) * sx) * (1 - sy) + (n01 + (n11 - n01) * sx) * sy;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const v = y / size;
      // R: broad macro forest variation, G: moss clump noise, B: damp earth / leaf-litter noise
      const rVal =
        sampleSmooth(u, v, 6) * 0.55 +
        sampleSmooth(u, v, 12) * 0.3 +
        sampleSmooth(u, v, 24) * 0.15;
      const gVal =
        sampleSmooth(u, v, 10) * 0.5 +
        sampleSmooth(u, v, 22) * 0.32 +
        sampleSmooth(u, v, 44) * 0.18;
      const bVal =
        sampleSmooth(u, v, 14) * 0.45 +
        sampleSmooth(u, v, 32) * 0.35 +
        sampleSmooth(u, v, 64) * 0.2;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(0, Math.min(255, Math.round(rVal * 255)));
      data[idx + 1] = Math.max(0, Math.min(255, Math.round(gVal * 255)));
      data[idx + 2] = Math.max(0, Math.min(255, Math.round(bVal * 255)));
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function buildTerrainChunkGeometry(
  dataset: Terrain3DDataset,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  step: number,
): THREE.BufferGeometry {
  const cols = Math.floor((maxX - minX) / step) + 1;
  const rows = Math.floor((maxZ - minZ) / step) + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const tmpNormal = new THREE.Vector3();

  for (let r = 0; r < rows; r++) {
    const z = minZ + r * step;
    for (let c = 0; c < cols; c++) {
      const x = minX + c * step;
      const idx = r * cols + c;
      const y = dataset.getHeightAt(x, z);
      dataset.getNormalAt(x, z, tmpNormal);

      positions[idx * 3] = x;
      positions[idx * 3 + 1] = y;
      positions[idx * 3 + 2] = z;

      normals[idx * 3] = tmpNormal.x;
      normals[idx * 3 + 1] = tmpNormal.y;
      normals[idx * 3 + 2] = tmpNormal.z;

      uvs[idx * 2] = x / REGION_SIZE;
      uvs[idx * 2 + 1] = z / REGION_SIZE;
    }
  }

  const indices: number[] = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const xMid = minX + (c + 0.5) * step;
      const zMid = minZ + (r + 0.5) * step;
      if (dataset.isHoleAt(xMid, zMid)) continue;

      const a = r * cols + c;
      const b = a + 1;
      const d = (r + 1) * cols + c;
      const e = d + 1;

      indices.push(a, d, b);
      indices.push(b, d, e);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

function loadTexture(
  loader: THREE.TextureLoader,
  url: string,
  srgb: boolean,
  maxAniso: number,
): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.anisotropy = maxAniso;
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

function createTriplanarRockMaterial(
  rockAlbedo: THREE.Texture,
  rockNormalRough: THREE.Texture,
  macroNoise: THREE.Texture,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(0.84, 0.84, 0.83),
    roughness: 0.85,
    metalness: 0.02,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRockAlb = { value: rockAlbedo };
    shader.uniforms.uRockNrm = { value: rockNormalRough };
    shader.uniforms.uMossNoise = { value: macroNoise };
    shader.uniforms.uTriScale = { value: 0.02 };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vTriWorldPos;
        varying vec3 vTriWorldNormal;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 triWp = modelMatrix * vec4(transformed, 1.0);
        vTriWorldPos = triWp.xyz;
        vTriWorldNormal = normalize(mat3(modelMatrix) * objectNormal);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uRockAlb;
        uniform sampler2D uRockNrm;
        uniform sampler2D uMossNoise;
        uniform float uTriScale;
        varying vec3 vTriWorldPos;
        varying vec3 vTriWorldNormal;

        vec4 sampleTriplanar(sampler2D tex, vec3 wp, vec3 wnorm, float scale) {
          vec3 blend = pow(abs(wnorm), vec3(6.0));
          blend /= max(blend.x + blend.y + blend.z, 1e-5);
          vec4 tx = texture2D(tex, wp.zy * scale);
          vec4 ty = texture2D(tex, wp.xz * scale);
          vec4 tz = texture2D(tex, wp.xy * scale);
          return tx * blend.x + ty * blend.y + tz * blend.z;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 rockWN = normalize(vTriWorldNormal);
        vec4 rockAlbSample = sampleTriplanar(uRockAlb, vTriWorldPos, rockWN, uTriScale);
        float mossNoiseVal = texture2D(uMossNoise, vTriWorldPos.xz * 0.08).g;
        float topMoss = smoothstep(0.42, 0.84, rockWN.y + (mossNoiseVal - 0.5) * 0.35);
        // Only moss boulders on forest plateau (< 130m elevation), keep tunnel & high peaks rocky
        float mossElevMask = smoothstep(135.0, 108.0, vTriWorldPos.y) * smoothstep(25.0, 50.0, vTriWorldPos.y);
        float mossAmt = clamp(topMoss * mossElevMask * 0.78, 0.0, 0.85);
        vec3 velvetMoss = vec3(0.11, 0.24, 0.07) * (0.75 + 0.5 * mossNoiseVal);
        diffuseColor.rgb = mix(diffuseColor.rgb * rockAlbSample.rgb, velvetMoss, mossAmt);`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec4 rockNrmSample = sampleTriplanar(uRockNrm, vTriWorldPos, normalize(vTriWorldNormal), uTriScale);
        roughnessFactor = clamp(mix(rockNrmSample.a * 0.94, 0.96, mossAmt), 0.22, 0.98);`,
      );
  };
  mat.customProgramCacheKey = () => 'terrain3d-triplanar-mossy-rock-v2';
  return mat;
}

// Scenic shallow woodland creek crossing the East Gorge dip (~x=798, z=-141), inspired by reference image 5
function buildWoodlandStream(
  dataset: Terrain3DDataset,
  disposables: { dispose: () => void }[],
): {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
    uSkyTop: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
    uFogDensity: { value: number };
  };
} {
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(736, 0, -212),
    new THREE.Vector3(764, 0, -176),
    new THREE.Vector3(792, 0, -148),
    new THREE.Vector3(818, 0, -124),
    new THREE.Vector3(846, 0, -96),
    new THREE.Vector3(878, 0, -68),
  ]);

  const lenSteps = 120;
  const widthSteps = 10;
  const halfWidth = 4.6;
  const pts = curve.getSpacedPoints(lenSteps);
  const positions = new Float32Array((lenSteps + 1) * widthSteps * 3);
  const uvs = new Float32Array((lenSteps + 1) * widthSteps * 2);

  for (let i = 0; i <= lenSteps; i++) {
    const p = pts[i];
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(lenSteps, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len;
    const nz = dx / len;

    // Natural widening across the sunlit ford crossing
    const centerFrac = Math.sin((i / lenSteps) * Math.PI);
    const localHalfW = halfWidth * (0.68 + 0.56 * centerFrac);

    for (let j = 0; j < widthSteps; j++) {
      const frac = j / (widthSteps - 1);
      const lat = (frac - 0.5) * 2 * localHalfW;
      const wx = p.x + nx * lat;
      const wz = p.z + nz * lat;
      const edgeDip = Math.abs(frac - 0.5) * 2;
      const wy = dataset.getHeightAt(wx, wz) + 0.14 - edgeDip * edgeDip * 0.11;

      const idx = i * widthSteps + j;
      positions[idx * 3] = wx;
      positions[idx * 3 + 1] = wy;
      positions[idx * 3 + 2] = wz;
      uvs[idx * 2] = frac;
      uvs[idx * 2 + 1] = (i / lenSteps) * 18.0;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < lenSteps; i++) {
    for (let j = 0; j < widthSteps - 1; j++) {
      const a = i * widthSteps + j;
      const b = a + 1;
      const c = (i + 1) * widthSteps + j;
      const d = c + 1;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const uniforms = {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0.66, 0.56, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.94, 0.82) },
    uSkyTop: { value: new THREE.Color(0.26, 0.56, 0.88) },
    uSkyHorizon: { value: new THREE.Color(0.76, 0.86, 0.84) },
    uFogColor: { value: new THREE.Color(0x9cbec2) },
    uFogDensity: { value: 0.00068 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    vertexShader: `
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vBaseNormal;
      varying float vFogDepth;

      void main() {
        vUv = uv;
        vec3 pos = position;
        float edgeMask = smoothstep(0.0, 0.25, uv.x) * smoothstep(1.0, 0.75, uv.x);
        float swell = sin(uv.y * 5.2 - uTime * 3.1 + sin(uv.x * 6.0) * 1.4) * 0.032;
        swell += cos(uv.y * 9.6 - uTime * 4.2 + uv.x * 5.0) * 0.016;
        pos.y += swell * edgeMask;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vBaseNormal = normalize(mat3(modelMatrix) * normal);
        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vBaseNormal;
      varying float vFogDepth;

      float waveHeight(vec2 p, float t) {
        float w = 0.0;
        w += sin(p.y * 2.1 - t * 3.4 + sin(p.x * 1.7 + t * 0.8) * 1.2) * 0.42;
        w += sin((p.x * 1.3 + p.y * 2.4) * 1.9 - t * 4.2) * 0.26;
        w += cos((p.x * -1.8 + p.y * 1.9) * 2.8 - t * 5.0) * 0.17;
        w += sin((p.x * 3.2 - p.y * 3.6) * 2.4 - t * 6.1) * 0.10;
        w += cos((p.x * -4.1 + p.y * 4.7) * 2.9 - t * 7.4) * 0.05;
        return w;
      }

      void main() {
        float centerDist = abs(vUv.x - 0.5) * 2.0;
        float bankMask = 1.0 - smoothstep(0.56, 1.0, centerDist);
        if (bankMask <= 0.005) discard;

        vec2 p = vec2(vUv.x * 4.5, vUv.y * 3.6);
        float eps = 0.07;
        float hC = waveHeight(p, uTime);
        float hX = waveHeight(p + vec2(eps, 0.0), uTime);
        float hY = waveHeight(p + vec2(0.0, eps), uTime);
        vec3 rippleN = normalize(vec3((hC - hX) * 2.4, 1.0, (hC - hY) * 2.4));
        vec3 N = normalize(vBaseNormal + vec3(rippleN.x, 0.0, rippleN.z) * 0.52);

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        float ndv = max(0.001, dot(N, V));
        float fresnel = clamp(0.04 + 0.96 * pow(1.0 - ndv, 4.2), 0.04, 0.92);

        // Teal-emerald shallow stream palette with sunlit caustic ribbons
        float causticA = abs(sin((p.x * 3.8 + hC * 1.4) + uTime * 1.6) * cos((p.y * 3.2 - hC * 1.1) - uTime * 2.2));
        float causticB = abs(sin((p.x * -4.4 + p.y * 2.9) - uTime * 2.7));
        float caustic = pow(clamp(1.0 - min(causticA, causticB), 0.0, 1.0), 3.6);

        vec3 deepCreek = vec3(0.028, 0.23, 0.28);
        vec3 shallowCreek = vec3(0.09, 0.52, 0.58);
        vec3 waterCol = mix(shallowCreek, deepCreek, smoothstep(0.95, 0.1, centerDist));
        waterCol += vec3(0.18, 0.62, 0.64) * caustic * (0.28 + 0.22 * bankMask);

        vec3 R = reflect(-V, N);
        vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y, 0.0, 1.0), 0.55));
        vec3 col = mix(waterCol, skyRefl, fresnel * 0.58);

        // Dual-lobe crisp sparkling glints across ripples
        float ndh = max(0.0, dot(N, H));
        float sparkleSharp = pow(ndh, 320.0) * 3.8;
        float sparkleMid = pow(ndh, 48.0) * 0.42;
        col += uSunColor * (sparkleSharp + sparkleMid);

        // Lacy rapid foam near banks and wave crests
        float crestFoam = smoothstep(0.54, 0.88, hC) * (0.35 + 0.45 * centerDist);
        float bankFoam = smoothstep(0.55, 0.92, centerDist) * smoothstep(0.15, 0.72, hC + 0.35) * 0.55;
        float foam = clamp(crestFoam + bankFoam, 0.0, 0.82);
        col = mix(col, vec3(0.84, 0.95, 0.96), foam * 0.65);

        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        float alpha = bankMask * mix(0.68, 0.9, clamp(fresnel * 0.6 + foam * 0.4, 0.0, 1.0));
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = false;
  mesh.renderOrder = 2;
  disposables.push(geo, mat);
  return { mesh, uniforms };
}

export async function createTerrain3DWorld(
  dataset: Terrain3DDataset,
  renderer: THREE.WebGLRenderer,
  highQuality: boolean,
): Promise<Terrain3DWorld> {
  const group = new THREE.Group();
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const texLoader = new THREE.TextureLoader();

  // Load exact original Terrain3D full-resolution textures
  const [cliffAlb, cliffNrm, grassAlb, grassNrm] = await Promise.all([
    loadTexture(texLoader, '/assets/terrain3d/textures/rock023_alb_ht.png', true, maxAniso),
    loadTexture(texLoader, '/assets/terrain3d/textures/rock023_nrm_rgh.png', false, maxAniso),
    loadTexture(texLoader, '/assets/terrain3d/textures/ground037_alb_ht.png', true, maxAniso),
    loadTexture(texLoader, '/assets/terrain3d/textures/ground037_nrm_rgh.png', false, maxAniso),
  ]);

  const macroNoiseTex = createMacroNoiseTexture();

  // Terrain3D Material faithful to M_terrain.tres + assets.tres + hyper-realistic moss/loam enrichment
  const terrainMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 1.0,
    metalness: 0.0,
  });

  terrainMat.onBeforeCompile = (shader) => {
    shader.uniforms.uCliffAlb = { value: cliffAlb };
    shader.uniforms.uCliffNrm = { value: cliffNrm };
    shader.uniforms.uGrassAlb = { value: grassAlb };
    shader.uniforms.uGrassNrm = { value: grassNrm };
    shader.uniforms.uControlMaps = { value: dataset.controlArrayTex };
    shader.uniforms.uColorMaps = { value: dataset.colorArrayTex };
    shader.uniforms.uMacroNoise = { value: macroNoiseTex };
    shader.uniforms.uGrassTint = { value: new THREE.Color(0.66, 0.77, 0.63) };
    shader.uniforms.uMacro1 = { value: new THREE.Color(0.84, 0.87, 0.85) };
    shader.uniforms.uMacro2 = { value: new THREE.Color(0.89, 0.87, 0.79) };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vT3DWorldPos;
        varying vec3 vT3DWorldNormal;
        varying vec3 vT3DViewNorm;
        varying vec3 vT3DViewTang;
        varying vec3 vT3DViewBitan;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 t3dWp = modelMatrix * vec4(transformed, 1.0);
        vT3DWorldPos = t3dWp.xyz;
        vec3 t3dWn = normalize(mat3(modelMatrix) * objectNormal);
        vT3DWorldNormal = t3dWn;
        vec3 refAxis = abs(t3dWn.z) < 0.99 ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0);
        vec3 wTang = normalize(cross(t3dWn, refAxis));
        vec3 wBitan = normalize(cross(t3dWn, wTang));
        vT3DViewNorm = normalize((viewMatrix * vec4(t3dWn, 0.0)).xyz);
        vT3DViewTang = normalize((viewMatrix * vec4(wTang, 0.0)).xyz);
        vT3DViewBitan = normalize((viewMatrix * vec4(wBitan, 0.0)).xyz);`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uCliffAlb;
        uniform sampler2D uCliffNrm;
        uniform sampler2D uGrassAlb;
        uniform sampler2D uGrassNrm;
        uniform highp sampler2DArray uControlMaps;
        uniform sampler2DArray uColorMaps;
        uniform sampler2D uMacroNoise;
        uniform vec3 uGrassTint;
        uniform vec3 uMacro1;
        uniform vec3 uMacro2;

        varying vec3 vT3DWorldPos;
        varying vec3 vT3DWorldNormal;
        varying vec3 vT3DViewNorm;
        varying vec3 vT3DViewTang;
        varying vec3 vT3DViewBitan;

        mat2 t3dRot(float angle) {
          float c = cos(angle), s = sin(angle);
          return mat2(vec2(c, s), vec2(-s, c));
        }

        int getRegionLayer(vec2 worldXZ) {
          float rz = floor(worldXZ.y / 1024.0);
          if (rz >= -0.5) return 0;
          if (rz >= -1.5) return 1;
          if (rz >= -2.5) return 2;
          return -1;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec2 wXZ = vT3DWorldPos.xz;
        vec3 wNrm = normalize(vT3DWorldNormal);
        int layer = getRegionLayer(wXZ);
        vec2 regOrigin = vec2(0.0, floor(wXZ.y / 1024.0) * 1024.0);
        vec2 regUV = clamp((wXZ - regOrigin) / 1024.0, vec2(0.0005), vec2(0.9995));

        vec4 colorMapSample = layer >= 0
          ? texture(uColorMaps, vec3(regUV, float(layer)))
          : vec4(1.0, 1.0, 1.0, 0.5);

        float autoBlend = clamp(0.45 * 2.0 * (wNrm.y - 1.0) + 1.0 - 0.05 * 0.01 * vT3DWorldPos.y, 0.0, 1.0);
        float grassWeight = autoBlend;

        if (layer >= 0) {
          vec4 cRaw = texture(uControlMaps, vec3(regUV, float(layer)));
          uint ctrl = uint(round(cRaw.r * 255.0))
            | (uint(round(cRaw.g * 255.0)) << 8u)
            | (uint(round(cRaw.b * 255.0)) << 16u)
            | (uint(round(cRaw.a * 255.0)) << 24u);
          bool isAuto = (ctrl & 1u) != 0u;
          if (!isAuto) {
            int baseId = int((ctrl >> 27u) & 0x1Fu);
            int overId = int((ctrl >> 22u) & 0x1Fu);
            float blendVal = float((ctrl >> 14u) & 0xFFu) / 255.0;
            float wBase = baseId == 1 ? (1.0 - blendVal) : 0.0;
            float wOver = overId == 1 ? blendVal : 0.0;
            grassWeight = clamp(wBase + wOver, 0.0, 1.0);
          }
        }

        float camDist = length(vViewPosition);
        float farMix = smoothstep(75.0, 210.0, camDist);

        // Original Ground037 grass with dual-scale + rotated micro-detail layer
        vec2 grassUvNear = (wXZ * 0.14) * t3dRot(0.161);
        vec2 grassUvFar = (wXZ * 0.036) * t3dRot(0.161);
        vec4 grassNear = texture2D(uGrassAlb, grassUvNear);
        vec4 grassFar = texture2D(uGrassAlb, grassUvFar);
        vec4 grassAlbSample = mix(grassNear, grassFar * 0.86, farMix);
        grassAlbSample.rgb *= uGrassTint;

        // Forest-floor organic moss & needle-litter micro-variation (matches lush woodland references)
        vec3 floorNoise = texture2D(uMacroNoise, wXZ * 0.025).rgb;
        float fineNoise = texture2D(uMacroNoise, wXZ * 0.095).g;
        float forestPlateauMask = smoothstep(35.0, 75.0, vT3DWorldPos.y) * smoothstep(138.0, 112.0, vT3DWorldPos.y);
        float mossPatch = smoothstep(0.44, 0.78, floorNoise.g * 0.68 + fineNoise * 0.32) * forestPlateauMask;
        float needleLitter = smoothstep(0.58, 0.88, floorNoise.b) * forestPlateauMask;
        vec3 richMossTint = mix(grassAlbSample.rgb, grassAlbSample.rgb * vec3(0.76, 0.98, 0.56), mossPatch * 0.65);
        grassAlbSample.rgb = mix(richMossTint, richMossTint * vec3(0.95, 0.78, 0.55), needleLitter * 0.38);

        // Original Rock023 cliff with triplanar projection so sheer walls look razor sharp
        vec2 cliffUvPlanar = wXZ * 0.065;
        vec2 cliffUvSideX = vT3DWorldPos.zy * 0.055;
        vec2 cliffUvSideZ = vT3DWorldPos.xy * 0.055;
        vec3 cliffBlend = pow(abs(wNrm), vec3(4.0));
        cliffBlend /= max(cliffBlend.x + cliffBlend.y + cliffBlend.z, 1e-5);
        vec4 cliffAlbSample =
          texture2D(uCliffAlb, cliffUvSideX) * cliffBlend.x +
          texture2D(uCliffAlb, cliffUvPlanar) * cliffBlend.y +
          texture2D(uCliffAlb, cliffUvSideZ) * cliffBlend.z;

        // Subtle moss on upper-facing cliff ledges
        float ledgeMoss = smoothstep(0.62, 0.9, wNrm.y) * mossPatch * 0.55;
        cliffAlbSample.rgb = mix(cliffAlbSample.rgb, vec3(0.14, 0.25, 0.09), ledgeMoss);

        float wGrass = grassWeight;
        float wCliff = 1.0 - grassWeight;
        float hGrass = exp2(20.0 * log2(max(wGrass + grassAlbSample.a * 0.45, 1e-4)));
        float hCliff = exp2(20.0 * log2(max(wCliff + cliffAlbSample.a * 0.45, 1e-4)));
        float hNorm = 1.0 / max(hGrass + hCliff, 1e-6);
        float finalGrassFactor = hGrass * hNorm;

        vec3 terrainAlbedo = mix(cliffAlbSample.rgb, grassAlbSample.rgb, finalGrassFactor);

        // Macro variation
        float n1 = texture2D(uMacroNoise, (wXZ * 0.004 + vec2(0.5)) * t3dRot(0.1)).r;
        float n2 = texture2D(uMacroNoise, wXZ * 0.0076).r;
        vec3 macroV = mix(uMacro1, vec3(1.0), n1) * mix(uMacro2, vec3(1.0), n2);
        macroV = mix(vec3(1.0), macroV, clamp(wNrm.y + 0.333, 0.0, 1.0));

        diffuseColor.rgb *= terrainAlbedo * colorMapSample.rgb * macroV;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        vec4 gNrmRgh = texture2D(uGrassNrm, (wXZ * 0.14) * t3dRot(0.161));
        vec4 cNrmRgh = texture2D(uCliffNrm, wXZ * 0.065);
        float dampFloor = smoothstep(0.66, 0.9, floorNoise.b) * smoothstep(0.92, 0.99, wNrm.y) * forestPlateauMask;
        float baseRgh = mix(clamp(cNrmRgh.a - 0.05, 0.25, 1.0), gNrmRgh.a, finalGrassFactor);
        roughnessFactor = clamp(mix(baseRgh + (colorMapSample.a - 0.5) * 1.1, 0.34, dampFloor * 0.45), 0.2, 0.98);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        vec3 gTsNrm = gNrmRgh.xyz * 2.0 - 1.0;
        vec3 cTsNrm = cNrmRgh.xyz * 2.0 - 1.0;
        vec3 blendedTsNrm = normalize(mix(cTsNrm * vec3(1.5, 1.5, 1.0), gTsNrm * vec3(1.45, 1.45, 1.0), finalGrassFactor));
        normal = normalize(vT3DViewTang * blendedTsNrm.x + vT3DViewBitan * blendedTsNrm.y + vT3DViewNorm * blendedTsNrm.z);`,
      );
  };
  terrainMat.customProgramCacheKey = () => 'terrain3d-pbr-forest-v2';

  const disposables: { dispose: () => void }[] = [
    cliffAlb,
    cliffNrm,
    grassAlb,
    grassNrm,
    macroNoiseTex,
    terrainMat,
  ];

  // Split the core valley into a 3x3 grid so GPU frustum culling skips off-screen terrain chunks
  const coreStep = highQuality ? 2.5 : 4;
  const xs = [180, 434, 688, 940];
  const zs = [-280, -6, 268, 540];
  const chunks: Array<{ minX: number; maxX: number; minZ: number; maxZ: number; step: number }> = [];
  for (let zi = 0; zi < 3; zi++) {
    for (let xi = 0; xi < 3; xi++) {
      // Highest resolution right in the main valley around spawn/treehouse/rover
      const isHeroCenter = xi === 1 && zi >= 1;
      chunks.push({
        minX: xs[xi],
        maxX: xs[xi + 1],
        minZ: zs[zi],
        maxZ: zs[zi + 1],
        step: highQuality && isHeroCenter ? 2 : coreStep,
      });
    }
  }
  chunks.push(
    { minX: 0, maxX: 180, minZ: -1024, maxZ: 1024, step: 10 },
    { minX: 940, maxX: 1024, minZ: -1024, maxZ: 1024, step: 10 },
    { minX: 180, maxX: 940, minZ: -1024, maxZ: -280, step: 8 },
    { minX: 180, maxX: 940, minZ: 540, maxZ: 1024, step: 8 },
    { minX: 0, maxX: 1024, minZ: -2048, maxZ: -1024, step: 20 },
  );

  for (const cfg of chunks) {
    const geo = buildTerrainChunkGeometry(dataset, cfg.minX, cfg.maxX, cfg.minZ, cfg.maxZ, cfg.step);
    const mesh = new THREE.Mesh(geo, terrainMat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    group.add(mesh);
    disposables.push(geo);
  }

  // Bake compact 256x256 shoreline depth map from Terrain3D heightfield for realistic foam & turquoise shallows
  const depthSize = 256;
  const depthData = new Uint8Array(depthSize * depthSize * 4);
  const seaLevel = 5.0;
  for (let iz = 0; iz < depthSize; iz++) {
    const wz = -1024 + (iz / (depthSize - 1)) * 2048;
    for (let ix = 0; ix < depthSize; ix++) {
      const wx = (ix / (depthSize - 1)) * 1024;
      const elev = dataset.getHeightAt(wx, wz);
      const rawDepth = Math.max(0, Math.min(28, seaLevel - elev));
      const dByte = Math.round((rawDepth / 28) * 255);
      // Mark land pixels (elev > seaLevel) cleanly in G channel for crisp shoreline mask
      const shoreByte = elev >= seaLevel - 0.15 ? 255 : 0;
      const idx = (iz * depthSize + ix) * 4;
      depthData[idx] = dByte;
      depthData[idx + 1] = shoreByte;
      depthData[idx + 2] = 0;
      depthData[idx + 3] = 255;
    }
  }
  const depthTex = new THREE.DataTexture(depthData, depthSize, depthSize, THREE.RGBAFormat);
  depthTex.minFilter = THREE.LinearFilter;
  depthTex.magFilter = THREE.LinearFilter;
  depthTex.wrapS = THREE.ClampToEdgeWrapping;
  depthTex.wrapT = THREE.ClampToEdgeWrapping;
  depthTex.needsUpdate = true;
  disposables.push(depthTex);

  // Photorealistic Ocean water plane matching sparkling teal-turquoise waves & crisp sun glints
  const waterGeo = new THREE.PlaneGeometry(3600, 4200, 64, 64);
  waterGeo.rotateX(-Math.PI / 2);

  const waterUniforms = {
    uTime: { value: 0 },
    uDepthMap: { value: depthTex },
    uSunDir: { value: new THREE.Vector3(0.66, 0.56, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(1.0, 0.94, 0.82) },
    uSkyTop: { value: new THREE.Color(0.26, 0.56, 0.88) },
    uSkyHorizon: { value: new THREE.Color(0.76, 0.86, 0.84) },
    uFogColor: { value: new THREE.Color(0x9cbec2) },
    uFogDensity: { value: 0.00068 },
  };

  const waterMat = new THREE.ShaderMaterial({
    uniforms: waterUniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: `
      uniform float uTime;
      varying vec3 vWorldPos;
      varying float vWaveCrest;
      varying float vFogDepth;

      // Sum of 4 directional Gerstner-inspired ocean swells (smooth, zero jitter)
      float oceanSwell(vec2 p, float t, out float crest) {
        float w1 = sin(dot(p, vec2(0.055, 0.032)) + t * 1.45);
        float w2 = sin(dot(p, vec2(-0.041, 0.064)) + t * 1.18 + 1.3);
        float w3 = sin(dot(p, vec2(0.088, -0.052)) + t * 1.92 + 2.7);
        float w4 = sin(dot(p, vec2(-0.095, -0.071)) + t * 1.65 + 4.1);
        float h = w1 * 0.24 + w2 * 0.19 + w3 * 0.11 + w4 * 0.08;
        crest = max(0.0, (w1 * 0.35 + w2 * 0.3 + w3 * 0.2 + w4 * 0.15));
        return h;
      }

      void main() {
        vec4 baseWorld = modelMatrix * vec4(position, 1.0);
        float crest = 0.0;
        float distFade = smoothstep(1400.0, 260.0, length(baseWorld.xz - cameraPosition.xz));
        float h = oceanSwell(baseWorld.xz, uTime, crest) * (0.35 + 0.65 * distFade);
        vec3 pos = position;
        pos.y += h;

        vec4 worldPos = modelMatrix * vec4(pos, 1.0);
        vWorldPos = worldPos.xyz;
        vWaveCrest = crest;
        vec4 mvPos = viewMatrix * worldPos;
        vFogDepth = -mvPos.z;
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform sampler2D uDepthMap;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      uniform vec3 uSkyTop;
      uniform vec3 uSkyHorizon;
      uniform vec3 uFogColor;
      uniform float uFogDensity;

      varying vec3 vWorldPos;
      varying float vWaveCrest;
      varying float vFogDepth;

      // Fast 2-wave analytical swell used for distant ocean LOD (> 220m)
      float rippleFar(vec2 p, float t) {
        float h = sin(dot(p, vec2(0.11, 0.06)) + t * 1.25) * 0.34;
        h += sin(dot(p, vec2(-0.08, 0.13)) - t * 1.05 + 1.7) * 0.26;
        return h;
      }

      // Full multi-octave rotated organic ripple heightfield for close-up turquoise chop & sparkle
      float rippleOctave(vec2 p, float t) {
        float h = sin(dot(p, vec2(0.11, 0.06)) + t * 1.25) * 0.34;
        h += sin(dot(p, vec2(-0.08, 0.13)) - t * 1.05 + 1.7) * 0.26;
        vec2 p1 = mat2(0.80, -0.60, 0.60, 0.80) * p;
        h += sin(p1.x * 0.34 + sin(p1.y * 0.28 + t * 1.35) * 1.1 + t * 1.85) * 0.17;
        h += cos(p1.y * 0.42 - sin(p1.x * 0.31 - t * 1.15) * 0.9 - t * 1.55) * 0.13;
        vec2 p2 = mat2(0.45, 0.89, -0.89, 0.45) * p;
        h += sin(p2.x * 0.95 + p2.y * 0.48 + t * 2.45) * 0.075;
        h += cos(p2.y * 1.35 - p2.x * 0.72 - t * 2.85) * 0.055;
        vec2 p3 = mat2(-0.62, 0.78, -0.78, -0.62) * p;
        h += sin(p3.x * 2.25 + cos(p3.y * 1.9 + t * 3.2) * 0.8 + t * 3.4) * 0.032;
        return h;
      }

      void main() {
        float dist = length(cameraPosition - vWorldPos);
        // Early out when completely obscured by horizon fog
        if (dist > 1380.0) {
          gl_FragColor = vec4(uFogColor, 0.96);
          return;
        }

        vec2 xz = vWorldPos.xz;
        float detailFade = smoothstep(720.0, 65.0, dist);
        float microFade = smoothstep(260.0, 22.0, dist);

        float eps = mix(0.9, 0.28, microFade);
        float hC;
        float hX;
        float hZ;
        if (dist < 220.0) {
          hC = rippleOctave(xz, uTime);
          hX = rippleOctave(xz + vec2(eps, 0.0), uTime);
          hZ = rippleOctave(xz + vec2(0.0, eps), uTime);
        } else {
          hC = rippleFar(xz, uTime);
          hX = rippleFar(xz + vec2(eps, 0.0), uTime);
          hZ = rippleFar(xz + vec2(0.0, eps), uTime);
        }
        float slopeScale = mix(0.65, 1.55, detailFade);
        vec3 N = normalize(vec3((hC - hX) * slopeScale / eps, 1.0, (hC - hZ) * slopeScale / eps));

        // Sample baked Terrain3D shoreline depth
        vec2 dUv = vec2(clamp(xz.x / 1024.0, 0.0, 1.0), clamp((xz.y + 1024.0) / 2048.0, 0.0, 1.0));
        float inBounds = step(0.0, xz.x) * step(xz.x, 1024.0) * step(-1024.0, xz.y) * step(xz.y, 1024.0);
        float depthMeters = mix(26.0, texture2D(uDepthMap, dUv).r * 28.0, inBounds);

        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);
        vec3 H = normalize(L + V);

        // Fresnel grazing-angle sky mirror
        float ndv = max(0.001, dot(N, V));
        float fresnel = clamp(0.03 + 0.97 * pow(1.0 - ndv, 4.4), 0.03, 0.94);

        // Rich teal-emerald to sunlit turquoise depth palette (matching reference water photo)
        vec3 deepOcean   = vec3(0.018, 0.145, 0.205);
        vec3 midOcean    = vec3(0.042, 0.315, 0.388);
        vec3 shallowTeal = vec3(0.115, 0.545, 0.615);
        vec3 crestGlow   = vec3(0.185, 0.685, 0.725);

        float tMid = smoothstep(22.0, 5.5, depthMeters);
        float tShallow = smoothstep(7.5, 0.4, depthMeters);
        vec3 waterCol = mix(deepOcean, midOcean, tMid);
        waterCol = mix(waterCol, shallowTeal, tShallow * 0.85);

        // Subsurface wave-crest turquoise translucency when facing sunlit waves
        float sss = pow(max(0.0, dot(V, -L + N * 0.6)), 3.2) * (0.4 + 0.6 * vWaveCrest);
        waterCol += crestGlow * (sss * 0.42 + max(0.0, hC) * 0.14 * detailFade);

        // Animated underwater caustic web visible in shallow coastal shelves
        if (depthMeters < 10.5 && detailFade > 0.05) {
          vec2 cUv = xz * 0.38 + N.xz * 2.2;
          float c1 = abs(sin(cUv.x + sin(cUv.y * 0.9 + uTime * 1.15) * 1.3 + uTime * 0.85));
          float c2 = abs(cos(cUv.y * 1.15 - sin(cUv.x * 0.85 - uTime * 1.3) * 1.1 - uTime * 0.95));
          float caustic = pow(clamp(1.0 - min(c1, c2), 0.0, 1.0), 4.2);
          float shallowMask = smoothstep(10.5, 1.2, depthMeters) * detailFade;
          waterCol += vec3(0.24, 0.78, 0.80) * caustic * shallowMask * 0.45;
        }

        // Reflected sky dome tint
        vec3 R = reflect(-V, N);
        float skyGrad = pow(clamp(R.y, 0.0, 1.0), 0.52);
        vec3 skyRefl = mix(uSkyHorizon, uSkyTop, skyGrad);
        vec3 col = mix(waterCol, skyRefl, fresnel * 0.62);

        // Crisp multi-lobe sparkling sun glints across the ripples
        float ndh = max(0.0, dot(N, H));
        float glitterPin = pow(ndh, 420.0) * 5.2 * (0.55 + 0.45 * microFade);
        float glitterMid = pow(ndh, 90.0) * 0.85;
        float glitterWide = pow(ndh, 18.0) * 0.14;
        col += uSunColor * (glitterPin + glitterMid + glitterWide);

        // Secondary sharp sky sparkle facets on opposing wave crests
        if (microFade > 0.02) {
          float facetHighlight = smoothstep(0.32, 0.78, dot(N, normalize(vec3(-L.x, 0.85, -L.z)))) * microFade;
          col += mix(uSkyHorizon, vec3(0.82, 0.96, 1.0), 0.5) * facetHighlight * 0.09;
        }

        // Animated lacy shoreline foam waves pulsing gently against coastlines
        float shoreWave = sin(depthMeters * 3.8 - uTime * 2.1 + hC * 3.5);
        float shoreFoam = smoothstep(2.4, 0.0, depthMeters) * smoothstep(0.15, 0.82, shoreWave + (1.0 - depthMeters / 2.4) * 0.65);
        float surfEdge = smoothstep(0.75, 0.05, depthMeters) * 0.82;
        float crestFoam = smoothstep(0.58, 0.95, vWaveCrest + hC * 0.32) * 0.28 * detailFade;
        float foam = clamp(max(max(shoreFoam * 0.68, surfEdge), crestFoam), 0.0, 0.92);
        vec3 foamCol = mix(vec3(0.78, 0.94, 0.96), vec3(0.95, 0.99, 1.0), 0.65);
        col = mix(col, foamCol, foam * 0.78);

        // Seamless horizon exponential fog matching forest atmosphere
        float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * vFogDepth * vFogDepth);
        col = mix(col, uFogColor, clamp(fogFactor, 0.0, 1.0));

        // Translucent shallows right at shore fading smoothly into rich deep ocean opacity
        float alpha = mix(0.62, 0.94, smoothstep(0.08, 3.2, depthMeters));
        alpha = max(alpha, foam * 0.88);
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });

  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.position.set(512, 5.0, -512);
  waterMesh.receiveShadow = false;
  waterMesh.renderOrder = 1;
  group.add(waterMesh);
  disposables.push(waterGeo, waterMat);

  // Scenic shallow woodland stream at East Gorge Dip
  const stream = buildWoodlandStream(dataset, disposables);
  group.add(stream.mesh);

  // Load original GLB 3D models from Terrain3D demo (Tunnel.glb, RockA/B/C.glb)
  const rockMat = createTriplanarRockMaterial(cliffAlb, cliffNrm, macroNoiseTex);
  disposables.push(rockMat);

  const gltfLoader = new GLTFLoader();
  const loadGlb = (url: string) =>
    new Promise<THREE.Group>((resolve, reject) => {
      gltfLoader.load(url, (gltf) => resolve(gltf.scene), undefined, reject);
    });

  try {
    const [tunnelScene, rockAScene, rockBScene, rockCScene] = await Promise.all([
      loadGlb('/assets/terrain3d/models/Tunnel.glb'),
      loadGlb('/assets/terrain3d/models/RockA.glb'),
      loadGlb('/assets/terrain3d/models/RockB.glb'),
      loadGlb('/assets/terrain3d/models/RockC.glb'),
    ]);

    const applyRockMaterial = (root: THREE.Object3D, castShadow: boolean) => {
      root.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const m = child as THREE.Mesh;
          m.material = rockMat;
          m.castShadow = castShadow;
          m.receiveShadow = true;
        }
      });
    };

    applyRockMaterial(tunnelScene, highQuality);
    applyRockMaterial(rockAScene, false);
    applyRockMaterial(rockBScene, false);
    applyRockMaterial(rockCScene, false);

    // Exact TunnelMesh placement from demo/components/Tunnel.tscn
    tunnelScene.position.set(546.733, 112.043, 468.686);
    tunnelScene.updateMatrix();
    tunnelScene.matrixAutoUpdate = false;
    group.add(tunnelScene);

    // Expanded mossy boulder formations framing the trail, bends, and woodland stream
    const rockSpecs: Array<{ src: THREE.Group; pos: [number, number, number]; scale: number; rotY: number }> = [
      { src: rockAScene, pos: [298, dataset.getHeightAt(298, 415) - 1.2, 415], scale: 3.4, rotY: 0.7 },
      { src: rockBScene, pos: [338, dataset.getHeightAt(338, 430) - 1.5, 430], scale: 3.8, rotY: 1.9 },
      { src: rockCScene, pos: [365, dataset.getHeightAt(365, 400) - 1.0, 400], scale: 2.2, rotY: 2.5 },
      { src: rockAScene, pos: [495, dataset.getHeightAt(495, 392) - 0.8, 392], scale: 1.8, rotY: 0.4 },
      { src: rockBScene, pos: [625, dataset.getHeightAt(625, 410) - 1.2, 410], scale: 2.9, rotY: 1.2 },
      { src: rockCScene, pos: [275, dataset.getHeightAt(275, 290) - 1.0, 290], scale: 2.6, rotY: 2.1 },
      { src: rockAScene, pos: [282, dataset.getHeightAt(282, 165) - 0.9, 165], scale: 2.1, rotY: 3.1 },
      { src: rockBScene, pos: [345, dataset.getHeightAt(345, -92) - 1.2, -92], scale: 2.7, rotY: 0.9 },
      { src: rockCScene, pos: [520, dataset.getHeightAt(520, -98) - 1.1, -98], scale: 2.4, rotY: 1.7 },
      { src: rockAScene, pos: [770, dataset.getHeightAt(770, -175) - 1.2, -175], scale: 3.1, rotY: 2.8 },
      { src: rockBScene, pos: [865, dataset.getHeightAt(865, 55) - 1.0, 55], scale: 2.8, rotY: 0.3 },
      { src: rockCScene, pos: [858, dataset.getHeightAt(858, 265) - 1.2, 265], scale: 2.5, rotY: 2.0 },
      { src: rockAScene, pos: [740, dataset.getHeightAt(740, 420) - 1.2, 420], scale: 3.2, rotY: 1.1 },
      // Mossy boulders framing forest bends & creek banks
      { src: rockBScene, pos: [390, dataset.getHeightAt(390, 336) - 0.75, 336], scale: 1.35, rotY: 0.5 },
      { src: rockCScene, pos: [398, dataset.getHeightAt(398, 376) - 0.8, 376], scale: 1.55, rotY: 2.2 },
      { src: rockAScene, pos: [294, dataset.getHeightAt(294, 212) - 0.9, 212], scale: 1.9, rotY: 1.4 },
      { src: rockBScene, pos: [302, dataset.getHeightAt(302, 74) - 0.85, 74], scale: 1.75, rotY: 2.7 },
      { src: rockCScene, pos: [446, dataset.getHeightAt(446, -44) - 0.8, -44], scale: 1.65, rotY: 0.9 },
      { src: rockAScene, pos: [638, dataset.getHeightAt(638, -118) - 0.9, -118], scale: 2.0, rotY: 1.8 },
      { src: rockBScene, pos: [782, dataset.getHeightAt(782, -160) - 0.65, -160], scale: 1.25, rotY: 2.4 },
      { src: rockCScene, pos: [816, dataset.getHeightAt(816, -120) - 0.65, -120], scale: 1.3, rotY: 0.6 },
      { src: rockAScene, pos: [852, dataset.getHeightAt(852, -148) - 0.9, -148], scale: 2.2, rotY: 1.5 },
      { src: rockBScene, pos: [805, dataset.getHeightAt(805, 165) - 0.8, 165], scale: 1.6, rotY: 2.9 },
      { src: rockCScene, pos: [765, dataset.getHeightAt(765, 362) - 0.85, 362], scale: 1.85, rotY: 0.2 },
    ];

    for (const spec of rockSpecs) {
      const clone = spec.src.clone();
      clone.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      clone.scale.setScalar(spec.scale);
      clone.rotation.y = spec.rotY;
      clone.updateMatrix();
      clone.matrixAutoUpdate = false;
      group.add(clone);
    }
  } catch (err) {
    console.warn('Could not load optional GLB models:', err);
  }

  return {
    group,
    waterMesh,
    update: (elapsed: number, atmo?: WaterAtmosphereState) => {
      waterUniforms.uTime.value = elapsed;
      stream.uniforms.uTime.value = elapsed;
      if (atmo) {
        waterUniforms.uSunDir.value.copy(atmo.sunDir);
        waterUniforms.uSunColor.value.copy(atmo.sunColor);
        waterUniforms.uSkyTop.value.copy(atmo.skyTop);
        waterUniforms.uSkyHorizon.value.copy(atmo.skyHorizon);
        waterUniforms.uFogColor.value.copy(atmo.fogColor);
        waterUniforms.uFogDensity.value = atmo.fogDensity;

        stream.uniforms.uSunDir.value.copy(atmo.sunDir);
        stream.uniforms.uSunColor.value.copy(atmo.sunColor);
        stream.uniforms.uSkyTop.value.copy(atmo.skyTop);
        stream.uniforms.uSkyHorizon.value.copy(atmo.skyHorizon);
        stream.uniforms.uFogColor.value.copy(atmo.fogColor);
        stream.uniforms.uFogDensity.value = atmo.fogDensity;
      }
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
