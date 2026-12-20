// Aurora Fjord Post — game flow, input, scoring and screens.
// You fly the night mail in a red ski-plane: take off from the ice runway,
// thread eight lantern rings up the frozen fjord under the aurora, then
// turn for home and land on the ice before the par time runs out.
import { RINGS, RUNWAY, channelX, clamp } from './world.js';
import { newPlane, stepPlane, bearingTo, angleDelta } from './flight.js';
import { Renderer } from './render.js';
import { drawHud } from './hud.js';
import { SoundBank } from './audio.js';

const canvas = document.getElementById('game');
const renderer = new Renderer(canvas);
const ctx = canvas.getContext('2d');
const W = canvas.width, H = canvas.height;
const sound = new SoundBank();
const PAR = 270; // seconds

const game = {
  phase: 'title',           // title | flying | paused | help | done | crashed
  view: 'chase',
  plane: newPlane(),
  ctl: { pitch: 0, bank: 0, rudder: 0, throttleDelta: 0, brake: false },
  ringIndex: 0,
  score: 0,
  elapsed: 0,
  time: 0,
  message: '',
  messageUntil: 0,
  flash: 0,
  landed: false,
  touchdown: null,
  grade: '',
  best: Number(localStorage.getItem('aurora-fjord-post-best') || 0),
  keys: new Set(),
  mouse: { down: false, x: 0, y: 0, bank: 0, pitch: 0 },
  prevZ: 0,
  auto: false,

  target() {
    if (this.ringIndex < RINGS.length) return RINGS[this.ringIndex];
    return { x: 0, y: 40, z: RUNWAY.z0 + 420, name: 'Home Ice' };
  },
  objectiveText() {
    if (this.phase === 'title') return 'Night mail run: 8 lantern rings, then land.';
    if (this.plane.onGround && this.ringIndex === 0 && this.elapsed < 2) {
      return 'Full throttle (SHIFT), steer Q/E, pull ↑ at 60 kt.';
    }
    if (this.ringIndex < RINGS.length) {
      const r = RINGS[this.ringIndex];
      return `Ring ${this.ringIndex + 1}/8 — ${r.name}. Follow the gold arrow.`;
    }
    return 'All lanterns lit. Turn home and land on the ice strip.';
  },
  say(text, secs = 3.2) {
    this.message = text;
    this.messageUntil = this.time + secs;
  },
  reset() {
    this.plane = newPlane();
    this.ringIndex = 0;
    this.score = 0;
    this.elapsed = 0;
    this.landed = false;
    this.touchdown = null;
    this.grade = '';
    this.prevZ = this.plane.z;
    this.phase = 'flying';
    this.say('Cleared for takeoff — runway 36, wind calm, aurora bright.', 4);
  },
};

