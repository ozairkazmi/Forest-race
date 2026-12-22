import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { WORLD_LANDMARKS, getClosestFootpathDistSq } from '../shared/worldData';
import { Terrain3DDataset } from './terrainData';

export interface ImportedWorldAssetsHandle {
  group: THREE.Group;
  update: (elapsed: number) => void;
  dispose: () => void;
}

function tuneLoadedMaterials(
  root: THREE.Object3D,
  maxAniso: number,
  castShadows: boolean,
) {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = castShadows;
    mesh.receiveShadow = true;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const std = m as THREE.MeshStandardMaterial;
      if (std.map) std.map.anisotropy = maxAniso;
      if (std.normalMap) std.normalMap.anisotropy = maxAniso;
      if (std.roughnessMap) std.roughnessMap.anisotropy = maxAniso;

      // Ensure alpha-masked foliage casts solid crisp shadows without transparent sorting flicker
      if (std.transparent && std.alphaTest === 0 && /foliage|leaf|leaves|willow_leaves|pine|tree/i.test(std.name || mesh.name)) {
        std.alphaTest = 0.38;
        std.transparent = false;
        std.side = THREE.DoubleSide;
      }
    }
  });
}

function extractNodeBottomCentered(node: THREE.Object3D): THREE.Group {
  node.updateWorldMatrix(true, true);
  const clone = node.clone(true);
  const parentMat = node.parent ? node.parent.matrixWorld : new THREE.Matrix4();
  clone.applyMatrix4(parentMat);
  clone.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(clone);
  const center = box.getCenter(new THREE.Vector3());
  clone.position.x -= center.x;
  clone.position.y -= box.min.y;
  clone.position.z -= center.z;

  const wrapper = new THREE.Group();
  wrapper.add(clone);
  return wrapper;
}

function extractCompoundNodes(
  nodes: THREE.Object3D[],
  anchorNode: THREE.Object3D,
): THREE.Group {
  const compound = new THREE.Group();
  const fullBox = new THREE.Box3();
  let anchorMinY = Infinity;

  for (const n of nodes) {
    n.updateWorldMatrix(true, true);
    const clone = n.clone(true);
    const parentMat = n.parent ? n.parent.matrixWorld : new THREE.Matrix4();
    clone.applyMatrix4(parentMat);
    clone.updateMatrixWorld(true);

    const b = new THREE.Box3().setFromObject(clone);
    fullBox.union(b);
    if (n === anchorNode) {
      anchorMinY = b.min.y;
    }
    compound.add(clone);
  }

  const center = fullBox.getCenter(new THREE.Vector3());
  const yBase = Number.isFinite(anchorMinY) ? anchorMinY : fullBox.min.y;
  for (const ch of compound.children) {
    ch.position.x -= center.x;
    ch.position.y -= yBase;
    ch.position.z -= center.z;
  }
  return compound;
}

