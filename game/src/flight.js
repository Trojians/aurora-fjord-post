// Flight model: a forgiving bank-to-turn ski-plane. Speed is m/s internally
// (the HUD shows knots), altitude is metres above the ice (HUD shows feet).
import { terrainHeight, onRunway, clamp } from './world.js';

export const KT = 1.94384;   // m/s -> knots
export const FT = 3.28084;   // m -> feet

export function newPlane() {
  return {
    x: 0, z: -900, y: 2.2,          // parked on the ice runway, nose north
    heading: 0, pitch: 0, bank: 0,   // radians; heading 0 = north
    speed: 0, vs: 0, throttle: 0,
    onGround: true, stalled: false, prop: 0,
  };
}

/**
 * Advance the plane. `ctl` is {pitch, bank, rudder, throttleDelta, brake}
 * with pitch/bank/rudder in [-1, 1]. Returns an event string when something
 * notable happens: 'liftoff' | 'touchdown' | 'crash' | null, with detail
 * attached to plane.touchdown = {vs, speed, onRunway}.
 */
export function stepPlane(p, ctl, dt) {
  p.throttle = clamp(p.throttle + ctl.throttleDelta * dt, 0, 1);

  // Attitude chases the stick; the wing self-levels a little when released.
  const targetBank = ctl.bank * 0.92;
  p.bank += (targetBank - p.bank) * Math.min(1, dt * 3.2);
  const targetPitch = ctl.pitch * 0.34;
  p.pitch += (targetPitch - p.pitch) * Math.min(1, dt * 2.6);

  const airborne = !p.onGround;
  // Stall: below ~21 m/s the wing quits and the nose drops on its own.
  p.stalled = airborne && p.speed < 21;
  if (p.stalled) p.pitch += (-0.22 - p.pitch) * Math.min(1, dt * 1.8);

  // Engine, drag, gravity along the flight path, ski friction on the ice.
  const thrust = p.throttle * 9.5;
  const drag = 0.0021 * p.speed * p.speed + (Math.abs(p.bank) > 0.5 ? 0.55 : 0);
  const grav = airborne ? -Math.sin(p.pitch) * 7.5 : 0;
  const friction = p.onGround ? (ctl.brake ? 4.6 : 0.55) : 0;
  p.speed = clamp(p.speed + (thrust - drag + grav - friction) * dt, 0, 78);

  // Bank turns the plane; rudder helps on the ground and skids in the air.
  if (airborne) {
    const turn = Math.tan(clamp(p.bank, -1.05, 1.05)) * 9.81 / Math.max(24, p.speed);
    p.heading += (turn + ctl.rudder * 0.06) * dt;
  } else if (p.speed > 2) {
    p.heading += ctl.rudder * 0.38 * dt * Math.min(1, p.speed / 18);
    p.bank *= Math.max(0, 1 - dt * 6);
  }
  p.heading = ((p.heading % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);

  const fx = Math.sin(p.heading), fz = Math.cos(p.heading);
  p.x += fx * p.speed * dt;
  p.z += fz * p.speed * dt;
  p.prop += dt * (4 + p.throttle * 46);

  const ground = terrainHeight(p.x, p.z);
  let event = null;

  if (p.onGround) {
    p.y = ground + 2.2;
    p.vs = 0;
    // Rotate: enough speed and a pull on the stick lifts the skis off.
    if (p.speed > 29 && ctl.pitch > 0.25) {
      p.onGround = false;
      p.vs = 2.2;
      event = 'liftoff';
    }
  } else {
    const liftSink = p.stalled ? -7.5 : 0;
    p.vs = p.speed * Math.sin(p.pitch) * 0.92 + liftSink - Math.abs(p.bank) * 1.1;
    p.y += p.vs * dt;
    if (p.y <= ground + 2.2) {
      p.touchdown = { vs: p.vs, speed: p.speed, onRunway: onRunway(p.x, p.z), bank: p.bank };
      const gentle = p.vs > -4.2 && Math.abs(p.bank) < 0.42;
      if (gentle && (onRunway(p.x, p.z) || ground < 3)) {
        p.onGround = true;
        p.y = ground + 2.2;
        p.vs = 0;
        p.pitch = 0;
        event = 'touchdown';
      } else {
        p.y = ground + 2.2;
        event = 'crash';
      }
    }
  }
  return event;
}

/** Bearing (radians, 0 = north) and distance from the plane to a point. */
export function bearingTo(p, x, z) {
  const dx = x - p.x, dz = z - p.z;
  return { bearing: Math.atan2(dx, dz), dist: Math.hypot(dx, dz) };
}

export function angleDelta(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