function fitCanvas() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${Math.floor(W * scale)}px`;
  canvas.style.height = `${Math.floor(H * scale)}px`;
}
addEventListener('resize', fitCanvas);
fitCanvas();

// ---------------------------------------------------------------- input
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  game.keys.add(k);
  sound.ensure();
  if (game.phase === 'title' && (k === 'enter' || k === ' ')) game.reset();
  else if ((game.phase === 'done' || game.phase === 'crashed') && (k === 'enter' || k === 'r')) game.reset();
  else if (k === 'r' && game.phase === 'flying') game.reset();
  else if (k === 'c') game.view = game.view === 'chase' ? 'cockpit' : 'chase';
  else if (k === 'p' && (game.phase === 'flying' || game.phase === 'paused')) {
    game.phase = game.phase === 'flying' ? 'paused' : 'flying';
  } else if (k === 'h') {
    game.phase = game.phase === 'help' ? 'flying' : 'help';
  } else if (k === 'm') {
    game.say(sound.toggleMute() ? 'Sound off.' : 'Sound on.', 1.6);
  }
});
addEventListener('keyup', (e) => game.keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  sound.ensure();
  if (game.phase === 'title' || game.phase === 'done' || game.phase === 'crashed') { game.reset(); return; }
  game.mouse.down = true;
  game.mouse.x = e.clientX; game.mouse.y = e.clientY;
});
addEventListener('pointerup', () => { game.mouse.down = false; game.mouse.bank = 0; game.mouse.pitch = 0; });
addEventListener('pointermove', (e) => {
  if (!game.mouse.down) return;
  game.mouse.bank = clamp((e.clientX - game.mouse.x) / 170, -1, 1);
  game.mouse.pitch = clamp((game.mouse.y - e.clientY) / 150, -1, 1);
});
addEventListener('wheel', (e) => {
  if (game.phase === 'flying') {
    game.plane.throttle = clamp(game.plane.throttle - Math.sign(e.deltaY) * 0.06, 0, 1);
  }
}, { passive: true });

function readControls(dt) {
  const k = game.keys;
  const has = (...names) => names.some((n) => k.has(n));
  const ctl = game.ctl;
  ctl.pitch = (has('arrowup', 'w') ? 1 : 0) + (has('arrowdown', 's') ? -1 : 0) + game.mouse.pitch;
  ctl.bank = (has('arrowright', 'd') ? 1 : 0) + (has('arrowleft', 'a') ? -1 : 0) + game.mouse.bank;
  ctl.rudder = (has('e') ? 1 : 0) + (has('q') ? -1 : 0);
  ctl.throttleDelta = (has('shift') ? 0.55 : 0) + (has('control') ? -0.7 : 0);
  ctl.brake = has('b', ' ');
  ctl.pitch = clamp(ctl.pitch, -1, 1);
  ctl.bank = clamp(ctl.bank, -1, 1);
  return ctl;
}

// Simple autopilot used only by the automated playtest (?auto=1): it flies
// the same controls a player would, ring to ring, then lands.
function autopilot() {
  const p = game.plane, ctl = game.ctl;
  const t = game.target();
  const returning = game.ringIndex >= RINGS.length;
  const aim = returning && p.z > 900
    ? { x: channelX(p.z - 900), y: 155, z: p.z - 900 }
    : returning
      ? { x: 0, y: clamp((p.z + 420) * 0.09, 3, 150), z: Math.min(-350, p.z - 400) }
      : t;
  const { bearing, dist } = bearingTo(p, aim.x, aim.z);
  const rel = angleDelta(bearing, p.heading);
  ctl.bank = clamp(rel * (returning ? 2.1 : 1.5), -1, 1);
  ctl.rudder = p.onGround ? clamp(rel * 2, -1, 1) : 0;
  const wantAlt = p.onGround ? 0 : aim.y;
  ctl.pitch = p.onGround
    ? (returning ? 0 : p.speed > 31 ? 0.85 : 0)
    : clamp((wantAlt - p.y) * 0.012 + (returning ? -0.04 : 0.02), -0.75, 0.85);
  const wantSpeed = returning && dist < 700 ? 34 : 56;
  ctl.throttleDelta = returning && p.onGround ? -0.8 : p.speed < wantSpeed ? 0.6 : -0.6;
  ctl.brake = returning && p.onGround && p.speed > 4;
  if (returning && p.onGround && p.speed < 4 && game.elapsed > 20) ctl.brake = true;
}

// ---------------------------------------------------------------- update
function update(dt) {
  game.time += dt;
  game.flash = Math.max(0, game.flash - dt * 2.4);
  if (game.phase !== 'flying') return;
  game.elapsed += dt;

  const ctl = game.auto ? (autopilot(), game.ctl) : readControls(dt);
  const p = game.plane;
  const prev = { x: p.x, y: p.y, z: p.z };
  const event = stepPlane(p, ctl, dt);
  sound.update(p.throttle, p.speed, p.onGround);

  if (event === 'liftoff') game.say('Airborne. The fjord is yours — first lantern ahead.', 3);
  if (event === 'crash') {
    game.phase = 'crashed';
    sound.thud(true);
    return;
  }
  if (event === 'touchdown') {
    sound.thud(false);
    if (game.ringIndex >= RINGS.length && p.touchdown.onRunway) {
      game.landed = true;
      game.touchdown = p.touchdown;
      game.say('Touchdown on the home ice. Roll out and brake (B).', 4);
    } else if (game.ringIndex < RINGS.length) {
      game.say('Down on the ice — throttle up and take off again.', 3);
    }
  }

  // Ring check: crossing the ring's plane within its radius.
  if (game.ringIndex < RINGS.length && !p.onGround) {
    const r = RINGS[game.ringIndex];
    const crossed = (prev.z - r.z) * (p.z - r.z) <= 0 && Math.abs(p.z - r.z) < 90;
    if (crossed) {
      const off = Math.hypot(p.x - r.x, p.y - r.y);
      if (off <= r.r) {
        const centre = off <= r.r * 0.38;
        const pts = centre ? 1500 : 1000;
        game.score += pts;
        game.ringIndex += 1;
        game.flash = 1;
        sound.chime(centre);
        game.say(centre
          ? `Dead centre through ${r.name}! +${pts}`
          : `${r.name} lit. +${pts}`, 3);
        if (game.ringIndex >= RINGS.length) {
          game.say('Every lantern lit. Turn for home — land on runway 18.', 4.5);
        }
      } else if (Math.abs(p.z - r.z) < 4 && off < r.r * 2.6) {
        game.say(`Missed ${r.name} — circle back through the gold ring.`, 3);
        sound.warn();
      }
    }
  }

  // Finished: landed at home and rolled to a stop.
  if (game.landed && p.onGround && p.speed < 1.2) finish();
  if (game.auto && game.landed && p.onGround && p.speed < 6) finish();
}

function finish() {
  const td = game.touchdown || { vs: -1, speed: 30 };
  const timeBonus = Math.max(0, Math.round((PAR - game.elapsed) * 12));
  const soft = td.vs > -1.6 ? 1200 : td.vs > -2.8 ? 800 : 400;
  game.score += timeBonus + soft;
  game.phase = 'done';
  game.grade = game.score >= 13500 ? 'S' : game.score >= 12000 ? 'A'
    : game.score >= 10200 ? 'B' : game.score >= 8200 ? 'C' : 'D';
  if (game.score > game.best) {
    game.best = game.score;
    localStorage.setItem('aurora-fjord-post-best', String(game.best));
  }
  sound.fanfare();
}

// ---------------------------------------------------------------- screens
function centred(text, y, size, colour, weight = 700) {
  ctx.font = `${weight} ${size}px system-ui, "Segoe UI", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = colour;
  ctx.shadowColor = 'rgba(0,0,0,0.7)';
  ctx.shadowBlur = 10;
  ctx.fillText(text, W / 2, y);
  ctx.shadowBlur = 0;
}

