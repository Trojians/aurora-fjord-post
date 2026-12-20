// Heads-up display: compass tape with digital heading, airspeed and
// altitude tapes, objective banner, guide arrow and a fjord minimap.
import { RINGS, channelX, clamp } from './world.js';
import { KT, FT, bearingTo, angleDelta } from './flight.js';

const FONT = 'system-ui, "Segoe UI", sans-serif';

function panel(ctx, x, y, w, h, r = 12) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = 'rgba(7,18,32,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(150,205,235,0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

export function drawHud(ctx, W, H, game) {
  const p = game.plane;
  const hdgDeg = ((p.heading * 180 / Math.PI) % 360 + 360) % 360;
  const speedKt = p.speed * KT;
  const altFt = Math.max(0, p.y * FT);

  compass(ctx, W, hdgDeg);
  tape(ctx, 26, H * 0.3, speedKt, 'SPEED', 'kt', 20, 0, 160, '#7fe8c8');
  tape(ctx, W - 118, H * 0.3, altFt, 'ALTITUDE', 'ft', 200, 0, 4000, '#ffd98a');
  objective(ctx, W, game);
  minimap(ctx, W, H, game);
  if (game.view !== 'cockpit') status(ctx, W, H, game, hdgDeg, speedKt, altFt);

  // Centre reticle + guide arrow toward the current target.
  ctx.strokeStyle = 'rgba(220,240,252,0.75)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.arc(W / 2, H * 0.46, 15, 0, Math.PI * 2);
  ctx.moveTo(W / 2 - 30, H * 0.46); ctx.lineTo(W / 2 - 19, H * 0.46);
  ctx.moveTo(W / 2 + 19, H * 0.46); ctx.lineTo(W / 2 + 30, H * 0.46);
  ctx.stroke();
  const target = game.target();
  if (target && game.phase === 'flying' && !p.onGround) {
    const { bearing, dist } = bearingTo(p, target.x, target.z);
    const rel = angleDelta(bearing, p.heading);
    const ax = W / 2 + Math.sin(rel) * 86;
    const ay = H * 0.46 - Math.cos(rel) * 86 + clamp((target.y - p.y) * -0.12, -34, 34);
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rel);
    ctx.fillStyle = '#ffc454';
    ctx.beginPath();
    ctx.moveTo(0, -13); ctx.lineTo(8, 8); ctx.lineTo(0, 3); ctx.lineTo(-8, 8);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    ctx.font = `600 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,226,160,0.95)';
    ctx.fillText(`${Math.round(dist)} m`, ax, ay + 26);
  }

  if (p.stalled && game.phase === 'flying') {
    ctx.font = `800 30px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = Math.sin(game.time * 9) > 0 ? '#ff6a55' : '#ffb0a0';
    ctx.fillText('STALL — NOSE DOWN, ADD POWER', W / 2, H * 0.24);
  }
  if (game.message && game.time < game.messageUntil) {
    ctx.font = `700 27px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(255,238,200,0.97)';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 9;
    ctx.fillText(game.message, W / 2, H * 0.185);
    ctx.shadowBlur = 0;
  }
}

function compass(ctx, W, hdgDeg) {
  const w = 430, x = W / 2 - w / 2, y = 16;
  panel(ctx, x, y, w, 52);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, 52, 12); ctx.clip();
  const pxPerDeg = 3.1;
  for (let d = -80; d <= 80; d += 5) {
    const deg = ((Math.round(hdgDeg / 5) * 5 + d) % 360 + 360) % 360;
    const sx = W / 2 + (deg - hdgDeg > 180 ? deg - hdgDeg - 360 : deg - hdgDeg < -180 ? deg - hdgDeg + 360 : deg - hdgDeg) * pxPerDeg;
    if (sx < x + 6 || sx > x + w - 6) continue;
    const major = deg % 30 === 0;
    ctx.strokeStyle = 'rgba(220,240,252,0.85)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(sx, y + 8);
    ctx.lineTo(sx, y + (major ? 22 : 15));
    ctx.stroke();
    if (major) {
      const label = { 0: 'N', 30: '03', 60: '06', 90: 'E', 120: '12', 150: '15', 180: 'S', 210: '21', 240: '24', 270: 'W', 300: '30', 330: '33' }[deg];
      ctx.font = `700 15px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.fillStyle = deg === 0 ? '#7fe8c8' : '#e8f2fa';
      ctx.fillText(label, sx, y + 41);
    }
  }
  ctx.restore();
  ctx.fillStyle = '#ffc454';
  ctx.beginPath();
  ctx.moveTo(W / 2 - 8, y + 2); ctx.lineTo(W / 2 + 8, y + 2); ctx.lineTo(W / 2, y + 14);
  ctx.closePath(); ctx.fill();
  panel(ctx, W / 2 - 62, y + 56, 124, 34, 9);
  ctx.font = `800 21px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(`HDG ${String(Math.round(hdgDeg) % 360).padStart(3, '0')}°`, W / 2, y + 81);
}

function tape(ctx, x, y, value, label, unit, step, min, max, colour) {
  const w = 92, h = 252;
  panel(ctx, x, y, w, h);
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 12); ctx.clip();
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  for (let v = base - step * 4; v <= base + step * 4; v += step) {
    if (v < min || v > max) continue;
    const sy = y + h / 2 - (v - value) * pxPerUnit;
    if (sy < y + 8 || sy > y + h - 8) continue;
    ctx.strokeStyle = 'rgba(220,240,252,0.7)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + w - 24, sy); ctx.lineTo(x + w - 8, sy);
    ctx.stroke();
    ctx.font = `600 14px ${FONT}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = '#dcecf6';
    ctx.fillText(String(v), x + w - 30, sy + 5);
  }
  ctx.restore();
  // Current-value window.
  ctx.fillStyle = 'rgba(255,196,84,0.92)';
  ctx.beginPath(); ctx.roundRect(x + 6, y + h / 2 - 21, w - 12, 42, 8); ctx.fill();
  ctx.font = `800 23px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#16232f';
  ctx.fillText(String(Math.round(value)), x + w / 2, y + h / 2 + 8);
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillStyle = colour;
  ctx.fillText(`${label} ${unit}`, x + w / 2, y - 9);
}

function objective(ctx, W, game) {
  const x = 26, y = 16, w = 300;
  panel(ctx, x, y, w, 102);
  ctx.textAlign = 'left';
  ctx.font = `800 15px ${FONT}`;
  ctx.fillStyle = '#7fe8c8';
  ctx.fillText('AURORA FJORD POST', x + 16, y + 27);
  ctx.font = `600 15.5px ${FONT}`;
  ctx.fillStyle = '#eef6fc';
  const text = game.objectiveText();
  wrap(ctx, text, x + 16, y + 52, w - 32, 20);
  // Ring pips.
  for (let i = 0; i < RINGS.length; i++) {
    const px = x + 20 + i * 32, py = y + 88;
    ctx.beginPath(); ctx.arc(px, py, 8, 0, Math.PI * 2);
    if (i < game.ringIndex) { ctx.fillStyle = '#52e89a'; ctx.fill(); }
    else if (i === game.ringIndex) { ctx.strokeStyle = '#ffc454'; ctx.lineWidth = 3; ctx.stroke(); }
    else { ctx.strokeStyle = 'rgba(180,215,240,0.55)'; ctx.lineWidth = 2; ctx.stroke(); }
  }
}

function wrap(ctx, text, x, y, maxW, lh) {
  const words = text.split(' ');
  let line = '', yy = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxW && line) {
      ctx.fillText(line, x, yy);
      line = word; yy += lh;
      if (yy > y + lh) break;
    } else line = trial;
  }
  if (line && yy <= y + lh) ctx.fillText(line, x, yy);
}

function minimap(ctx, W, H, game) {
  const w = 128, h = 252, x = W - w - 26, y = H - h - 86;
  panel(ctx, x, y, w, h);
  const mapX = (wx) => x + w / 2 + wx * 0.026;
  const mapY = (wz) => y + h - 16 - (wz + 1200) * 0.0315;
  // Fjord channel.
  ctx.strokeStyle = 'rgba(140,210,240,0.75)';
  ctx.lineWidth = 13;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let z = -1200; z <= 5800; z += 200) {
    const px = mapX(channelX(z)), py = mapY(z);
    if (z === -1200) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  ctx.lineCap = 'butt';
  // Runway.
  ctx.strokeStyle = '#ffe9b8'; ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(mapX(0), mapY(-980)); ctx.lineTo(mapX(0), mapY(-40));
  ctx.stroke();
  // Rings.
  RINGS.forEach((r, i) => {
    ctx.beginPath(); ctx.arc(mapX(r.x), mapY(r.z), 5.5, 0, Math.PI * 2);
    if (i < game.ringIndex) { ctx.fillStyle = '#52e89a'; ctx.fill(); }
    else if (i === game.ringIndex) { ctx.strokeStyle = '#ffc454'; ctx.lineWidth = 2.6; ctx.stroke(); }
    else { ctx.strokeStyle = 'rgba(220,240,252,0.7)'; ctx.lineWidth = 1.6; ctx.stroke(); }
  });
  // Plane.
  const p = game.plane;
  ctx.save();
  ctx.translate(mapX(p.x), mapY(p.z));
  ctx.rotate(p.heading);
  ctx.fillStyle = '#ff6a55';
  ctx.beginPath();
  ctx.moveTo(0, -9); ctx.lineTo(6, 7); ctx.lineTo(0, 3); ctx.lineTo(-6, 7);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  ctx.font = `700 12px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#bfe0f2';
  ctx.fillText('FJORD CHART', x + w / 2, y + 18);
}

