/**
 * Procedural Web Audio synthesizer for cute bubbly Spheal wall bounces,
 * Spheal-to-Spheal bumps, and joyful shake bursts.
 */
class SphealAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastSoundAt = 0;
  }

  ensureContext() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setMuted(muted) {
    this.muted = muted;
  }

  playWallBounce(speed = 400, preset = "bouncy") {
    const nowMs = performance.now();
    if (nowMs - this.lastSoundAt < 38) return; // avoid ear fatigue when 8 Spheals pile up
    this.lastSoundAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const norm = Math.max(0.25, Math.min(1.3, speed / 580));
    const jitter = 0.92 + Math.random() * 0.16;

    const baseFreq = preset === "ice" ? 260 : (preset === "mochi" ? 155 : 210);
    const f0 = baseFreq * (0.85 + norm * 0.35) * jitter;
    const fPeak = f0 * (preset === "mochi" ? 1.65 : 2.15);
    const dur = preset === "mochi" ? 0.18 : 0.22;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = preset === "ice" ? "triangle" : "sine";

    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(fPeak, now + 0.045);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.15, now + dur);

    const vol = Math.min(0.24, 0.07 + norm * 0.15);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playSphealBump(speed = 320) {
    const nowMs = performance.now();
    if (nowMs - this.lastSoundAt < 45) return;
    this.lastSoundAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const norm = Math.max(0.25, Math.min(1.2, speed / 480));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";

    const f0 = (290 + Math.random() * 80) * (0.9 + norm * 0.2);
    osc.frequency.setValueAtTime(f0, now);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.55, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(f0 * 1.1, now + 0.16);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.14 * norm, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.17);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  playBurst() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [330, 440, 587.33];
    notes.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      const t = now + i * 0.04;
      osc.frequency.setValueAtTime(f, t);
      osc.frequency.exponentialRampToValueAtTime(f * 1.25, t + 0.12);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.17);
    });
  }

  playSpawnPop() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(620, now + 0.09);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.15);
  }
}

window.SphealAudio = SphealAudio;