function titleScreen() {
  centred('A U R O R A   F J O R D   P O S T', 118, 54, '#ffe9b8', 800);
  centred('Fly the night mail through eight lantern rings, then land on the ice.', 158, 21, '#dcecf6', 600);
  const lines = [
    'SHIFT / CTRL or mouse wheel — throttle        ↑ ↓ or W/S — pitch',
    '← → or A/D — bank to turn        Q / E — rudder & ground steering',
    'Drag mouse — steer        B — ski brakes        C — chase / cockpit',
    'Take off north, light every ring, come home and stop on the strip.',
    'Par time 4:30. Dead-centre rings and a soft touchdown pay best.',
  ];
  lines.forEach((line, i) => centred(line, 612 + i * 30, 18.5, 'rgba(220,236,246,0.94)', 600));
  if (Math.sin(game.time * 3.2) > -0.25) {
    centred('PRESS ENTER OR CLICK TO FLY', 578, 25, '#7fe8c8', 800);
  }
  if (game.best > 0) centred(`Best run: ${game.best.toLocaleString('en-US')}`, 772, 16, '#ffd98a', 600);
}

function endScreen() {
  ctx.fillStyle = 'rgba(5,12,24,0.55)';
  ctx.fillRect(0, 0, W, H);
  if (game.phase === 'crashed') {
    centred('DOWN IN THE SNOW', 268, 52, '#ff8a76', 800);
    centred('The mail is safe, the skis are not. The fjord keeps its lanterns lit for another try.', 314, 20, '#dcecf6', 600);
    centred(`Rings lit ${game.ringIndex}/8 · Score ${game.score.toLocaleString('en-US')}`, 362, 22, '#ffe9b8', 700);
  } else {
    centred('MAIL DELIVERED', 240, 54, '#ffe9b8', 800);
    centred(`Grade ${game.grade}`, 330, 76, '#7fe8c8', 800);
    const mins = Math.floor(game.elapsed / 60), secs = Math.floor(game.elapsed % 60);
    centred(`Score ${game.score.toLocaleString('en-US')} · Time ${mins}:${String(secs).padStart(2, '0')} (par 4:30)`, 386, 23, '#eef6fc', 700);
    const td = game.touchdown;
    if (td) {
      const feel = td.vs > -1.6 ? 'Feather-soft' : td.vs > -2.8 ? 'Smooth' : 'Firm';
      centred(`${feel} touchdown at ${Math.round(td.speed * 1.94384)} kt on the home ice.`, 426, 20, '#dcecf6', 600);
    }
    centred(`Best run: ${game.best.toLocaleString('en-US')}`, 466, 18, '#ffd98a', 600);
  }
  centred('PRESS ENTER TO FLY AGAIN', 540, 24, '#7fe8c8', 800);
}

