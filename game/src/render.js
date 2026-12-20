// Software-3D renderer on a 2D canvas: heightfield fjord, aurora sky,
// lantern rings, shore cabins, and the ski-plane in chase or cockpit view.
// No libraries, no images — every pixel is drawn from the world model.
import { terrainHeight, channelX, RINGS, CABINS, TREES, STARS, RUNWAY, clamp, smooth } from './world.js';

const TAU = Math.PI * 2;

function mix(a, b, t) { return a + (b - a) * t; }
function rgb(r, g, b, a = 1) { return `rgba(${r | 0},${g | 0},${b | 0},${a})`; }

// Terrain palette by height: blue ice, spruce shore, slate rock, moonlit snow.
function groundColour(h, slope, shade, fog) {
  let r, g, b;
  if (h < 2.5) { r = 104; g = 152; b = 178; }                    // fjord ice
  else if (h < 26) { const t = h / 26; r = mix(120, 52, t); g = mix(150, 92, t); b = mix(140, 78, t); }
  else if (h < 150) { const t = (h - 26) / 124; r = mix(38, 74, t); g = mix(78, 92, t); b = mix(70, 104, t); }
  else if (h < 300) { const t = (h - 150) / 150; r = mix(74, 148, t); g = mix(92, 162, t); b = mix(104, 188, t); }
  else { r = 168; g = 190; b = 216; }                            // snowfields
  if (slope > 0.85 && h > 40) { r = mix(r, 88, 0.55); g = mix(g, 96, 0.55); b = mix(b, 118, 0.55); }
  const s = 0.62 + shade * 0.4;
  // Fog toward the indigo night.
  return rgb(mix(r * s, 26, fog), mix(g * s, 42, fog), mix(b * s, 72, fog));
}

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = canvas.width;
    this.H = canvas.height;
    this.snow = Array.from({ length: 130 }, (_, i) => ({
      x: (i * 173.3) % 1280, y: (i * 271.7) % 800, s: 0.6 + (i % 5) * 0.35, ph: i * 1.7,
    }));
    this.trail = [];
    this.heightCache = new Map(); // terrain is static: cache grid heights
  }

  // Camera basis from heading/pitch/roll; project() maps world -> screen.
  setCamera(p, view) {
    const chase = view === 'chase';
    const back = chase ? 40 : 0, up = chase ? 12.5 : 2.6;
    const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
    this.cam = { x: p.x - fx * back, y: p.y + up, z: p.z - fz * back };
    const camPitch = chase ? p.pitch * 0.62 - 0.045 : p.pitch * 0.9;
    const cp = Math.cos(camPitch), sp = Math.sin(camPitch);
    this.fwd = { x: fx * cp, y: sp, z: fz * cp };
    // Right and up in camera space, rolled by the bank: banking right
    // tips the camera's right vector down toward the ground.
    const roll = chase ? p.bank * 0.55 : p.bank;
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const right0 = { x: fz, y: 0, z: -fx };        // horizontal right
    const up0 = {                                  // fwd x right0
      x: this.fwd.y * right0.z - this.fwd.z * right0.y,
      y: this.fwd.z * right0.x - this.fwd.x * right0.z,
      z: this.fwd.x * right0.y - this.fwd.y * right0.x,
    };
    const ul = Math.hypot(up0.x, up0.y, up0.z) || 1;
    up0.x /= ul; up0.y /= ul; up0.z /= ul;
    this.right = {
      x: right0.x * cr - up0.x * sr,
      y: right0.y * cr - up0.y * sr,
      z: right0.z * cr - up0.z * sr,
    };
    this.up = {
      x: right0.x * sr + up0.x * cr,
      y: right0.y * sr + up0.y * cr,
      z: right0.z * sr + up0.z * cr,
    };
    this.focal = this.H * 1.02;
    this.cx = this.W / 2;
    this.cy = this.H * (chase ? 0.46 : 0.5);
    this.heading = p.heading;
    this.pitch = camPitch;
  }

  project(x, y, z) {
    const dx = x - this.cam.x, dy = y - this.cam.y, dz = z - this.cam.z;
    const cz = dx * this.fwd.x + dy * this.fwd.y + dz * this.fwd.z;
    if (cz < 3) return null;
    const cx = dx * this.right.x + dy * this.right.y + dz * this.right.z;
    const cy = dx * this.up.x + dy * this.up.y + dz * this.up.z;
    return { x: this.cx + (cx / cz) * this.focal, y: this.cy - (cy / cz) * this.focal, z: cz, s: this.focal / cz };
  }

  draw(game) {
    const { ctx, W, H } = this;
    const p = game.plane;
    this.setCamera(p, game.view);
    this.sky(game);
    this.farRidges();
    this.terrain();
    this.runway();
    this.objects(game);
    this.rings(game);
    if (game.view === 'chase') this.planeChase(game);
    else this.cockpit(game);
    this.snowfall(game);
    if (game.flash > 0) { ctx.fillStyle = `rgba(255,214,140,${game.flash * 0.16})`; ctx.fillRect(0, 0, W, H); }
  }

  sky(game) {
    const { ctx, W, H } = this;
    const grad = ctx.createLinearGradient(0, 0, 0, H * 0.72);
    grad.addColorStop(0, '#050d24');
    grad.addColorStop(0.45, '#0b2142');
    grad.addColorStop(0.8, '#123a5c');
    grad.addColorStop(1, '#1d5273');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Stars, placed by azimuth relative to heading, twinkling gently.
    for (const s of STARS) {
      let dAz = s.az - this.heading;
      while (dAz > Math.PI) dAz -= TAU;
      while (dAz < -Math.PI) dAz += TAU;
      if (Math.abs(dAz) > 1.15) continue;
      const x = this.cx + Math.tan(dAz) * this.focal;
      const y = this.cy - Math.tan(s.el - this.pitch) * this.focal;
      if (y < -4 || y > H * 0.62) continue;
      const tw = 0.65 + 0.35 * Math.sin(game.time * 1.6 + s.tw);
      ctx.fillStyle = `rgba(225,238,255,${(s.b * tw).toFixed(3)})`;
      const r = s.b > 0.8 ? 1.7 : 1.1;
      ctx.fillRect(x - r / 2, y - r / 2, r, r);
    }

    // Moon with a soft halo, fixed to the north-east sky.
    let dAz = 0.72 - this.heading;
    while (dAz > Math.PI) dAz -= TAU;
    while (dAz < -Math.PI) dAz += TAU;
    if (Math.abs(dAz) < 1.2) {
      const mx = this.cx + Math.tan(dAz) * this.focal;
      const my = this.cy - Math.tan(0.62 - this.pitch) * this.focal;
      const halo = ctx.createRadialGradient(mx, my, 8, mx, my, 120);
      halo.addColorStop(0, 'rgba(210,228,255,0.5)');
      halo.addColorStop(1, 'rgba(210,228,255,0)');
      ctx.fillStyle = halo;
      ctx.fillRect(mx - 120, my - 120, 240, 240);
      ctx.fillStyle = '#e9f1fc';
      ctx.beginPath(); ctx.arc(mx, my, 27, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(176,196,222,0.55)';
      for (const [ox, oy, r] of [[-8, -5, 6], [9, 7, 4.5], [4, -12, 3.4], [-13, 9, 3]]) {
        ctx.beginPath(); ctx.arc(mx + ox, my + oy, r, 0, TAU); ctx.fill();
      }
    }

    this.aurora(game);
  }

  aurora(game) {
    const { ctx, W } = this;
    const t = game.time;
    // Three curtains of light, waving slowly, parallaxed by heading.
    const bands = [
      { base: 96, amp: 34, hue: '92,255,176', a: 0.24, len: 210, ph: 0 },
      { base: 150, amp: 46, hue: '64,224,208', a: 0.17, len: 260, ph: 2.1 },
      { base: 66, amp: 24, hue: '196,132,255', a: 0.15, len: 150, ph: 4.4 },
    ];
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const band of bands) {
      const par = -Math.sin(this.heading) * 130;
      const topAt = (x) => {
        const u = (x + par) / W;
        return band.base
          + Math.sin(u * 5.2 + t * 0.22 + band.ph) * band.amp
          + Math.sin(u * 11.7 - t * 0.13 + band.ph * 2) * band.amp * 0.38
          - this.pitch * 260;
      };
      const grad = ctx.createLinearGradient(0, band.base - band.amp, 0, band.base + band.len);
      grad.addColorStop(0, `rgba(${band.hue},${band.a})`);
      grad.addColorStop(0.55, `rgba(${band.hue},${band.a * 0.4})`);
      grad.addColorStop(1, `rgba(${band.hue},0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let x = -40; x <= W + 40; x += 16) {
        const y = topAt(x);
        if (x === -40) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      for (let x = W + 40; x >= -40; x -= 16) {
        const sway = Math.sin(((x + par) / W) * 7.3 + t * 0.3 + band.ph) * 22;
        ctx.lineTo(x + sway, topAt(x) + band.len);
      }
      ctx.closePath();
      ctx.fill();
      // Faint vertical rays inside the curtain.
      ctx.fillStyle = `rgba(${band.hue},${band.a * 0.16})`;
      for (let x = -20; x <= W + 20; x += 27) {
        const y = topAt(x);
        const wob = Math.sin(x * 0.021 + t * 0.4 + band.ph) * 7;
        ctx.beginPath();
        ctx.moveTo(x + wob, y + 4);
        ctx.lineTo(x + 11 + wob, y + 4);
        ctx.lineTo(x + 17 + wob, y + band.len * 0.82);
        ctx.lineTo(x + 4 + wob, y + band.len * 0.82);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();
  }

  farRidges() {
    const { ctx, W, H } = this;
    // Two silhouette ranges on the horizon so the fjord never ends in sky.
    const layers = [
      { base: 0.6, amp: 42, col: '#16324f', snow: 'rgba(190,212,238,0.28)', f: 3.1, ph: 1.2 },
      { base: 0.625, amp: 58, col: '#0f2740', snow: 'rgba(205,224,246,0.34)', f: 4.7, ph: 4.0 },
    ];
    for (const L of layers) {
      const par = this.heading * 260;
      ctx.fillStyle = L.col;
      ctx.beginPath();
      ctx.moveTo(-6, H);
      const peaks = [];
      for (let x = -6; x <= W + 6; x += 26) {
        const u = (x + par) / W;
        const y = H * L.base - this.pitch * 300
          - Math.abs(Math.sin(u * L.f * Math.PI + L.ph)) * L.amp
          - Math.abs(Math.sin(u * L.f * 2.63 * Math.PI + L.ph * 2)) * L.amp * 0.42;
        peaks.push([x, y]);
        ctx.lineTo(x, y);
      }
      ctx.lineTo(W + 6, H);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = L.snow;
      ctx.lineWidth = 2;
      ctx.beginPath();
      peaks.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    }
  }

  terrain() {
    const { ctx } = this;
    const step = 56, range = 1560;
    const cx0 = Math.round(this.cam.x / step) * step;
    const cz0 = Math.round(this.cam.z / step) * step;
    const quads = [];
    for (let gx = cx0 - range; gx < cx0 + range; gx += step) {
      for (let gz = cz0 - range; gz < cz0 + range; gz += step) {
        const corners = [
          [gx, gz], [gx + step, gz], [gx + step, gz + step], [gx, gz + step],
        ].map(([x, z]) => {
          const key = x * 100000 + z;
          let h = this.heightCache.get(key);
          if (h === undefined) { h = terrainHeight(x, z); this.heightCache.set(key, h); }
          return { x, z, h, p: this.project(x, h, z) };
        });
        if (corners.some((c) => !c.p)) continue;
        const dist = corners.reduce((a, c) => a + c.p.z, 0) / 4;
        if (dist > 2400) continue;
        // Cheap frustum cull.
        if (corners.every((c) => c.p.x < -90) || corners.every((c) => c.p.x > this.W + 90)) continue;
        if (corners.every((c) => c.p.y < -90) || corners.every((c) => c.p.y > this.H + 90)) continue;
        const hAvg = corners.reduce((a, c) => a + c.h, 0) / 4;
        const slope = Math.max(...corners.map((c) => c.h)) - Math.min(...corners.map((c) => c.h));
        const shade = clamp(0.5 + (corners[3].h - corners[1].h) / 90, 0, 1);
        quads.push({ corners, dist, hAvg, slope: slope / step, shade });
      }
    }
    quads.sort((a, b) => b.dist - a.dist);
    for (const q of quads) {
      const fog = clamp((q.dist - 650) / 1650, 0, 0.82);
      ctx.fillStyle = groundColour(q.hAvg, q.slope, q.shade, fog);
      ctx.beginPath();
      q.corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.p.x, c.p.y) : ctx.lineTo(c.p.x, c.p.y)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 1.1;
      ctx.stroke();
      // Aurora sheen streaks on the flat ice.
      if (q.hAvg < 2.5 && q.dist < 1150) {
        const mx = q.corners.reduce((a, c) => a + c.x, 0) / 4;
        const mz = q.corners.reduce((a, c) => a + c.z, 0) / 4;
        const streak = Math.sin(mx * 0.011 + mz * 0.004);
        if (streak > 0.55) {
          ctx.fillStyle = `rgba(96,255,190,${(0.025 + (streak - 0.55) * 0.07).toFixed(3)})`;
          ctx.fill();
        }
      }
    }
  }

  runway() {
    const { ctx } = this;
    const hw = RUNWAY.halfWidth;
    const quad = (x0, z0, x1, z1, col) => {
      const pts = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => this.project(x, 0.35, z));
      if (pts.some((p) => !p)) return;
      ctx.fillStyle = col;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
      ctx.closePath(); ctx.fill();
    };
    quad(-hw - 7, RUNWAY.z0 - 26, hw + 7, RUNWAY.z1 + 26, 'rgba(120,164,190,0.85)'); // swept apron
    quad(-hw, RUNWAY.z0, hw, RUNWAY.z1, '#33566e');                                   // packed strip
    quad(-hw, RUNWAY.z0, -hw + 1.6, RUNWAY.z1, '#e8f2f8');
    quad(hw - 1.6, RUNWAY.z0, hw, RUNWAY.z1, '#e8f2f8');
    for (let z = RUNWAY.z0 + 60; z < RUNWAY.z1 - 30; z += 90) {
      quad(-1.1, z, 1.1, z + 42, 'rgba(240,248,252,0.92)');                           // centreline
    }
    for (const zEnd of [RUNWAY.z0 + 14, RUNWAY.z1 - 44]) {                            // threshold bars
      for (let i = -3; i <= 3; i++) quad(i * 5.4 - 1.5, zEnd, i * 5.4 + 1.5, zEnd + 30, '#f4fafc');
    }
    // Edge lanterns: warm dots marching down both sides of the ice strip.
    for (let z = RUNWAY.z0; z <= RUNWAY.z1; z += 78) {
      for (const sx of [-hw - 5, hw + 5]) {
        const p = this.project(sx, 1.6, z);
        if (!p || p.z > 1800) continue;
        const r = clamp(2.6 * p.s * 0.09, 1.1, 5.2);
        const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 4.2);
        glow.addColorStop(0, 'rgba(255,190,92,0.85)');
        glow.addColorStop(1, 'rgba(255,190,92,0)');
        ctx.fillStyle = glow;
        ctx.fillRect(p.x - r * 4.2, p.y - r * 4.2, r * 8.4, r * 8.4);
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 0.62, 0, TAU); ctx.fill();
      }
    }
  }

  objects(game) {
    const { ctx } = this;
    const items = [];
    for (const t of TREES) {
      const dx = t.x - this.cam.x, dz = t.z - this.cam.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1050 * 1050) continue;
      const p = this.project(t.x, t.y, t.z);
      if (p) items.push({ kind: 'tree', p, t, dist: p.z });
    }
    for (const c of CABINS) {
      const p = this.project(c.x, c.y, c.z);
      if (p && p.z < 2200) items.push({ kind: 'cabin', p, c, dist: p.z });
    }
    items.sort((a, b) => b.dist - a.dist);
    for (const it of items) {
      if (it.kind === 'tree') this.tree(it.p, it.t);
      else this.cabin(it.p, it.c, game.time);
    }
    // The home lighthouse at the runway's north end, sweeping its beam.
    const lh = this.project(86, 0, 30);
    if (lh && lh.z < 2400) {
      const hgt = 34 * lh.s, wid = Math.max(3, 4.6 * lh.s);
      ctx.fillStyle = '#dfe9f2';
      ctx.fillRect(lh.x - wid / 2, lh.y - hgt, wid, hgt);
      ctx.fillStyle = '#c23b2e';
      ctx.fillRect(lh.x - wid / 2, lh.y - hgt * 0.72, wid, hgt * 0.2);
      ctx.fillRect(lh.x - wid / 2, lh.y - hgt * 0.36, wid, hgt * 0.2);
      ctx.fillStyle = '#ffe9a8';
      ctx.beginPath(); ctx.arc(lh.x, lh.y - hgt - 2, Math.max(2, wid * 0.42), 0, TAU); ctx.fill();
      const beamA = game.time * 0.55;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const bg = ctx.createLinearGradient(lh.x, lh.y - hgt, lh.x + Math.cos(beamA) * 340, lh.y - hgt + Math.sin(beamA) * 60);
      bg.addColorStop(0, 'rgba(255,233,168,0.34)');
      bg.addColorStop(1, 'rgba(255,233,168,0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.moveTo(lh.x, lh.y - hgt);
      ctx.lineTo(lh.x + Math.cos(beamA) * 340, lh.y - hgt + Math.sin(beamA) * 60 - 26);
      ctx.lineTo(lh.x + Math.cos(beamA) * 340, lh.y - hgt + Math.sin(beamA) * 60 + 26);
      ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  tree(p, t) {
    const { ctx } = this;
    const h = 17 * t.s * p.s, w = 6.4 * t.s * p.s;
    if (h < 3) return;
    const fog = clamp((p.z - 500) / 900, 0, 0.75);
    ctx.fillStyle = rgb(mix(16, 26, fog), mix(52, 42, fog), mix(48, 72, fog));
    for (let tier = 0; tier < 3; tier++) {
      const ty = p.y - h * (tier * 0.3);
      const tw = w * (1 - tier * 0.26);
      ctx.beginPath();
      ctx.moveTo(p.x - tw, ty);
      ctx.lineTo(p.x + tw, ty);
      ctx.lineTo(p.x, ty - h * 0.46);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillStyle = 'rgba(226,238,250,0.75)';
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.22, p.y - h * 0.94);
    ctx.lineTo(p.x + w * 0.22, p.y - h * 0.94);
    ctx.lineTo(p.x, p.y - h * 1.06);
    ctx.closePath(); ctx.fill();
  }

  cabin(p, c, time) {
    const { ctx } = this;
    const w = 13 * p.s, h = 7.5 * p.s;
    if (w < 4) return;
    const walls = ['#6e3b2a', '#7a4a30', '#5d4034'][c.hue];
    ctx.fillStyle = walls;
    ctx.fillRect(p.x - w / 2, p.y - h, w, h);
    ctx.fillStyle = '#e6eef6';                                    // snow roof
    ctx.beginPath();
    ctx.moveTo(p.x - w * 0.62, p.y - h);
    ctx.lineTo(p.x, p.y - h * 1.72);
    ctx.lineTo(p.x + w * 0.62, p.y - h);
    ctx.closePath(); ctx.fill();
    const flicker = 0.82 + 0.18 * Math.sin(time * 7 + c.z);
    ctx.fillStyle = `rgba(255,196,96,${flicker.toFixed(2)})`;    // lit windows
    ctx.fillRect(p.x - w * 0.34, p.y - h * 0.68, w * 0.2, h * 0.34);
    ctx.fillRect(p.x + w * 0.14, p.y - h * 0.68, w * 0.2, h * 0.34);
    if (w > 16) {                                                 // chimney smoke
      ctx.fillStyle = 'rgba(220,232,244,0.35)';
      for (let i = 0; i < 3; i++) {
        const sy = p.y - h * 1.8 - i * h * 0.42 - ((time * 9 + c.z) % (h * 0.42));
        ctx.beginPath(); ctx.arc(p.x + w * 0.3 + i * 2, sy, w * (0.09 + i * 0.05), 0, TAU); ctx.fill();
      }
    }
  }

  rings(game) {
    const { ctx } = this;
    const order = RINGS.map((r, i) => ({ r, i, p: this.project(r.x, r.y, r.z) }))
      .filter((o) => o.p && o.p.z < (o.i === game.ringIndex ? 3200 : 1700))
      .sort((a, b) => b.p.z - a.p.z);
    for (const { r, i } of order) {
      const state = i < game.ringIndex ? 'done' : i === game.ringIndex ? 'next' : 'later';
      const pts = [];
      for (let a = 0; a <= 40; a++) {
        const th = (a / 40) * TAU;
        const p = this.project(r.x + Math.cos(th) * r.r, r.y + Math.sin(th) * r.r, r.z);
        if (p) pts.push(p);
      }
      if (pts.length < 8) continue;
      const pulse = state === 'next' ? 0.75 + 0.25 * Math.sin(game.time * 3.4) : 1;
      const col = state === 'done' ? '110,255,170' : state === 'next' ? '255,196,84' : '140,200,230';
      const alpha = state === 'later' ? 0.22 : 0.95 * pulse;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const [lw, a] of [[13, 0.13], [6, 0.3], [2.6, 1]]) {
        ctx.strokeStyle = `rgba(${col},${(alpha * a).toFixed(3)})`;
        ctx.lineWidth = lw * clamp(pts[0].s * 0.42, 0.55, 2.1);
        ctx.beginPath();
        pts.forEach((p, j) => (j === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
        ctx.closePath(); ctx.stroke();
      }
      // Paper lanterns strung around the hoop.
      for (let k = 0; k < 12; k++) {
        const th = (k / 12) * TAU + game.time * 0.12;
        const p = this.project(r.x + Math.cos(th) * r.r, r.y + Math.sin(th) * r.r, r.z);
        if (!p) continue;
        const lr = clamp(3.4 * p.s * 0.34, 1.4, 8);
        ctx.fillStyle = `rgba(255,170,80,${(alpha * 0.95).toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, lr * 0.8, lr, 0, 0, TAU); ctx.fill();
        ctx.fillStyle = `rgba(255,226,160,${alpha.toFixed(3)})`;
        ctx.beginPath(); ctx.ellipse(p.x, p.y, lr * 0.42, lr * 0.55, 0, 0, TAU); ctx.fill();
      }
      ctx.restore();
      if (state === 'next' && pts[0].z < 1500) {
        const top = pts.reduce((a, p) => (p.y < a.y ? p : a), pts[0]);
        ctx.font = '600 15px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = 'rgba(255,226,160,0.95)';
        ctx.fillText(r.name.toUpperCase(), top.x, top.y - 14);
      }
    }
  }

  planeChase(game) {
    const { ctx, W, H } = this;
    const p = game.plane;
    const cx = W / 2, cy = H * 0.63 + p.pitch * 60;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-p.bank * 0.82);
    const bob = Math.sin(game.time * 2.1) * 2.2;
    ctx.translate(0, bob);

    // Contrail ribbons off the wingtips.
    ctx.strokeStyle = 'rgba(220,238,252,0.35)';
    ctx.lineWidth = 3;
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(sx * 212, 6);
      ctx.quadraticCurveTo(sx * 250, 34, sx * 236, 92 + Math.sin(game.time * 3 + sx) * 8);
      ctx.stroke();
    }

    // Main wing (high-wing bush plane), cream with scarlet tips.
    const wing = (x0, x1, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(x0, -8); ctx.lineTo(x1, 2); ctx.lineTo(x1, 16); ctx.lineTo(x0, 12);
      ctx.closePath(); ctx.fill();
    };
    wing(-228, -26, '#f2e7d3'); wing(26, 228, '#f2e7d3');
    wing(-228, -178, '#c23b2e'); wing(178, 228, '#c23b2e');
    ctx.fillStyle = 'rgba(90,70,50,0.25)';
    ctx.fillRect(-228, 11, 456, 4);

    // Wing struts down to the fuselage.
    ctx.strokeStyle = '#8a6f52'; ctx.lineWidth = 4;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 128, 12); ctx.lineTo(sx * 24, 58); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx * 88, 12); ctx.lineTo(sx * 22, 58); ctx.stroke();
    }

    // Fuselage tapering to the tail (toward the viewer).
    const body = ctx.createLinearGradient(-34, 0, 34, 0);
    body.addColorStop(0, '#a92f24'); body.addColorStop(0.5, '#e0492f'); body.addColorStop(1, '#a92f24');
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(-30, -26);
    ctx.quadraticCurveTo(-36, 34, -17, 78);
    ctx.quadraticCurveTo(0, 92, 17, 78);
    ctx.quadraticCurveTo(36, 34, 30, -26);
    ctx.quadraticCurveTo(0, -40, -30, -26);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#f2e7d3';                                   // cheatline
    ctx.beginPath();
    ctx.moveTo(-33, 26); ctx.quadraticCurveTo(0, 40, 33, 26);
    ctx.lineTo(30, 44); ctx.quadraticCurveTo(0, 58, -30, 44);
    ctx.closePath(); ctx.fill();

    // Cabin windows, warmly lit.
    ctx.fillStyle = '#ffd98a';
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(sx * 21, -8, 8.5, 13, sx * 0.18, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(30,50,74,0.85)';                       // windshield
    ctx.beginPath(); ctx.ellipse(0, -27, 21, 10, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = 'rgba(255,217,138,0.5)';
    ctx.beginPath(); ctx.ellipse(0, -27, 21, 10, 0, Math.PI * 1.05, Math.PI * 1.95); ctx.fill();

    // Tailplane and fin, closest to camera.
    ctx.fillStyle = '#f2e7d3';
    ctx.beginPath();
    ctx.moveTo(-96, 74); ctx.lineTo(96, 74); ctx.lineTo(84, 92); ctx.lineTo(-84, 92);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#c23b2e';
    ctx.beginPath();
    ctx.moveTo(-96, 74); ctx.lineTo(-64, 74); ctx.lineTo(-58, 92); ctx.lineTo(-84, 92);
    ctx.closePath(); ctx.fill();
    ctx.beginPath();
    ctx.moveTo(96, 74); ctx.lineTo(64, 74); ctx.lineTo(58, 92); ctx.lineTo(84, 92);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e0492f';
    ctx.beginPath();
    ctx.moveTo(-7, 40); ctx.lineTo(7, 40); ctx.lineTo(10, 96); ctx.lineTo(-10, 96);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd98a';                                   // tail lantern
    ctx.beginPath(); ctx.arc(0, 98, 4.5, 0, TAU); ctx.fill();

    // Skis on their struts.
    ctx.strokeStyle = '#5d4a36'; ctx.lineWidth = 4;
    for (const sx of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(sx * 18, 46); ctx.lineTo(sx * 44, 96); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(sx * 16, 66); ctx.lineTo(sx * 44, 96); ctx.stroke();
      ctx.strokeStyle = '#33465e'; ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(sx * 44, 82);
      ctx.quadraticCurveTo(sx * 46, 108, sx * 44, 122);
      ctx.stroke();
      ctx.strokeStyle = '#5d4a36'; ctx.lineWidth = 4;
    }

    // Propeller blur ahead of the nose.
    const propR = 46 + p.throttle * 10;
    ctx.save();
    ctx.globalAlpha = 0.16 + p.throttle * 0.3;
    ctx.fillStyle = '#dfeaf4';
    ctx.beginPath(); ctx.ellipse(0, -46, propR, 13, 0, 0, TAU); ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.translate(0, -46);
    ctx.rotate(p.prop % TAU);
    ctx.fillStyle = 'rgba(46,36,28,0.75)';
    ctx.beginPath(); ctx.ellipse(0, 0, propR, 4.2, 0, 0, TAU); ctx.fill();
    ctx.restore();

    // Navigation lights.
    ctx.fillStyle = '#ff5a4a';
    ctx.beginPath(); ctx.arc(-228, 8, 4.5, 0, TAU); ctx.fill();
    ctx.fillStyle = '#52ff9a';
    ctx.beginPath(); ctx.arc(228, 8, 4.5, 0, TAU); ctx.fill();
    if (Math.sin(game.time * 4.4) > 0.72) {
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.arc(0, 60, 3.4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  cockpit(game) {
    const { ctx, W, H } = this;
    const p = game.plane;
    // Nose and cowling ahead, propeller arc above it.
    ctx.fillStyle = '#b93426';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 92, H * 0.8);
    ctx.quadraticCurveTo(W / 2, H * 0.685, W / 2 + 92, H * 0.8);
    ctx.lineTo(W / 2 + 150, H);
    ctx.lineTo(W / 2 - 150, H);
    ctx.closePath(); ctx.fill();
    ctx.save();
    ctx.globalAlpha = 0.05 + p.throttle * 0.13;
    ctx.fillStyle = '#e6f0f8';
    ctx.beginPath(); ctx.ellipse(W / 2, H * 0.7, 150, 86, 0, 0, TAU); ctx.fill();
    ctx.restore();

    // Windshield pillars and roof.
    ctx.fillStyle = '#1c2733';
    for (const sx of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(W / 2 + sx * 452, 0);
      ctx.lineTo(W / 2 + sx * 540, 0);
      ctx.lineTo(W / 2 + sx * 600, H);
      ctx.lineTo(W / 2 + sx * 500, H);
      ctx.closePath(); ctx.fill();
    }
    ctx.fillRect(0, 0, W, 34);

    // Instrument panel with six lit gauges.
    const panelY = H - 196;
    const panel = ctx.createLinearGradient(0, panelY, 0, H);
    panel.addColorStop(0, '#2b3742'); panel.addColorStop(1, '#141d26');
    ctx.fillStyle = panel;
    ctx.beginPath();
    ctx.moveTo(120, H);
    ctx.lineTo(196, panelY + 26);
    ctx.quadraticCurveTo(W / 2, panelY - 34, W - 196, panelY + 26);
    ctx.lineTo(W - 120, H);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(255,217,138,0.35)'; ctx.lineWidth = 2; ctx.stroke();

    const gauges = [
      { label: 'AIRSPEED KT', value: p.speed * 1.94384, max: 160 },
      { label: 'ATTITUDE', attitude: true },
      { label: 'ALTITUDE FT', value: (p.y * 3.28084) % 1000, max: 1000 },
      { label: 'HEADING', value: ((p.heading * 180 / Math.PI) % 360), max: 360 },
      { label: 'VERT SPEED', value: p.vs * 196.85, max: 2000, bipolar: true },
      { label: 'THROTTLE', value: p.throttle * 100, max: 100 },
    ];
    gauges.forEach((g, i) => {
      const gx = W / 2 + (i - 2.5) * 148;
      const gy = panelY + 92;
      this.gauge(gx, gy, 58, g, p);
    });

    // Yoke that moves with the stick.
    const yokeX = W / 2 + game.ctl.bank * 46;
    const yokeY = H - 58 - game.ctl.pitch * 20;
    ctx.strokeStyle = '#0d141c'; ctx.lineWidth = 13;
    ctx.beginPath(); ctx.moveTo(W / 2, H + 6); ctx.lineTo(yokeX, yokeY); ctx.stroke();
    ctx.strokeStyle = '#3a2c20'; ctx.lineWidth = 11;
    ctx.beginPath();
    ctx.arc(yokeX, yokeY, 44, Math.PI * 0.12, Math.PI * 0.88, false);
    ctx.stroke();
    ctx.fillStyle = '#c23b2e';
    ctx.beginPath(); ctx.arc(yokeX, yokeY + 6, 11, 0, TAU); ctx.fill();

  }

  gauge(x, y, r, g, p) {
    const { ctx } = this;
    ctx.save();
    ctx.fillStyle = '#0a121c';
    ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#c8a24a'; ctx.lineWidth = 3; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r - 5, 0, TAU);
    ctx.strokeStyle = 'rgba(255,217,138,0.25)'; ctx.lineWidth = 1.5; ctx.stroke();
    if (g.attitude) {
      ctx.save();
      ctx.beginPath(); ctx.arc(x, y, r - 7, 0, TAU); ctx.clip();
      ctx.translate(x, y);
      ctx.rotate(-p.bank);
      ctx.translate(0, p.pitch * 90);
      ctx.fillStyle = '#2a6a9a'; ctx.fillRect(-r, -r * 2, r * 2, r * 2);
      ctx.fillStyle = '#7a5230'; ctx.fillRect(-r, 0, r * 2, r * 2);
      ctx.fillStyle = '#f4fafc'; ctx.fillRect(-r, -1.5, r * 2, 3);
      ctx.restore();
      ctx.strokeStyle = '#ffd98a'; ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(x - 26, y); ctx.lineTo(x - 9, y); ctx.lineTo(x, y + 7);
      ctx.lineTo(x + 9, y); ctx.lineTo(x + 26, y);
      ctx.stroke();
    } else {
      for (let i = 0; i <= 10; i++) {
        const a = Math.PI * 0.75 + (i / 10) * Math.PI * 1.5;
        ctx.strokeStyle = 'rgba(232,242,250,0.8)'; ctx.lineWidth = i % 5 === 0 ? 2.6 : 1.4;
        ctx.beginPath();
        ctx.moveTo(x + Math.cos(a) * (r - 13), y + Math.sin(a) * (r - 13));
        ctx.lineTo(x + Math.cos(a) * (r - 7), y + Math.sin(a) * (r - 7));
        ctx.stroke();
      }
      const frac = g.bipolar
        ? clamp(0.5 + g.value / (g.max * 2), 0, 1)
        : clamp(g.value / g.max, 0, 1);
      const a = Math.PI * 0.75 + frac * Math.PI * 1.5;
      ctx.strokeStyle = '#ffb84d'; ctx.lineWidth = 3.6;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.cos(a) * (r - 15), y + Math.sin(a) * (r - 15));
      ctx.stroke();
      ctx.fillStyle = '#e8f2fa';
      ctx.beginPath(); ctx.arc(x, y, 4.5, 0, TAU); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,226,160,0.92)';
    ctx.font = '600 10.5px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(g.label, x, y + r - 13);
    ctx.restore();
  }

  snowfall(game) {
    const { ctx, W, H } = this;
    const p = game.plane;
    ctx.fillStyle = 'rgba(238,246,252,0.8)';
    for (const f of this.snow) {
      f.y += (14 + f.s * 22) * 0.016 + p.speed * 0.012;
      f.x += Math.sin(game.time * 1.3 + f.ph) * 0.5 - Math.sin(p.heading) * p.speed * 0.02;
      if (f.y > H + 4) { f.y = -4; f.x = (f.x * 1.37 + 211) % W; }
      if (f.x < -4) f.x += W + 8;
      if (f.x > W + 4) f.x -= W + 8;
      ctx.globalAlpha = 0.25 + f.s * 0.32;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.s * 1.5, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
