import * as THREE from 'three';

export interface RegionInfo {
  prefix: string;
  rx: number;
  rz: number; // region grid Z: 0 => [0..1024], -1 => [-1024..0], -2 => [-2048..-1024]
  heights: Float32Array;
  controls: Uint32Array;
  colors: Uint8Array;
}

export const REGION_SIZE = 1024;

export const REGION_DEFS = [
  { prefix: 'region_0_0', rx: 0, rz: 0 },
  { prefix: 'region_0_-1', rx: 0, rz: -1 },
  { prefix: 'region_0_-2', rx: 0, rz: -2 },
] as const;

async function fetchGunzip(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch Terrain3D region asset: ${url} (${res.status})`);
  }
  if (!res.body) {
    throw new Error(`Empty body for ${url}`);
  }
  if (typeof DecompressionStream !== 'undefined') {
    const ds = new DecompressionStream('gzip');
    const decompressed = res.body.pipeThrough(ds);
    return await new Response(decompressed).arrayBuffer();
  }
  return await res.arrayBuffer();
}

export class Terrain3DDataset {
  public readonly regions = new Map<string, RegionInfo>();
  // Combined packed textures covering X: [0..1024], Z: [-2048..1024] (width=1024, height=3072 -> or 3 layers in DataArrayTexture)
  public controlArrayTex!: THREE.DataArrayTexture;
  public colorArrayTex!: THREE.DataArrayTexture;

  private regionList: RegionInfo[] = [];

  static async load(onProgress?: (pct: number, label: string) => void): Promise<Terrain3DDataset> {
    const dataset = new Terrain3DDataset();
    const total = REGION_DEFS.length * 3;
    let done = 0;

    const bump = (label: string) => {
      done++;
      onProgress?.(Math.round((done / total) * 100), label);
    };

    const loaded = await Promise.all(
      REGION_DEFS.map(async (def) => {
        const base = `/assets/terrain3d/regions/${def.prefix}`;
        const [hBuf, cBuf, colBuf] = await Promise.all([
          fetchGunzip(`${base}.height.bin.gz`).then((b) => {
            bump(`Loaded heightmap ${def.prefix}`);
            return b;
          }),
          fetchGunzip(`${base}.control.bin.gz`).then((b) => {
            bump(`Loaded control map ${def.prefix}`);
            return b;
          }),
          fetchGunzip(`${base}.color.bin.gz`).then((b) => {
            bump(`Loaded color map ${def.prefix}`);
            return b;
          }),
        ]);
        return {
          prefix: def.prefix,
          rx: def.rx,
          rz: def.rz,
          heights: new Float32Array(hBuf),
          controls: new Uint32Array(cBuf),
          colors: new Uint8Array(colBuf),
        } satisfies RegionInfo;
      }),
    );

    // Order layers: 0 => rz=0, 1 => rz=-1, 2 => rz=-2
    dataset.regionList = loaded;
    for (const r of loaded) {
      dataset.regions.set(`${r.rx},${r.rz}`, r);
    }

    // Build 3-layer DataArrayTexture for control_map (RGBA8 storing the 32-bit uint in little-endian R,G,B,A)
    const layerBytes = REGION_SIZE * REGION_SIZE * 4;
    const controlBytes = new Uint8Array(layerBytes * loaded.length);
    const colorBytes = new Uint8Array(layerBytes * loaded.length);

    loaded.forEach((r, layerIdx) => {
      const ctrlView = new Uint8Array(r.controls.buffer, r.controls.byteOffset, layerBytes);
      controlBytes.set(ctrlView, layerIdx * layerBytes);
      colorBytes.set(r.colors, layerIdx * layerBytes);
    });

    dataset.controlArrayTex = new THREE.DataArrayTexture(controlBytes, REGION_SIZE, REGION_SIZE, loaded.length);
    dataset.controlArrayTex.format = THREE.RGBAFormat;
    dataset.controlArrayTex.type = THREE.UnsignedByteType;
    dataset.controlArrayTex.minFilter = THREE.NearestFilter;
    dataset.controlArrayTex.magFilter = THREE.NearestFilter;
    dataset.controlArrayTex.generateMipmaps = false;
    dataset.controlArrayTex.needsUpdate = true;

    dataset.colorArrayTex = new THREE.DataArrayTexture(colorBytes, REGION_SIZE, REGION_SIZE, loaded.length);
    dataset.colorArrayTex.format = THREE.RGBAFormat;
    dataset.colorArrayTex.type = THREE.UnsignedByteType;
    dataset.colorArrayTex.minFilter = THREE.LinearFilter;
    dataset.colorArrayTex.magFilter = THREE.LinearFilter;
    dataset.colorArrayTex.generateMipmaps = false;
    dataset.colorArrayTex.needsUpdate = true;

    return dataset;
  }

  private getRegionForWorld(x: number, z: number): { region: RegionInfo; lx: number; lz: number } | null {
    const rx = Math.floor(x / REGION_SIZE);
    const rz = Math.floor(z / REGION_SIZE);
    const region = this.regions.get(`${rx},${rz}`);
    if (!region) return null;
    const lx = x - rx * REGION_SIZE;
    const lz = z - rz * REGION_SIZE;
    return { region, lx, lz };
  }

  public getRawHeight(ix: number, iz: number): number {
    const rx = Math.floor(ix / REGION_SIZE);
    const rz = Math.floor(iz / REGION_SIZE);
    const region = this.regions.get(`${rx},${rz}`);
    if (!region) return -20;
    const lx = ix - rx * REGION_SIZE;
    const lz = iz - rz * REGION_SIZE;
    return region.heights[lz * REGION_SIZE + lx];
  }

  public getRawControl(ix: number, iz: number): number {
    const rx = Math.floor(ix / REGION_SIZE);
    const rz = Math.floor(iz / REGION_SIZE);
    const region = this.regions.get(`${rx},${rz}`);
    if (!region) return 1; // auto shader
    const lx = ix - rx * REGION_SIZE;
    const lz = iz - rz * REGION_SIZE;
    return region.controls[lz * REGION_SIZE + lx];
  }

  public isHoleAt(x: number, z: number): boolean {
    const ix = Math.floor(x);
    const iz = Math.floor(z);
    const c = this.getRawControl(ix, iz);
    return ((c >> 2) & 1) === 1;
  }

  public getHeightAt(x: number, z: number): number {
    const x0 = Math.floor(x);
    const z0 = Math.floor(z);
    const fx = x - x0;
    const fz = z - z0;

    const h00 = this.getRawHeight(x0, z0);
    const h10 = this.getRawHeight(x0 + 1, z0);
    const h01 = this.getRawHeight(x0, z0 + 1);
    const h11 = this.getRawHeight(x0 + 1, z0 + 1);

    const h0 = h00 + (h10 - h00) * fx;
    const h1 = h01 + (h11 - h01) * fx;
    return h0 + (h1 - h0) * fz;
  }

  public getNormalAt(x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
    const eps = 1.0;
    const hL = this.getHeightAt(x - eps, z);
    const hR = this.getHeightAt(x + eps, z);
    const hD = this.getHeightAt(x, z - eps);
    const hU = this.getHeightAt(x, z + eps);
    return out.set(hL - hR, 2 * eps, hD - hU).normalize();
  }

  public getRegionLayerIndex(rx: number, rz: number): number {
    return this.regionList.findIndex((r) => r.rx === rx && r.rz === rz);
  }

  public dispose(): void {
    this.controlArrayTex?.dispose();
    this.colorArrayTex?.dispose();
  }
}
