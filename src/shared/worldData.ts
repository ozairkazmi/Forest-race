export interface TrailPoint {
  x: number;
  z: number;
}

export interface FootpathSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  nx: number;
  nz: number;
}

export interface WorldLandmark {
  id: string;
  name: string;
  region: string;
  description: string;
  x: number;
  z: number;
  radius: number;
  hasCampfire: boolean;
  color: string;
}

// 10 distinct natural landmarks across the entire Terrain3D island, fjord, mountain tunnel & northern headland
export const WORLD_LANDMARKS: WorldLandmark[] = [
  {
    id: 'elderwood-camp',
    name: 'Elderwood Hearth',
    region: 'Central Canopy Glade',
    description: 'Warm stone campfire gathering ground sheltered beneath towering ancient Japanese cedars.',
    x: 460,
    z: 356,
    radius: 24,
    hasCampfire: true,
    color: '#f59e0b',
  },
  {
    id: 'stone-tunnel',
    name: 'Ancient Stone Tunnel',
    region: 'South Alpine Massif',
    description: 'Moss-draped rocky passage carved deep into the northern mountain face.',
    x: 546,
    z: 458,
    radius: 24,
    hasCampfire: false,
    color: '#94a3b8',
  },
  {
    id: 'west-overlook',
    name: 'West Cliff Overlook',
    region: 'Western Ocean Ridge',
    description: 'Wind-swept western bluff looking out over distant sea stacks and conifer ridges.',
    x: 310,
    z: 240,
    radius: 26,
    hasCampfire: false,
    color: '#38bdf8',
  },
  {
    id: 'sky-bridge',
    name: 'Sky-Bridge Ridge',
    region: 'North High Plateau',
    description: 'Narrow highland saddle balancing between the emerald fjord lagoon and northern sea.',
    x: 455,
    z: -60,
    radius: 26,
    hasCampfire: true,
    color: '#fbbf24',
  },
  {
    id: 'northern-peninsula',
    name: 'Northern Sea Headland',
    region: 'Lost Northern Peninsula',
    description: 'Remote coastal sanctuary reached by crossing the northern land bridge above pounding surf.',
    x: 328,
    z: -480,
    radius: 34,
    hasCampfire: true,
    color: '#2dd4bf',
  },
  {
    id: 'sunbeam-crest',
    name: 'Sunbeam Pines Crest',
    region: 'Northeast Woodland',
    description: 'Golden-lit conifer ridge alive with fern glades and red-capped woodland mushrooms.',
    x: 685,
    z: -155,
    radius: 26,
    hasCampfire: false,
    color: '#a3e635',
  },
  {
    id: 'canopy-treehouse',
    name: 'Canopy Treehouse',
    region: 'Central Canopy Glade',
    description: 'Multi-tiered wooden sanctuary woven into a towering ancient tree with rope walkways and warm lanterns.',
    x: 518,
    z: 348,
    radius: 26,
    hasCampfire: false,
    color: '#f97316',
  },
  {
    id: 'ranger-outpost',
    name: 'Ranger Outpost',
    region: 'North High Plateau',
    description: 'Timber forest cabin, radio shack, and wooden lookout tower overlooking the emerald fjord basin.',
    x: 435,
    z: -35,
    radius: 26,
    hasCampfire: false,
    color: '#eab308',
  },
  {
    id: 'whispering-creek',
    name: 'Whispering Creek',
    region: 'East Moss Gorge',
    description: 'Crystal mountain brook turning an old wooden water wheel beside mossy stones and willow banks.',
    x: 798,
    z: -141,
    radius: 28,
    hasCampfire: false,
    color: '#22d3ee',
  },
  {
    id: 'cedar-cathedral',
    name: 'Cedar Cathedral',
    region: 'Deep Eastern Forest',
    description: 'Hushed grove of 30-meter Sugi cedars dappled in volumetric morning sunbeams.',
    x: 828,
    z: 45,
    radius: 28,
    hasCampfire: false,
    color: '#4ade80',
  },
  {
    id: 'emerald-cove',
    name: 'Emerald Fjord Cove',
    region: 'Inner Fjord Shoreline',
    description: 'Secluded shoreline pier and moored wooden canoe descending to calm glacial fjord waters.',
    x: 536,
    z: 226,
    radius: 26,
    hasCampfire: true,
    color: '#34d399',
  },
  {
    id: 'foothill-shrine',
    name: 'Foothill Moss Cairns',
    region: 'Southeast Foothills',
    description: 'Quiet moss-blanketed boulder clearing and twin timber lanterns below the peaks.',
    x: 720,
    z: 378,
    radius: 26,
    hasCampfire: false,
    color: '#fb923c',
  },
];

