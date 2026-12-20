// Synthesised sound: radial engine, wind over the skis, lantern chimes.
// Everything is generated with WebAudio — no files, no network.
export class SoundBank {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows throttle.
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass'; engFilter.frequency.value = 520;
    this.engA = ctx.createOscillator(); this.engA.type = 'sawtooth';
    this.engB = ctx.createOscillator(); this.engB.type = 'square';
    this.engA.connect(engFilter); this.engB.connect(engFilter);
    engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.engA.start(); this.engB.start();

    // Wind: filtered noise, gain follows airspeed.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.windSrc = ctx.createBufferSource();
    this.windSrc.buffer = buf; this.windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass'; windFilter.frequency.value = 640; windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    this.windSrc.connect(windFilter); windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSrc.start();
  }

  update(throttle, speed, onGround) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 38 + throttle * 74;
    this.engA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engB.frequency.setTargetAtTime(rpm * 1.494, t, 0.08);
    this.engGain.gain.setTargetAtTime(this.muted ? 0 : 0.028 + throttle * 0.075, t, 0.1);
    const wind = Math.min(0.11, speed * 0.0016) + (onGround && speed > 6 ? 0.02 : 0);
    this.windGain.gain.setTargetAtTime(this.muted ? 0 : wind, t, 0.15);
  }

  tone(freq, dur, type = 'sine', vol = 0.16, slideTo = null, delay = 0) {
    if (!this.ctx || this.muted) return;
    const ctx = this.ctx, t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  chime(centre) {           // through a lantern ring; brighter dead-centre
    this.tone(centre ? 1318 : 1046, 0.55, 'sine', 0.18);
    this.tone(centre ? 1975 : 1568, 0.7, 'sine', 0.11, null, 0.07);
    if (centre) this.tone(2637, 0.8, 'sine', 0.08, null, 0.14);
  }

  thud(hard) { this.tone(hard ? 70 : 95, 0.32, 'triangle', hard ? 0.3 : 0.18, 42); }
  fanfare() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.6, 'triangle', 0.15, null, i * 0.13)); }
  warn() { this.tone(880, 0.14, 'square', 0.05); }
  toggleMute() { this.muted = !this.muted; return this.muted; }
}