function status(ctx, W, H, game, hdgDeg, speedKt, altFt) {
  const p = game.plane;
  const w = 430, x = 26, y = H - 74;
  panel(ctx, x, y, w, 56);
  ctx.textAlign = 'left';
  ctx.font = `700 16px ${FONT}`;
  ctx.fillStyle = '#eef6fc';
  const mins = Math.floor(game.elapsed / 60), secs = Math.floor(game.elapsed % 60);
  ctx.fillText(
    `SCORE ${game.score.toLocaleString('en-US')}   TIME ${mins}:${String(secs).padStart(2, '0')}   PAR 4:30`,
    x + 16, y + 25,
  );
  ctx.font = `600 14.5px ${FONT}`;
  ctx.fillStyle = '#bfe0f2';
  const vsFpm = Math.round(p.vs * 196.85);
  ctx.fillText(
    `${Math.round(speedKt)} kt · ${Math.round(altFt)} ft · HDG ${String(Math.round(hdgDeg) % 360).padStart(3, '0')}° · VS ${vsFpm >= 0 ? '+' : ''}${vsFpm} fpm`,
    x + 16, y + 47,
  );
  // Throttle bar.
  const bx = W - 252, by = H - 64;
  panel(ctx, bx, by, 226, 46);
  ctx.font = `700 12.5px ${FONT}`;
  ctx.fillStyle = '#bfe0f2';
  ctx.fillText('THROTTLE', bx + 14, by + 19);
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(bx + 14, by + 27, 158, 9);
  ctx.fillStyle = p.throttle > 0.85 ? '#ff9a4d' : '#52e89a';
  ctx.fillRect(bx + 14, by + 27, 158 * p.throttle, 9);
  ctx.font = `800 16px ${FONT}`;
  ctx.fillStyle = '#ffe9b8';
  ctx.fillText(`${Math.round(p.throttle * 100)}%`, bx + 180, by + 37);
  ctx.font = `600 13px ${FONT}`;
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(200,228,246,0.85)';
  ctx.fillText('C camera · H help · P pause · R restart · M mute', W - 26, H - 14);
}