function extractPinePrototypes(
  pineMesh: THREE.Mesh,
  maxPrototypes: number,
): THREE.BufferGeometry[] {
  const geo = pineMesh.geometry;
  const posAttr = geo.attributes.position;
  const normAttr = geo.attributes.normal;
  const uvAttr = geo.attributes.uv;
  const indexAttr = geo.index;
  if (!posAttr || !indexAttr) return [];

  const nV = posAttr.count;
  const parent = new Int32Array(nV);
  for (let i = 0; i < nV; i++) parent[i] = i;

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const nIdx = indexAttr.count;
  for (let i = 0; i < nIdx; i += 3) {
    const a = indexAttr.getX(i);
    const b = indexAttr.getX(i + 1);
    const c = indexAttr.getX(i + 2);
    unite(a, b);
    unite(b, c);
  }

  const comps = new Map<
    number,
    { count: number; cx: number; cz: number; minY: number; maxY: number }
  >();
  for (let i = 0; i < nV; i++) {
    const r = find(i);
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    let c = comps.get(r);
    if (!c) {
      c = { count: 0, cx: 0, cz: 0, minY: y, maxY: y };
      comps.set(r, c);
    }
    c.count++;
    c.cx += x;
    c.cz += z;
    if (y < c.minY) c.minY = y;
    if (y > c.maxY) c.maxY = y;
  }

  const trunks = [...comps.values()]
    .filter((c) => c.count > 20 && c.maxY - c.minY > 5.0)
    .map((c) => ({
      cx: c.cx / c.count,
      cz: c.cz / c.count,
      minY: c.minY,
    }));

  // Pick well-isolated trunks so each extracted pine retains its complete needle crown cleanly
  const selected = trunks
    .map((t, idx) => {
      let nearest = Infinity;
      for (let j = 0; j < trunks.length; j++) {
        if (j === idx) continue;
        const d = Math.hypot(t.cx - trunks[j].cx, t.cz - trunks[j].cz);
        if (d < nearest) nearest = d;
      }
      return { ...t, nearest };
    })
    .sort((a, b) => b.nearest - a.nearest)
    .slice(0, maxPrototypes);

  if (selected.length === 0) return [];

  const buckets: number[][] = selected.map(() => []);
  for (let i = 0; i < nIdx; i += 3) {
    const ia = indexAttr.getX(i);
    const ib = indexAttr.getX(i + 1);
    const ic = indexAttr.getX(i + 2);
    const tx = (posAttr.getX(ia) + posAttr.getX(ib) + posAttr.getX(ic)) / 3;
    const tz = (posAttr.getZ(ia) + posAttr.getZ(ib) + posAttr.getZ(ic)) / 3;

    // Assign triangle to its closest trunk among ALL trunks so neighboring tree foliage doesn't mix
    let bestAllIdx = -1;
    let bestAllDist = Infinity;
    for (let t = 0; t < trunks.length; t++) {
      const d = Math.hypot(tx - trunks[t].cx, tz - trunks[t].cz);
      if (d < bestAllDist) {
        bestAllDist = d;
        bestAllIdx = t;
      }
    }
    if (bestAllIdx < 0 || bestAllDist > 3.6) continue;
    const selIdx = selected.findIndex(
      (s) => s.cx === trunks[bestAllIdx].cx && s.cz === trunks[bestAllIdx].cz,
    );
    if (selIdx >= 0) {
      buckets[selIdx].push(ia, ib, ic);
    }
  }

  const outGeos: THREE.BufferGeometry[] = [];
  for (let b = 0; b < selected.length; b++) {
    const tris = buckets[b];
    if (tris.length < 90) continue;
    const center = selected[b];
    const vertRemap = new Map<number, number>();
    const posArr: number[] = [];
    const nrmArr: number[] = [];
    const uvArr: number[] = [];
    const newIndices: number[] = [];

    for (const origV of tris) {
      let mapped = vertRemap.get(origV);
      if (mapped === undefined) {
        mapped = posArr.length / 3;
        vertRemap.set(origV, mapped);
        posArr.push(
          posAttr.getX(origV) - center.cx,
          posAttr.getY(origV) - center.minY,
          posAttr.getZ(origV) - center.cz,
        );
        if (normAttr) {
          nrmArr.push(normAttr.getX(origV), normAttr.getY(origV), normAttr.getZ(origV));
        } else {
          nrmArr.push(0, 1, 0);
        }
        if (uvAttr) {
          uvArr.push(uvAttr.getX(origV), uvAttr.getY(origV));
        } else {
          uvArr.push(0, 0);
        }
      }
      newIndices.push(mapped);
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.Float32BufferAttribute(posArr, 3));
    pGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nrmArr, 3));
    pGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvArr, 2));
    pGeo.setIndex(newIndices);
    pGeo.computeBoundingSphere();
    outGeos.push(pGeo);
  }

  return outGeos;
}

