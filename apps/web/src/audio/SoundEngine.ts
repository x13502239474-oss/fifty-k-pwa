class SoundEngineImpl {
  private ctx: AudioContext | null = null;
  private enabled = true;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  private getContext(): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'sine',
    gainPeak = 0.08,
    delay = 0,
  ): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.exponentialRampToValueAtTime(gainPeak, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  playTap(): void {
    this.tone(540, 0.045, 'triangle', 0.05);
  }

  playDeal(): void {
    this.tone(360, 0.06, 'sine', 0.04);
    this.tone(440, 0.06, 'sine', 0.04, 0.05);
  }

  playCard(): void {
    this.tone(320, 0.07, 'triangle', 0.08);
    this.tone(480, 0.07, 'sine', 0.05, 0.025);
  }

  playPass(): void {
    this.tone(210, 0.09, 'sine', 0.05);
  }

  play50K(): void {
    this.tone(440, 0.14, 'triangle', 0.09, 0);
    this.tone(554, 0.14, 'triangle', 0.09, 0.06);
    this.tone(659, 0.22, 'triangle', 0.11, 0.12);
  }

  playBomb(): void {
    this.tone(110, 0.24, 'sawtooth', 0.11, 0);
    this.tone(72, 0.28, 'sine', 0.14, 0.04);
  }

  playJokerBomb(): void {
    this.tone(130, 0.26, 'sawtooth', 0.1, 0);
    this.tone(523, 0.18, 'triangle', 0.09, 0.05);
    this.tone(784, 0.28, 'triangle', 0.1, 0.12);
  }

  playDeclare(): void {
    this.tone(392, 0.14, 'triangle', 0.1, 0);
    this.tone(587, 0.24, 'triangle', 0.11, 0.09);
  }

  playVictory(win: boolean): void {
    if (win) {
      this.tone(523, 0.14, 'triangle', 0.09, 0);
      this.tone(659, 0.14, 'triangle', 0.09, 0.09);
      this.tone(784, 0.26, 'triangle', 0.11, 0.18);
    } else {
      this.tone(330, 0.16, 'sine', 0.07, 0);
      this.tone(262, 0.25, 'sine', 0.07, 0.12);
    }
  }
}

export const SoundEngine = new SoundEngineImpl();