export const FOOTPATH_WIDTH = 5.2;

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function sampleSpline(ctrl: TrailPoint[], closed: boolean, stepsPerSeg: number): FootpathSample[] {
  const n = ctrl.length;
  const rawPts: TrailPoint[] = [];
  const segs = closed ? n : n - 1;

  for (let i = 0; i < segs; i++) {
    const p0 = closed ? ctrl[(i - 1 + n) % n] : ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = closed ? ctrl[(i + 1) % n] : ctrl[Math.min(n - 1, i + 1)];
    const p3 = closed ? ctrl[(i + 2) % n] : ctrl[Math.min(n - 1, i + 2)];
    for (let s = 0; s < stepsPerSeg; s++) {
      const t = s / stepsPerSeg;
      rawPts.push({
        x: catmullRom(p0.x, p1.x, p2.x, p3.x, t),
        z: catmullRom(p0.z, p1.z, p2.z, p3.z, t),
      });
    }
  }
  if (!closed) rawPts.push(ctrl[n - 1]);

  return rawPts.map((pt, i) => {
    const prev = closed
      ? rawPts[(i - 1 + rawPts.length) % rawPts.length]
      : rawPts[Math.max(0, i - 1)];
    const next = closed
      ? rawPts[(i + 1) % rawPts.length]
      : rawPts[Math.min(rawPts.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const tx = dx / len;
    const tz = dz / len;
    return { x: pt.x, z: pt.z, tx, tz, nx: -tz, nz: tx };
  });
}

// Organic winding woodland footpaths (no closed race circuit visuals, pure natural hiking trails)
export const FOREST_FOOTPATHS: FootpathSample[][] = [
  // Main Wilderness Loop Trail
  sampleSpline(
    [
      { x: 460, z: 356 },
      { x: 340, z: 356 },
      { x: 310, z: 250 },
      { x: 315, z: 120 },
      { x: 328, z: -20 },
      { x: 375, z: -60 },
      { x: 480, z: -60 },
      { x: 600, z: -85 },
      { x: 695, z: -150 },
      { x: 805, z: -135 },
      { x: 832, z: -20 },
      { x: 825, z: 110 },
      { x: 822, z: 240 },
      { x: 795, z: 345 },
      { x: 705, z: 382 },
      { x: 580, z: 360 },
    ],
    true,
    24,
  ),
  // Hidden Northern Peninsula Land-Bridge Trail
  sampleSpline(
    [
      { x: 332, z: -32 },
      { x: 340, z: -115 },
      { x: 345, z: -210 },
      { x: 340, z: -320 },
      { x: 334, z: -415 },
      { x: 328, z: -485 },
    ],
    false,
    18,
  ),
  // Emerald Fjord Cove Descent Footpath
  sampleSpline(
    [
      { x: 455, z: 352 },
      { x: 488, z: 306 },
      { x: 522, z: 258 },
      { x: 538, z: 226 },
    ],
    false,
    14,
  ),
  // Ancient Tunnel Approach Path
  sampleSpline(
    [
      { x: 565, z: 362 },
      { x: 552, z: 410 },
      { x: 546, z: 454 },
    ],
    false,
    12,
  ),
  // Canopy Treehouse Glade Footpath
  sampleSpline(
    [
      { x: 468, z: 356 },
      { x: 492, z: 352 },
      { x: 514, z: 348 },
    ],
    false,
    10,
  ),
  // Ranger Outpost Spur Footpath
  sampleSpline(
    [
      { x: 455, z: -60 },
      { x: 446, z: -48 },
      { x: 438, z: -38 },
    ],
    false,
    10,
  ),
];

export const ALL_FOOTPATH_SAMPLES: FootpathSample[] = FOREST_FOOTPATHS.flat();

export function getClosestFootpathDistSq(x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ALL_FOOTPATH_SAMPLES.length; i += 2) {
    const s = ALL_FOOTPATH_SAMPLES[i];
    const dx = x - s.x;
    const dz = z - s.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < best) best = d2;
  }
  return best;
}

export function getCampSpawnPosition(slotIndex: number): { x: number; z: number; yaw: number } {
  const center = WORLD_LANDMARKS[0]; // Elderwood Hearth campfire (460, 356)
  if (slotIndex === 0) {
    // Primary spawn faces straight past the campfire clearing onto the parked Forestry Rover (454.5, 353.5)
    const x = 463.8;
    const z = 359.2;
    const yaw = Math.atan2(454.5 - x, 353.5 - z);
    return { x, z, yaw };
  }
  const angle = (slotIndex % 10) * ((Math.PI * 2) / 10) + 0.55;
  const radius = 5.4 + Math.floor(slotIndex / 10) * 2.4;
  const x = center.x + Math.cos(angle) * radius;
  const z = center.z + Math.sin(angle) * radius;
  const yaw = Math.atan2(center.x - x, center.z - z);
  return { x, z, yaw };
}

export function getNearestLandmark(x: number, z: number): { landmark: WorldLandmark; dist: number } {
  let best = WORLD_LANDMARKS[0];
  let bestDist = Infinity;
  for (const lm of WORLD_LANDMARKS) {
    const d = Math.hypot(x - lm.x, z - lm.z);
    if (d < bestDist) {
      bestDist = d;
      best = lm;
    }
  }
  return { landmark: best, dist: bestDist };
}

export function getExplorerRegionLabel(x: number, z: number): string {
  const { landmark, dist } = getNearestLandmark(x, z);
  if (dist <= landmark.radius + 18) return landmark.name;
  if (z < -210) return 'Lost Northern Peninsula';
  if (x > 460 && x < 680 && z > 20 && z < 260) return 'Central Fjord Basin';
  if (z > 420) return 'South Alpine Peaks';
  if (x > 720) return 'Deep Eastern Forest';
  if (x < 360) return 'Western Sea Cliffs';
  return landmark.region;
}