function overlayScreen() {
  ctx.fillStyle = 'rgba(5,12,24,0.62)';
  ctx.fillRect(0, 0, W, H);
  if (game.phase === 'paused') {
    centred('PAUSED', 330, 52, '#ffe9b8', 800);
    centred('Press P to keep flying.', 382, 20, '#dcecf6', 600);
    return;
  }
  centred('HOW TO FLY THE POST', 190, 40, '#ffe9b8', 800);
  const lines = [
    'SHIFT / CTRL or wheel — throttle up / down',
    '↑ ↓ or W/S — pitch        ← → or A/D — bank (banking turns you)',
    'Q / E — rudder, and steering while on the ice',
    'Drag the mouse to steer. B — ski brakes. C — camera.',
    'P — pause. R — restart the run. M — mute.',
    '',
    'Full throttle, steer with Q/E, pull up past 60 kt.',
    'Fly through the centre of each gold ring for 1,500.',
    'Too slow and you stall: nose down, add power.',
    'After the eighth ring, land gently on the lit ice strip and stop.',
  ];
  lines.forEach((line, i) => centred(line, 258 + i * 34, 20, '#e8f2fa', 600));
  centred('Press H to return to the cockpit.', 660, 18, '#7fe8c8', 700);
}

// ---------------------------------------------------------------- shots
// Deterministic poses for screenshots (?shot=cover|cockpit|bank|title),
// rendered by the game's own code at 1280x800.
function setupShot(name) {
  game.phase = 'flying';
  game.view = 'chase';
  const p = game.plane;
  if (name === 'cover') {
    Object.assign(p, { x: RINGS[3].x - 26, y: RINGS[3].y - 16, z: RINGS[3].z - 330, heading: 0.06, pitch: 0.05, bank: -0.18, speed: 52, throttle: 0.78, onGround: false, vs: 3 });
    game.ringIndex = 3; game.score = 4000; game.elapsed = 96;
    game.say('High Water lit. +1,000', 99);
  } else if (name === 'cockpit') {
    game.view = 'cockpit';
    Object.assign(p, { x: 6, y: 62, z: 420, heading: Math.PI + 0.02, pitch: -0.06, bank: 0.04, speed: 39, throttle: 0.34, onGround: false, vs: -2.4 });
    game.ringIndex = 8; game.score = 9500; game.elapsed = 224;
    game.say('Home ice ahead — runway 18, lanterns lit.', 99);
  } else if (name === 'bank') {
    Object.assign(p, { x: RINGS[5].x + 190, y: RINGS[5].y + 26, z: RINGS[5].z - 360, heading: -0.42, pitch: 0.02, bank: -0.72, speed: 58, throttle: 0.86, onGround: false, vs: 1.5 });
    game.ringIndex = 5; game.score = 6500; game.elapsed = 151;
    game.say('Banking for Northlight…', 99);
  } else if (name === 'title') {
    game.phase = 'title';
    Object.assign(p, { x: -30, y: 138, z: 120, heading: 0.05, pitch: 0.03, bank: -0.1, speed: 50, throttle: 0.7, onGround: false, vs: 2 });
    game.ringIndex = 0; game.score = 0; game.elapsed = 24;
  }
  game.time = 14.6; // a good aurora moment, fixed for the render
}

const params = new URLSearchParams(location.search);
if (params.has('shot')) setupShot(params.get('shot'));
if (params.has('auto')) { game.auto = true; game.reset(); }
window.__aurora = game; // playtest hook

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!params.has('shot')) update(dt);
  if (game.auto) document.title = `AUTO ${game.phase} rings=${game.ringIndex} score=${game.score} t=${game.elapsed.toFixed(0)} speed=${game.plane.speed.toFixed(0)} alt=${game.plane.y.toFixed(0)}`;
  renderer.draw(game);
  if (game.phase !== 'title') drawHud(ctx, W, H, game);
  if (game.phase === 'title') titleScreen();
  else if (game.phase === 'done' || game.phase === 'crashed') endScreen();
  else if (game.phase === 'paused' || game.phase === 'help') overlayScreen();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