export async function createImportedWorldAssets(
  dataset: Terrain3DDataset,
  renderer: THREE.WebGLRenderer,
  highQuality: boolean,
): Promise<ImportedWorldAssetsHandle> {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const maxAniso = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const loader = new GLTFLoader();

  const [treehouseResult, lonerResult, pineResult] = await Promise.allSettled([
    loader.loadAsync('/assets/world/tree_house.glb'),
    loader.loadAsync('/assets/world/dae_diorama_forest_loner.glb'),
    loader.loadAsync('/assets/world/pine_forest/source/pine.glb'),
  ]);

  let waterWheelSpinPivot: THREE.Object3D | null = null;
  const animatedRabbits: Array<{ obj: THREE.Object3D; baseY: number; phase: number }> = [];

  // ---------------------------------------------------------------------------
  // 1. CANOPY TREEHOUSE (/assets/world/tree_house.glb) -> Central Canopy Glade
  // ---------------------------------------------------------------------------
  if (treehouseResult.status === 'fulfilled') {
    const thScene = treehouseResult.value.scene;
    thScene.updateMatrixWorld(true);
    tuneLoadedMaterials(thScene, maxAniso, highQuality);

    // Strip only the 92m environment sky sphere & outer backdrop silhouette rings
    const toRemove: THREE.Object3D[] = [];
    thScene.traverse((obj) => {
      if (
        obj.name === 'Sphere' ||
        obj.name === 'Sphere_Envi_0' ||
        obj.name === 'Cylinder.451' ||
        obj.name === 'Cylinder.007'
      ) {
        toRemove.push(obj);
      }
    });
    for (const r of toRemove) r.parent?.remove(r);

    const allHouse = thScene.getObjectByName('All_house');
    const circleDeck = thScene.getObjectByName('Circle.000');
    const thNodes = [allHouse, circleDeck].filter(Boolean) as THREE.Object3D[];

    if (thNodes.length > 0) {
      const thGroup = new THREE.Group();
      const box = new THREE.Box3();
      for (const n of thNodes) {
        const clone = n.clone(true);
        if (n.parent) clone.applyMatrix4(n.parent.matrixWorld);
        clone.updateMatrixWorld(true);
        box.union(new THREE.Box3().setFromObject(clone));
        thGroup.add(clone);
      }

      // Ground deck/ladder right at flat clearing y=101.20 while host tree roots sink solidly into earth
      const center = box.getCenter(new THREE.Vector3());
      const thX = 518;
      const thZ = 348;
      const thY = dataset.getHeightAt(thX, thZ);

      for (const ch of thGroup.children) {
        ch.position.x -= center.x;
        ch.position.z -= center.z;
        ch.position.y += 1.05;
      }

      thGroup.position.set(thX, thY, thZ);
      thGroup.rotation.y = -0.55;
      group.add(thGroup);
      // Warm lantern lighting is served by the single shared proximity PointLight in ForestViewport.tsx
    }

    disposables.push({
      dispose: () => {
        thScene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mt) => mt?.dispose());
          }
        });
      },
    });
  } else {
    console.warn('Could not load tree_house.glb:', treehouseResult.reason);
  }

  // ---------------------------------------------------------------------------
  // 2. FOREST LONER DIORAMA ASSETS (/assets/world/dae_diorama_forest_loner.glb)
  // ---------------------------------------------------------------------------
  if (lonerResult.status === 'fulfilled') {
    const flScene = lonerResult.value.scene;
    flScene.updateMatrixWorld(true);
    tuneLoadedMaterials(flScene, maxAniso, false);

    const getByName = (name: string) => flScene.getObjectByName(name);

    // A. Ranger Outpost Homestead on NorthMeadow (435, -35)
    const cabinAnchor = getByName('house');
    const cabinParts = [
      'house',
      'stone_stairs',
      'big_table',
      'bench',
      'small_table1',
      'smalltable1',
      'smalltable2',
      'stool1',
      'stool2',
      'mugs',
      'books',
      'firewood',
      'burnt_logs',
      'signs',
      'rifle1',
      'rifle2',
    ]
      .map(getByName)
      .filter(Boolean) as THREE.Object3D[];

    if (cabinParts.length > 0 && cabinAnchor) {
      const cabinGroup = extractCompoundNodes(cabinParts, cabinAnchor);
      const cx = 435;
      const cz = -35;
      cabinGroup.position.set(cx, dataset.getHeightAt(cx, cz) - 0.12, cz);
      cabinGroup.rotation.y = 0.45;
      group.add(cabinGroup);
      // Warm porch lighting is served by the single shared proximity PointLight in ForestViewport.tsx
    }

    // Radio shack + antenna cluster beside cabin (421, -40)
    const shackAnchor = getByName('computer_shack');
    const shackParts = [
      'computer_shack',
      'antenna',
      'antenna2',
      'keyboard',
      'pc',
      'monitor',
      'mouse',
      'socket',
      'spotlights',
      'wildcams',
    ]
      .map(getByName)
      .filter(Boolean) as THREE.Object3D[];

    if (shackParts.length > 0 && shackAnchor) {
      const shackGroup = extractCompoundNodes(shackParts, shackAnchor);
      const sx = 421;
      const sz = -40;
      shackGroup.position.set(sx, dataset.getHeightAt(sx, sz) - 0.08, sz);
      shackGroup.rotation.y = 0.72;
      group.add(shackGroup);
    }

    // Ranger truck parked along NorthMeadow trail (447, -27)
    const carNode = getByName('car');
    if (carNode) {
      const carObj = extractNodeBottomCentered(carNode);
      const wx = 447;
      const wz = -27;
      carObj.position.set(wx, dataset.getHeightAt(wx, wz) - 0.06, wz);
      carObj.rotation.y = -0.65;
      group.add(carObj);
    }

    // Wooden lookout tower overlooking Sky-Bridge Ridge (445, -47)
    const outlookNode = getByName('outlook');
    if (outlookNode) {
      const outlookObj = extractNodeBottomCentered(outlookNode);
      const ox = 445;
      const oz = -47;
      outlookObj.position.set(ox, dataset.getHeightAt(ox, oz) - 0.08, oz);
      outlookObj.rotation.y = 2.6;
      group.add(outlookObj);
    }

    // Cedar hot tub behind Ranger cabin (425, -24)
    const tubNode = getByName('hottub');
    if (tubNode) {
      const tubObj = extractNodeBottomCentered(tubNode);
      const tx = 425;
      const tz = -24;
      tubObj.position.set(tx, dataset.getHeightAt(tx, tz) - 0.06, tz);
      group.add(tubObj);
    }

    // B. Whispering Creek Water Mill & River Deck (794, -145)
    const deckAnchor = getByName('river_deck');
    const deckParts = ['river_deck', 'river_deck_railings']
      .map(getByName)
      .filter(Boolean) as THREE.Object3D[];
    if (deckParts.length > 0 && deckAnchor) {
      const deckGroup = extractCompoundNodes(deckParts, deckAnchor);
      const dx = 793.5;
      const dz = -146.5;
      deckGroup.position.set(dx, dataset.getHeightAt(dx, dz) - 0.45, dz);
      deckGroup.rotation.y = 0.78;
      group.add(deckGroup);
    }

    const wheelNode = getByName('water_wheel');
    if (wheelNode) {
      const wheelObj = extractNodeBottomCentered(wheelNode);
      const wx = 796.2;
      const wz = -144.2;
      // Center spin pivot on the wheel's axle midpoint
      const wBox = new THREE.Box3().setFromObject(wheelObj);
      const wCenter = wBox.getCenter(new THREE.Vector3());
      const axleGroup = new THREE.Group();
      wheelObj.position.set(-wCenter.x, -wCenter.y, -wCenter.z);
      axleGroup.add(wheelObj);

      const orientGroup = new THREE.Group();
      orientGroup.position.set(wx, dataset.getHeightAt(wx, wz) + 1.45, wz);
      orientGroup.rotation.y = 0.78;
      orientGroup.add(axleGroup);
      group.add(orientGroup);
      waterWheelSpinPivot = axleGroup;
    }

    // Canoe & bench along Whispering Creek bank (787, -152)
    const canoeNode = getByName('canoe');
    const oarNode = getByName('oar');
    const bench1Node = getByName('bench1');

    if (canoeNode) {
      const creekCanoe = extractNodeBottomCentered(canoeNode);
      creekCanoe.position.set(788, dataset.getHeightAt(788, -152) - 0.04, -152);
      creekCanoe.rotation.y = 0.6;
      group.add(creekCanoe);

      // C. Emerald Fjord Cove Shoreline Pier & Moored Canoe (544, 214)
      const fjordCanoe = extractNodeBottomCentered(canoeNode);
      fjordCanoe.position.set(546.5, 5.42, 211.5);
      fjordCanoe.rotation.y = -0.35;
      group.add(fjordCanoe);
    }

    if (oarNode) {
      const fjordOar = extractNodeBottomCentered(oarNode);
      fjordOar.position.set(545.2, 5.75, 212.8);
      fjordOar.rotation.y = 0.9;
      group.add(fjordOar);
    }

    if (bench1Node) {
      const fjordBench = extractNodeBottomCentered(bench1Node);
      fjordBench.position.set(541.5, dataset.getHeightAt(541.5, 216.5) - 0.05, 216.5);
      fjordBench.rotation.y = 2.9;
      group.add(fjordBench);

      const creekBench = extractNodeBottomCentered(bench1Node);
      creekBench.position.set(786, dataset.getHeightAt(786, -148) - 0.05, -148);
      creekBench.rotation.y = -0.8;
      group.add(creekBench);
    }

    // D. Deciduous Birch & Weeping Willow Trees distributed naturally across glades & waterways
    const birchNodes = [
      'single_birch1',
      'single_birch2',
      'single_birch3',
      'single_birch4',
      'double_birch1',
      'double_birch2',
      'double_birch3',
    ]
      .map(getByName)
      .filter(Boolean) as THREE.Object3D[];

    const willowNodes = ['willow_tree2', 'willow_tree3']
      .map(getByName)
      .filter(Boolean) as THREE.Object3D[];

    const birchPrototypes = birchNodes.map((n) => extractNodeBottomCentered(n));
    const willowPrototypes = willowNodes.map((n) => extractNodeBottomCentered(n));

    let seed = 88123;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    const tmpNrm = new THREE.Vector3();
    const birchCount = highQuality ? 68 : 38;
    let placedBirches = 0;
    let attempts = 0;

    // Helper: batch repeated tree prototypes into InstancedMesh to cut 180+ draw calls down to ~12
    const addInstancedPrototypes = (
      prototypes: THREE.Group[],
      transforms: Array<{ protoIdx: number; x: number; y: number; z: number; rotY: number; scale: number }>,
    ) => {
      const buckets = new Map<number, typeof transforms>();
      for (const t of transforms) {
        let arr = buckets.get(t.protoIdx);
        if (!arr) {
          arr = [];
          buckets.set(t.protoIdx, arr);
        }
        arr.push(t);
      }
      const parentDummy = new THREE.Matrix4();
      const childMat = new THREE.Matrix4();
      const finalMat = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const vPos = new THREE.Vector3();
      const vSc = new THREE.Vector3();
      const yAxis = new THREE.Vector3(0, 1, 0);

      for (const [pIdx, list] of buckets.entries()) {
        const proto = prototypes[pIdx];
        if (!proto || list.length === 0) continue;
        proto.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        proto.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
        });
        for (const m of meshes) {
          const mat = Array.isArray(m.material) ? m.material[0] : m.material;
          if (!mat) continue;
          const inst = new THREE.InstancedMesh(m.geometry, mat, list.length);
          inst.castShadow = false;
          inst.receiveShadow = true;
          childMat.copy(m.matrixWorld);
          for (let i = 0; i < list.length; i++) {
            const tr = list[i];
            vPos.set(tr.x, tr.y, tr.z);
            q.setFromAxisAngle(yAxis, tr.rotY);
            vSc.setScalar(tr.scale);
            parentDummy.compose(vPos, q, vSc);
            finalMat.multiplyMatrices(parentDummy, childMat);
            inst.setMatrixAt(i, finalMat);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.computeBoundingSphere();
          inst.matrixAutoUpdate = false;
          inst.updateMatrix();
          group.add(inst);
        }
      }
    };

    // Birch zones: Central glades, NorthMeadow, Cedar Cathedral edges, East Plateau & West Ridge
    const birchAnchors = [
      { x: 460, z: 356, r: 95 },
      { x: 435, z: -35, r: 90 },
      { x: 695, z: -155, r: 85 },
      { x: 825, z: 45, r: 95 },
      { x: 325, z: 225, r: 80 },
      { x: 710, z: 375, r: 80 },
    ];
    const birchTransforms: Array<{ protoIdx: number; x: number; y: number; z: number; rotY: number; scale: number }> = [];

    while (placedBirches < birchCount && attempts < 900 && birchPrototypes.length > 0) {
      attempts++;
      const a = birchAnchors[placedBirches % birchAnchors.length];
      const ang = rand() * Math.PI * 2;
      const rad = 18 + rand() * a.r;
      const wx = a.x + Math.cos(ang) * rad;
      const wz = a.z + Math.sin(ang) * rad;
      const wy = dataset.getHeightAt(wx, wz);
      if (wy < 15 || wy > 185) continue;
      dataset.getNormalAt(wx, wz, tmpNrm);
      if (tmpNrm.y < 0.84) continue;
      if (getClosestFootpathDistSq(wx, wz) < 28) continue;

      let tooClose = false;
      for (const lm of WORLD_LANDMARKS) {
        if (Math.hypot(wx - lm.x, wz - lm.z) < 16) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      birchTransforms.push({
        protoIdx: placedBirches % birchPrototypes.length,
        x: wx,
        y: wy - 0.18,
        z: wz,
        rotY: rand() * Math.PI * 2,
        scale: 0.72 + rand() * 0.42,
      });
      placedBirches++;
    }
    addInstancedPrototypes(birchPrototypes, birchTransforms);

    // Weeping Willows along Whispering Creek banks and Emerald Fjord Cove shoreline
    const willowSpots: Array<[number, number, number]> = [
      [776, -162, 1.05],
      [784, -156, 0.92],
      [804, -149, 1.1],
      [812, -135, 0.95],
      [826, -118, 1.05],
      [840, -104, 1.0],
      [770, -172, 0.9],
      [755, -188, 1.05],
      [528, 224, 1.08],
      [554, 219, 0.96],
      [518, 232, 1.0],
      [562, 226, 0.94],
      [448, -22, 0.95],
      [422, -28, 1.05],
    ];

    if (willowPrototypes.length > 0) {
      const willowTransforms: Array<{ protoIdx: number; x: number; y: number; z: number; rotY: number; scale: number }> = [];
      willowSpots.forEach(([wx, wz, sc], idx) => {
        const wy = dataset.getHeightAt(wx, wz);
        if (wy < 6.0) return;
        willowTransforms.push({
          protoIdx: idx % willowPrototypes.length,
          x: wx,
          y: wy - 0.2,
          z: wz,
          rotY: rand() * Math.PI * 2,
          scale: sc,
        });
      });
      addInstancedPrototypes(willowPrototypes, willowTransforms);
    }

    // E. Woodland Rabbits in grassy clearings
    const rabbitProtos = ['rabbit', 'rabbit1', 'rabbit2']
      .map(getByName)
      .filter(Boolean)
      .map((n) => extractNodeBottomCentered(n!));

    const rabbitSpots: Array<[number, number, number]> = [
      [467, 351, 0.6],
      [469, 352.5, -1.1],
      [506, 344, 1.4],
      [510, 356, -0.4],
      [439, -29, 0.9],
      [431, -42, -2.1],
      [791, -138, 0.3],
      [533, 229, -1.5],
      [822, 49, 2.2],
    ];

    if (rabbitProtos.length > 0) {
      rabbitSpots.forEach(([rx, rz, yaw], idx) => {
        const ry = dataset.getHeightAt(rx, rz);
        const rObj = rabbitProtos[idx % rabbitProtos.length].clone(true);
        rObj.position.set(rx, ry, rz);
        rObj.rotation.y = yaw;
        rObj.scale.setScalar(1.35);
        group.add(rObj);
        animatedRabbits.push({ obj: rObj, baseY: ry, phase: idx * 1.4 });
      });
    }

    disposables.push({
      dispose: () => {
        flScene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mt) => mt?.dispose());
          }
        });
      },
    });
  } else {
    console.warn('Could not load dae_diorama_forest_loner.glb:', lonerResult.reason);
  }

  // ---------------------------------------------------------------------------
  // 3. PINE FOREST KIT (/assets/world/pine_forest/source/pine.glb)
  // ---------------------------------------------------------------------------
  if (pineResult.status === 'fulfilled') {
    const pScene = pineResult.value.scene;
    pScene.updateMatrixWorld(true);

    // Locate pine1 mesh (ignore obj1 flat ground pad & obj2 sky dome)
    const pineObj = pScene.getObjectByName('pine1') as THREE.Mesh | undefined;
    if (pineObj && pineObj.isMesh) {
      const origMat = (
        Array.isArray(pineObj.material) ? pineObj.material[0] : pineObj.material
      ) as THREE.MeshBasicMaterial | THREE.MeshStandardMaterial;

      if (origMat.map) origMat.map.anisotropy = maxAniso;

      // Preserve exact original pine texture & alpha cutout while enabling real forest sunlight & shadows
      const pineMat = new THREE.MeshStandardMaterial({
        map: origMat.map || null,
        color: 0xffffff,
        alphaTest: 0.45,
        side: THREE.DoubleSide,
        roughness: 0.88,
        metalness: 0.0,
      });
      disposables.push(pineMat);

      const prototypes = extractPinePrototypes(pineObj, 6);
      prototypes.forEach((g) => disposables.push(g));

      if (prototypes.length > 0) {
        const totalPines = highQuality ? 220 : 140;
        const perProto = Math.ceil(totalPines / prototypes.length);

        let pSeed = 44201;
        const pRand = () => {
          pSeed = (pSeed * 1664525 + 1013904223) >>> 0;
          return pSeed / 4294967296;
        };

        const pineZones = [
          { x: 685, z: -155, rx: 120, rz: 110 }, // Sunbeam Pines Crest
          { x: 332, z: -360, rx: 52, rz: 210 },  // Lost Northern Peninsula
          { x: 315, z: 180, rx: 85, rz: 140 },   // Western Ocean Ridge
          { x: 560, z: -70, rx: 110, rz: 70 },   // North Ridge
          { x: 650, z: 420, rx: 180, rz: 110 },  // South Alpine Foothills
        ];

        const tmpNormal = new THREE.Vector3();
        const dummy = new THREE.Object3D();
        const col = new THREE.Color();

        for (let pIdx = 0; pIdx < prototypes.length; pIdx++) {
          const pGeo = prototypes[pIdx];
          const inst = new THREE.InstancedMesh(pGeo, pineMat, perProto);
          inst.castShadow = false;
          inst.receiveShadow = true;

          let placed = 0;
          let tries = 0;
          while (placed < perProto && tries < perProto * 14) {
            tries++;
            const zone = pineZones[(pIdx + tries) % pineZones.length];
            const wx = zone.x + (pRand() - 0.5) * 2 * zone.rx;
            const wz = zone.z + (pRand() - 0.5) * 2 * zone.rz;
            const wy = dataset.getHeightAt(wx, wz);
            if (wy < 16 || wy > 235) continue;
            dataset.getNormalAt(wx, wz, tmpNormal);
            if (tmpNormal.y < 0.78) continue;
            if (getClosestFootpathDistSq(wx, wz) < 30) continue;

            let clear = true;
            for (const lm of WORLD_LANDMARKS) {
              if (Math.hypot(wx - lm.x, wz - lm.z) < 18) {
                clear = false;
                break;
              }
            }
            if (!clear) continue;

            dummy.position.set(wx, wy - 0.25, wz);
            dummy.rotation.set(
              (pRand() - 0.5) * 0.05,
              pRand() * Math.PI * 2,
              (pRand() - 0.5) * 0.05,
            );
            const sc = 1.15 + pRand() * 0.8;
            dummy.scale.setScalar(sc);
            dummy.updateMatrix();
            inst.setMatrixAt(placed, dummy.matrix);

            col.setHSL(0.28 + (pRand() - 0.5) * 0.04, 0.14 + pRand() * 0.12, 0.86 + pRand() * 0.18);
            inst.setColorAt(placed, col);
            placed++;
          }
          inst.count = placed;
          inst.instanceMatrix.needsUpdate = true;
          if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
          inst.computeBoundingSphere();
          group.add(inst);
        }
      }
    }

    disposables.push({
      dispose: () => {
        pScene.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            m.geometry?.dispose();
            const mats = Array.isArray(m.material) ? m.material : [m.material];
            mats.forEach((mt) => mt?.dispose());
          }
        });
      },
    });
  } else {
    console.warn('Could not load pine.glb:', pineResult.reason);
  }

  group.traverse((obj) => {
    if (obj === waterWheelSpinPivot) return;
    if (animatedRabbits.some((r) => r.obj === obj || r.obj.children.includes(obj))) return;
    if (obj !== group) {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    }
  });

  return {
    group,
    update: (elapsed: number) => {
      if (waterWheelSpinPivot) {
        waterWheelSpinPivot.rotation.z = -elapsed * 0.65;
      }
      for (const r of animatedRabbits) {
        const hop = Math.max(0, Math.sin(elapsed * 2.2 + r.phase));
        r.obj.position.y = r.baseY + Math.pow(hop, 6) * 0.14;
      }
    },
    dispose: () => {
      for (const d of disposables) {
        d.dispose();
      }
    },
  };
}
