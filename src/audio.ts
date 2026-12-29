// 纯 Web Audio API 程序化音效引擎（零外部音频依赖）
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmAccum = 0;
  private bgmStep = 0;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') return null;
    return this.ctx;
  }

  private tone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0,
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
    }
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(volume, t0 + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  private noiseBurst(duration: number, volume: number, filterFreq: number, q = 1.0, delay = 0): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.45));
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(filterFreq, t0);
    filter.Q.setValueAtTime(q, t0);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(volume, t0);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(t0);
    src.stop(t0 + duration + 0.02);
  }

  public playHit(depth: number, tier: number, isSlice = false): void {
    const pitchBoost = 1 + tier * 0.14 + depth * 0.25;
    if (isSlice) {
      this.tone(420 * pitchBoost, 190 * pitchBoost, 0.11, 'triangle', 0.16);
      this.noiseBurst(0.08, 0.12, 2200 + tier * 350, 2.0);
    } else {
      this.tone(240 * pitchBoost, 95 * pitchBoost, 0.13, 'sawtooth', 0.16);
      this.tone(520 * pitchBoost, 220 * pitchBoost, 0.08, 'triangle', 0.14);
      this.noiseBurst(0.07, 0.18, 1200 + depth * 1200, 1.2);
    }
    if (tier >= 2) {
      this.tone(880 + tier * 160, 420, 0.1, 'square', 0.07);
    }
  }

  public playGoldenSmash(): void {
    this.tone(360, 110, 0.26, 'sawtooth', 0.26);
    this.tone(920, 1320, 0.16, 'triangle', 0.2, 0.02);
    this.noiseBurst(0.16, 0.25, 1800, 0.9);
  }

  public playParrySuccess(): void {
    this.tone(920, 1680, 0.18, 'triangle', 0.24, 0);
    this.tone(1380, 2120, 0.22, 'sine', 0.2, 0.03);
    this.tone(320, 110, 0.22, 'sawtooth', 0.22, 0);
    this.noiseBurst(0.14, 0.24, 3200, 2.2, 0);
  }

  public playParryFail(): void {
    this.tone(220, 72, 0.3, 'sawtooth', 0.24, 0);
    this.tone(160, 58, 0.28, 'square', 0.16, 0.04);
    this.noiseBurst(0.24, 0.24, 780, 0.9, 0);
  }

  public playFpvZoom(): void {
    this.tone(180, 680, 0.34, 'sine', 0.16, 0);
    this.tone(360, 1180, 0.32, 'triangle', 0.14, 0.05);
    this.noiseBurst(0.26, 0.15, 1600, 1.4, 0.02);
  }

  public playEnergyGain(isHigh = false): void {
    if (isHigh) {
      this.tone(740, 1046, 0.08, 'triangle', 0.085, 0);
    } else {
      this.tone(587, 740, 0.06, 'sine', 0.065, 0);
    }
  }

  public playUltReady(): void {
    this.tone(587.3, 587.3, 0.09, 'triangle', 0.14, 0);
    this.tone(880, 880, 0.12, 'triangle', 0.16, 0.07);
    this.tone(1174.6, 1318.5, 0.2, 'sine', 0.17, 0.14);
  }

  public playCharSwitch(): void {
    this.tone(520, 780, 0.07, 'triangle', 0.11, 0);
    this.tone(780, 1040, 0.08, 'sine', 0.1, 0.04);
  }

  public playBlock(overheated = false): void {
    this.tone(680, 320, 0.16, 'square', 0.15);
    this.tone(1140, 620, 0.12, 'triangle', 0.16);
    this.noiseBurst(0.12, 0.18, 2800, 2.5);
    if (overheated) {
      this.tone(240, 130, 0.45, 'sawtooth', 0.18, 0.08);
      this.noiseBurst(0.45, 0.18, 900, 0.7, 0.06);
    }
  }

  public playBounce(isIce = false): void {
    if (isIce) {
      this.tone(980, 1620, 0.09, 'sine', 0.1);
    } else {
      this.tone(185, 92, 0.07, 'sine', 0.12);
    }
  }

  public playIceCast(): void {
    this.tone(1200, 2200, 0.28, 'sine', 0.14);
    this.tone(1680, 960, 0.32, 'triangle', 0.12, 0.06);
    this.noiseBurst(0.28, 0.14, 4200, 3.0);
  }

  public playIceShatter(): void {
    for (let i = 0; i < 4; i++) {
      this.tone(1500 + i * 420, 600, 0.09, 'triangle', 0.12, i * 0.03);
    }
    this.noiseBurst(0.22, 0.2, 4800, 1.5);
  }

  public playMeteorLaunch(): void {
    this.tone(120, 320, 0.36, 'sawtooth', 0.22);
    this.noiseBurst(0.35, 0.22, 650, 0.8);
  }

  public playMeteorImpact(): void {
    this.tone(140, 36, 0.48, 'sawtooth', 0.32);
    this.noiseBurst(0.42, 0.3, 420, 0.6);
  }

  public playWallSlap(): void {
    this.tone(260, 65, 0.2, 'square', 0.24);
    this.noiseBurst(0.16, 0.25, 1100, 1.0);
    // 卡通金星叮咚音
    this.tone(1320, 1480, 0.12, 'sine', 0.09, 0.14);
    this.tone(1660, 1980, 0.14, 'sine', 0.09, 0.25);
  }

  public playLaserCast(): void {
    this.tone(420, 1800, 0.32, 'sawtooth', 0.18);
    this.tone(280, 960, 0.28, 'sine', 0.16, 0.04);
  }

  public playLaserBounce(): void {
    this.tone(1520, 640, 0.14, 'square', 0.18);
    this.noiseBurst(0.08, 0.15, 3600, 3.0);
  }

  public playShock(): void {
    for (let i = 0; i < 6; i++) {
      this.tone(720 + (i % 2) * 520, 220, 0.055, 'sawtooth', 0.16, i * 0.055);
    }
  }

  public playBombTick(urgent = false): void {
    this.tone(urgent ? 1280 : 880, urgent ? 920 : 620, 0.05, 'square', urgent ? 0.13 : 0.08);
  }

  public playBombExplode(): void {
    this.tone(180, 34, 0.55, 'sawtooth', 0.34);
    this.noiseBurst(0.5, 0.35, 500, 0.5);
  }

  public playUltStart(): void {
    this.tone(260, 520, 0.22, 'triangle', 0.16);
    this.tone(520, 1040, 0.28, 'sine', 0.18, 0.08);
  }

  public playScore(isP1: boolean): void {
    const base = isP1 ? 523.25 : 440;
    this.tone(base, base, 0.14, 'triangle', 0.18, 0);
    this.tone(base * 1.25, base * 1.25, 0.14, 'triangle', 0.18, 0.09);
    this.tone(base * 1.5, base * 1.5, 0.26, 'triangle', 0.2, 0.18);
  }

  public playUiSelect(): void {
    this.tone(660, 880, 0.06, 'sine', 0.11);
  }

  public playCalibrateOk(): void {
    this.tone(587.3, 587.3, 0.1, 'triangle', 0.15, 0);
    this.tone(880, 880, 0.18, 'triangle', 0.18, 0.08);
  }

  public playMatchWin(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, n, 0.22, 'triangle', 0.2, i * 0.1);
    });
  }

  public playFeverBeat(level: 1 | 2): void {
    this.tone(115, 42, 0.11, 'sine', level >= 2 ? 0.095 : 0.075, 0);
    this.noiseBurst(0.038, level >= 2 ? 0.042 : 0.025, 7200, 1.4, 0.005);
  }

  public playSynergyUnlock(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, n * 1.02, 0.2, 'triangle', 0.17, i * 0.065);
    });
  }

  public playCourtEvent(): void {
    this.tone(260, 520, 0.24, 'sawtooth', 0.09, 0);
    this.tone(880, 1174.66, 0.28, 'sine', 0.15, 0.16);
  }

  public playNetClip(): void {
    this.tone(420, 280, 0.085, 'triangle', 0.12, 0);
    this.noiseBurst(0.04, 0.06, 2200, 1.8, 0);
  }

  public playFrogDive(): void {
    this.tone(190, 490, 0.11, 'sine', 0.16, 0);
    this.tone(490, 310, 0.09, 'triangle', 0.14, 0.09);
    this.noiseBurst(0.09, 0.08, 900, 1.1, 0.02);
  }

  public playFrogUlt(): void {
    this.tone(150, 240, 0.22, 'sine', 0.15, 0);
    this.tone(300, 1200, 0.2, 'sawtooth', 0.11, 0.22);
  }

  public playWhalePredict(): void {
    this.tone(880, 1320, 0.09, 'sine', 0.12, 0);
  }

  public playWhaleUlt(): void {
    this.tone(110, 220, 0.26, 'sine', 0.16, 0);
    this.tone(1046.5, 1046.5, 0.07, 'triangle', 0.12, 0.18);
    this.tone(1396.9, 1396.9, 0.1, 'triangle', 0.13, 0.27);
  }

  // 双带通滤波噪声模拟大满贯球馆观众欢呼与掌声浪潮
  public playCrowdCheer(big = false): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const dur = big ? 1.4 : 0.78;
    const t0 = ctx.currentTime;
    const sampleCount = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      const p = i / sampleCount;
      const env = p < 0.14 ? p / 0.14 : Math.pow(Math.max(0, 1 - (p - 0.14) / 0.86), 1.35);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    for (const [freq, q, vol] of [
      [650, 0.9, big ? 0.11 : 0.075],
      [1650, 1.35, big ? 0.085 : 0.055],
    ]) {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(freq, t0);
      filter.Q.setValueAtTime(q, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(vol, t0);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      src.start(t0);
      src.stop(t0 + dur + 0.03);
    }
    if (big) {
      this.tone(523.25, 659.25, 0.24, 'triangle', 0.06, 0.05);
      this.tone(783.99, 1046.5, 0.34, 'sine', 0.055, 0.14);
    }
  }

  public playMatchPoint(): void {
    this.tone(440, 440, 0.14, 'sawtooth', 0.09, 0);
    this.tone(659.25, 659.25, 0.24, 'triangle', 0.13, 0.12);
    this.tone(880, 880, 0.28, 'sine', 0.11, 0.22);
  }

  // 轻量纯 Web Audio 步进音序器（零外部音频依赖，受静音开关控制）
  public updateBgm(
    dt: number,
    mode: 'lobby' | 'match' | 'paused',
    theme: 'neon' | 'ice' | 'volcano',
    feverLevel: 0 | 1 | 2,
  ): void {
    if (mode === 'paused' || this.muted || !this.getCtx()) return;
    const bpm =
      mode === 'lobby'
        ? 116
        : feverLevel >= 2
          ? 142
          : feverLevel === 1
            ? 136
            : 128;
    const stepDur = 60 / bpm / 2; // 八分音符步进
    this.bgmAccum += dt;
    if (this.bgmAccum < stepDur) return;
    this.bgmAccum -= Math.min(this.bgmAccum, stepDur * 2);

    const s = this.bgmStep % 16;
    this.bgmStep = (this.bgmStep + 1) % 64;

    if (mode === 'lobby') {
      const chords = [
        [261.63, 329.63, 392.0, 493.88],
        [220.0, 261.63, 329.63, 392.0],
        [174.61, 220.0, 261.63, 349.23],
        [196.0, 246.94, 293.66, 392.0],
      ];
      const ch = chords[Math.floor((this.bgmStep - 1 + 64) % 64 / 16) % 4];
      const note = ch[s % 4];
      if (s % 2 === 0) {
        this.tone(note, note, stepDur * 1.65, 'triangle', 0.022);
      }
      if (s === 0 || s === 8) {
        this.tone(ch[0] * 0.5, ch[0] * 0.5, stepDur * 2.8, 'sine', 0.032);
      }
      return;
    }

    // 对局中按主题切换音色与音阶
    const rootPool =
      theme === 'ice'
        ? [523.25, 659.25, 783.99, 987.77, 880.0, 783.99, 659.25, 587.33]
        : theme === 'volcano'
          ? [146.83, 146.83, 174.61, 164.81, 130.81, 146.83, 196.0, 174.61]
          : [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 392.0];

    const lead = rootPool[s % rootPool.length];
    if (theme === 'ice') {
      this.tone(lead, lead, stepDur * 0.85, 'sine', feverLevel >= 1 ? 0.026 : 0.019);
    } else if (theme === 'volcano') {
      this.tone(lead, lead * 0.98, stepDur * 0.9, 'sawtooth', feverLevel >= 1 ? 0.02 : 0.015);
    } else {
      if (s % 2 === 0 || feverLevel >= 1) {
        this.tone(lead, lead, stepDur * 0.8, 'triangle', feverLevel >= 1 ? 0.024 : 0.018);
      }
    }

    // Fever 1/2 叠加轻踩镲与四拍底鼓脉冲
    if (s % 4 === 0 && feverLevel >= 2) {
      this.tone(110, 42, 0.11, 'sine', 0.065);
    }
    if (s % 2 === 1 && feverLevel >= 1) {
      this.noiseBurst(0.028, feverLevel >= 2 ? 0.024 : 0.015, 7800, 1.8);
    }
    if (s === 0 && feverLevel >= 2) {
      this.tone(lead * 2, lead * 2, stepDur * 1.4, 'sine', 0.018);
    }
  }
}
