// 纯 Web Audio API 程序化音效引擎（零外部音频依赖）
export class AudioEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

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

  // 极限精准弹反大招：清脆金属拼刀音 + 亮高音泛音
  public playParrySuccess(): void {
    this.tone(980, 1520, 0.18, 'triangle', 0.22, 0);
    this.tone(1480, 2240, 0.22, 'sine', 0.18, 0.02);
    this.tone(440, 220, 0.16, 'square', 0.14, 0);
    this.noiseBurst(0.14, 0.22, 3400, 2.4);
  }

  // 出拍过早 / 时机偏差提示音
  public playParryFail(): void {
    this.tone(240, 110, 0.14, 'sawtooth', 0.16);
    this.noiseBurst(0.1, 0.14, 720, 0.9);
  }

  // 每次涨能轻量清脆滴音
  public playEnergyGain(big = false): void {
    if (big) {
      this.tone(740, 1120, 0.08, 'sine', 0.075, 0.02);
      this.tone(1120, 1480, 0.09, 'triangle', 0.06, 0.06);
    } else {
      this.tone(620, 860, 0.07, 'sine', 0.055, 0.02);
    }
  }

  // 能量满 100% 必杀就绪三连和弦
  public playUltReady(): void {
    this.tone(587.3, 587.3, 0.12, 'triangle', 0.14, 0);
    this.tone(880, 880, 0.14, 'triangle', 0.15, 0.06);
    this.tone(1174.6, 1320, 0.24, 'sine', 0.16, 0.12);
  }

  // 自由练习场 / 选人切换角色轻快音
  public playCharSwitch(): void {
    this.tone(520, 780, 0.07, 'triangle', 0.11, 0);
    this.tone(780, 1040, 0.09, 'sine', 0.09, 0.05);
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
    this.tone(220, 560, 0.26, 'sawtooth', 0.18);
    this.tone(520, 1280, 0.34, 'sine', 0.2, 0.06);
    this.noiseBurst(0.24, 0.14, 1800, 1.4, 0.04);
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
}
