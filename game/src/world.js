// Aurora Fjord Post — the world: a frozen fjord under the northern lights.
// Coordinates are metres: x east, z north, y up. Heading 0 is north (+z),
// heading 90 degrees is east (+x). Everything is deterministic: the same
// fjord, cabins and spruce forest on every load, no assets, no network.

export const RUNWAY = { x: 0, z0: -980, z1: -40, halfWidth: 21, heading: 0 };
export const WORLD = { zMin: -1600, zMax: 6400, xMax: 2600 };

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
// Cheap deterministic value noise from layered sines (no tables, no RNG state).
function noise2(x, z) {
  return (
    Math.sin(x * 0.0041 + z * 0.0017) * 0.45 +
    Math.sin(x * 0.0013 - z * 0.0039 + 1.7) * 0.35 +
    Math.sin((x + z) * 0.0087 + 4.1) * 0.2
  );
}

/** Centre line of the fjord channel at a given z. */
export function channelX(z) {
  return 300 * Math.sin(z * 0.00042) + 120 * Math.sin(z * 0.0011 + 0.8);
}

/** Terrain height (metres) at a point. The fjord ice itself is y = 0. */
export function terrainHeight(x, z) {
  const d = Math.abs(x - channelX(z));
  const side = smooth(300, 1250, d);
  const ridge = 300 + 210 * noise2(x, z) + 90 * Math.sin(z * 0.0009 + x * 0.0006);
  let h = side * Math.max(60, ridge);
  // Shoulder hills right at the shore so the waterline reads as land, not a cliff.
  h += smooth(240, 520, d) * 26 * (0.6 + 0.4 * noise2(x * 2.1, z * 2.1));
  // A few low rocky islets in the channel, clear of the ring line.
  for (const isl of ISLETS) {
    const dx = x - isl.x, dz = z - isl.z;
    const r2 = dx * dx + dz * dz;
    if (r2 < isl.r * isl.r) h = Math.max(h, isl.h * (1 - r2 / (isl.r * isl.r)));
  }
  // Flatten the home basin around the ice runway.
  const basin = smooth(520, 180, Math.abs(x)) * smooth(-1500, -1050, z) * (1 - smooth(60, 420, z));
  h *= 1 - basin;
  // Close the fjord with a headwall far north and low hills behind home.
  h += smooth(5800, 6600, z) * 320;
  h += smooth(-1250, -1900, z) * 140;
  return h;
}

const ISLETS = [
  { x: -210, z: 760, r: 130, h: 22 },
  { x: 330, z: 2050, r: 150, h: 30 },
  { x: -360, z: 3550, r: 140, h: 26 },
  { x: 240, z: 4950, r: 120, h: 20 },
];

/** The eight lantern rings strung up the fjord, in flight order. */
export const RINGS = [520, 1180, 1860, 2560, 3280, 3980, 4680, 5320].map((z, i) => ({
  z,
  x: channelX(z) + [0, -90, 80, -60, 90, -80, 40, 0][i],
  y: [150, 205, 175, 240, 200, 255, 215, 190][i],
  r: 46,
  name: ['First Lantern', 'Spruce Gate', 'Islet Arch', 'High Water', 'Aurora Bend', 'Northlight', 'Widow Peak', 'Last Post'][i],
}));

/** Shore cabins with lit windows, placed on both banks. */
export const CABINS = [];
for (let i = 0; i < 26; i++) {
  const z = -700 + i * 260 + ((i * 137) % 90);
  const side = i % 2 === 0 ? 1 : -1;
  const x = channelX(z) + side * (360 + ((i * 89) % 130));
  CABINS.push({ x, z, y: terrainHeight(x, z), rot: (i * 53) % 60 - 30, hue: i % 3 });
}

/** Spruce forest: jittered grid points kept where the shore is gentle. */
export const TREES = [];
for (let gx = -1900; gx <= 1900; gx += 74) {
  for (let gz = -1400; gz <= 6000; gz += 74) {
    const jx = Math.sin(gx * 12.9898 + gz * 78.233) * 26;
    const jz = Math.cos(gx * 26.651 + gz * 41.717) * 26;
    const x = gx + jx, z = gz + jz;
    const h = terrainHeight(x, z);
    if (h > 6 && h < 175 && Math.abs(x) > 70) {
      TREES.push({ x, z, y: h, s: 0.75 + ((Math.abs(gx * 7 + gz * 13) % 50) / 100) });
    }
  }
}

/** Stars: fixed points on the sky dome (azimuth/elevation/brightness). */
export const STARS = [];
for (let i = 0; i < 340; i++) {
  const a = (i * 137.508) % 360;
  const e = 6 + ((i * 89.3) % 74);
  STARS.push({ az: a * Math.PI / 180, el: e * Math.PI / 180, b: 0.35 + ((i * 37) % 65) / 100, tw: i * 1.37 });
}

export function onRunway(x, z) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.halfWidth && z >= RUNWAY.z0 && z <= RUNWAY.z1;
}

export { clamp, smooth };
