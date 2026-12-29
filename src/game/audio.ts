/** Tiny synthesised soundscape: no audio assets required. */
export class Audio {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private out: GainNode | null = null;
  private breathT = 0;
  private heartT = 0;
  private last: Record<string, number> = {};
  muted = false;

  start() {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(this.ctx.destination);
      this.noise = this.ctx.createBuffer(1, this.ctx.sampleRate, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    } catch {
      this.ctx = null;
    }
  }

  private tone(freq: number, dur: number, vol: number, type: OscillatorType = "sine", delay = 0) {
    const c = this.ctx!;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    const t = c.currentTime + delay;
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.out!);
    o.start(t);
    o.stop(t + dur);
  }

  private hiss(freq: number, q: number, dur: number, vol: number, attack = 0.005) {
    const c = this.ctx!;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.001, c.currentTime);
    g.gain.linearRampToValueAtTime(vol, c.currentTime + attack);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + attack + dur);
    s.connect(f).connect(g).connect(this.out!);
    s.start(c.currentTime, Math.random() * 0.5, attack + dur + 0.05);
  }

  play(type: string, volume: number) {
    if (!this.ctx || this.muted || volume < 0.03) return;
    const now = this.ctx.currentTime;
    if (now - (this.last[type] ?? 0) < 0.06) return;
    this.last[type] = now;
    const v = Math.min(1, volume);
    const j = 0.9 + Math.random() * 0.2;
    switch (type) {
      case "spark": case "clang": case "barrier":
        this.tone(1250 * j, 0.25, 0.09 * v, "triangle");
        this.tone(2870 * j, 0.18, 0.05 * v);
        this.hiss(4200, 1.5, 0.08, 0.25 * v);
        break;
      case "metalbreak":
        this.tone(620 * j, 0.4, 0.14 * v, "square");
        this.hiss(2500, 0.8, 0.3, 0.5 * v);
        break;
      case "wood": case "stuck":
        this.tone(190 * j, 0.12, 0.3 * v, "triangle");
        this.hiss(700, 2, 0.1, 0.4 * v);
        break;
      case "shieldbreak": case "crack": case "sever":
        this.hiss(900, 0.7, 0.35, 0.8 * v);
        this.tone(110, 0.25, 0.3 * v, "sawtooth");
        break;
      case "blood":
        this.hiss(420, 1, 0.16, 0.7 * v);
        this.tone(85 * j, 0.14, 0.35 * v);
        break;
      case "thud": case "death":
        this.tone(70 * j, 0.22, 0.45 * v);
        this.hiss(220, 1, 0.14, 0.5 * v);
        break;
      case "bell":
        for (const [f, a] of [[131, 0.35], [262, 0.2], [313, 0.15], [524, 0.08]] as const) this.tone(f, 2.8, a * v);
        break;
      case "flame": case "explode":
        this.hiss(500, 0.4, 0.6, 0.6 * v, 0.05);
        break;
      case "shrine": case "forge":
        this.tone(523, 0.9, 0.12 * v);
        this.tone(784, 0.9, 0.1 * v, "sine", 0.12);
        break;
      case "rift":
        this.tone(330, 0.5, 0.1 * v, "sawtooth");
        this.tone(337, 0.5, 0.1 * v, "sawtooth");
        break;
    }
  }

  body(dt: number, fatigue: number, blood: number) {
    if (!this.ctx || this.muted) return;
    this.breathT -= dt;
    if (fatigue > 0.3 && this.breathT <= 0) {
      this.breathT = 1.9 - fatigue * 1.3;
      this.hiss(850, 1.2, 0.25 + (1 - fatigue) * 0.2, fatigue * 0.22, 0.18);
    }
    this.heartT -= dt;
    if (blood < 0.8 && this.heartT <= 0) {
      this.heartT = 0.55 + (blood - 0.5);
      this.tone(52, 0.12, 0.5);
      this.tone(48, 0.12, 0.35, "sine", 0.16);
    }
  }

  dispose() {
    void this.ctx?.close();
    this.ctx = null;
  }
}
