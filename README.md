# Aurora Fjord Post

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/Trojians/aurora-fjord-post/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/Trojians/aurora-fjord-post/reward.svg)
![license](https://img.shields.io/badge/license-MIT-blue)
![offline](https://img.shields.io/badge/offline-static%20files-success)

Entered in [Make the best flight game](https://make.fun/bounty/best-flight-game-20261220-1200) on make.fun.

Fly the night mail in a red ski-plane. Take off from a lantern-lit ice
runway, thread eight glowing lantern rings up a frozen fjord under the
aurora borealis, then turn for home and land on the ice before the par
time runs out. Par is 4:30 — a clean run threads all eight rings,
touches down gently on runway 18 and rolls to a stop with time to spare.

![Chase view over the frozen fjord, gold ring ahead](screenshots/1-cover.jpg)

## Play

```sh
node serve.ts          # then open http://localhost:8080
```

Or serve `game/` with any static file server. The game is plain static
files (HTML + ES modules on a 2D canvas): no build step, no libraries,
no assets, no network requests. All art and sound are generated in code —
a software-3D heightfield fjord, aurora curtains, shore cabins with lit
windows, a sweeping lighthouse, and synthesised WebAudio engine, wind
and lantern chimes.

## Controls

| Input | Action |
|---|---|
| SHIFT / CTRL or mouse wheel | Throttle up / down |
| ↑ ↓ or W/S | Pitch |
| ← → or A/D | Bank (banking turns you) |
| Q / E | Rudder, and steering on the ice |
| Mouse drag | Steer |
| B | Ski brakes |
| C | Chase / cockpit camera |
| P / H / R / M | Pause / help / restart / mute |

## The run

- Full throttle, steer with Q/E, pull up past 60 kt.
- Each lantern ring is worth 1,000; dead centre pays 1,500.
- Too slow and you stall: nose down, add power.
- After the eighth ring, land gently on the lit ice strip (runway 18)
  and roll to a stop. Soft touchdowns and beating the 4:30 par pay
  bonuses; runs grade S–D and your best score is kept locally.

The HUD shows a compass tape with digital heading, airspeed and
altitude tapes, vertical speed, throttle, a guide arrow to the next
ring, and a fjord chart. The cockpit view has six lit gauges and a
moving yoke.

## Layout

- `game/` — the playable game (`index.html` + `src/*.js`)
- `screenshots/` — real renders of the game (1280×800)
- `main.ts` — Node 22 program that hands the entry in (copies `game/`
  and `screenshots/` to `/output` and writes `dossier.json`)
- `vendor/makefun-game.ts` — vendored make.fun dossier library, unchanged
- `serve.ts` — tiny local static server for play-testing

MIT licensed. An original game: its own idea, art, sounds and names.
