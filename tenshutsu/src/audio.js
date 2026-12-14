// Web Audio API だけで合成する効果音・環境音・放送音
export class AudioSys {
  constructor() {
    this.ctx = null;
    this.ready = false;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 4;
    this.master.connect(comp).connect(ctx.destination);

    // 残響（ホールっぽさ）
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = this.makeImpulse(2.2, 2.6);
    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0.55;
    this.reverb.connect(this.reverbGain).connect(this.master);

    this.noiseBuf = this.makeNoise(2, 'white');
    this.brownBuf = this.makeNoise(4, 'brown');

    // 環境音：蛍光灯のハム＋空調
    this.ambient = ctx.createGain();
    this.ambient.gain.value = 0;
    this.ambient.connect(this.master);
    const hum1 = ctx.createOscillator();
    hum1.type = 'sawtooth';
    hum1.frequency.value = 100;
    const hum2 = ctx.createOscillator();
    hum2.type = 'sine';
    hum2.frequency.value = 120.4;
    const humF = ctx.createBiquadFilter();
    humF.type = 'lowpass';
    humF.frequency.value = 420;
    const humG = ctx.createGain();
    humG.gain.value = 0.018;
    hum1.connect(humF);
    hum2.connect(humF);
    humF.connect(humG).connect(this.ambient);
    hum1.start();
    hum2.start();
    this.humGain = humG;
    const air = ctx.createBufferSource();
    air.buffer = this.brownBuf;
    air.loop = true;
    const airF = ctx.createBiquadFilter();
    airF.type = 'lowpass';
    airF.frequency.value = 500;
    const airG = ctx.createGain();
    airG.gain.value = 0.22;
    air.connect(airF).connect(airG).connect(this.ambient);
    air.start();

    // 追跡時のドローン
    this.drone = ctx.createGain();
    this.drone.gain.value = 0;
    this.drone.connect(this.master);
    this.drone.connect(this.reverb);
    [55, 58.3, 82.4].forEach((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sawtooth';
      o.frequency.value = f;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 300;
      const g = ctx.createGain();
      g.gain.value = 0.05;
      o.connect(lp).connect(g).connect(this.drone);
      o.start();
    });

    this.ambient.gain.setTargetAtTime(1, ctx.currentTime, 1.5);
    this.ready = true;
  }

  get now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  makeNoise(sec, kind) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w;
    }
    return buf;
  }

  makeImpulse(sec, decay) {
    const ctx = this.ctx;
    const len = Math.floor(ctx.sampleRate * sec);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  // 汎用：ノイズバースト
  noiseBurst({ t = this.now, dur = 0.1, freq = 1000, q = 1, type = 'bandpass', gain = 0.3, attack = 0.002, pan = 0, wet = 0.2, rate = 1 } = {}) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.playbackRate.value = rate;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    src.connect(f).connect(g).connect(p);
    p.connect(this.master);
    if (wet > 0) {
      const w = ctx.createGain();
      w.gain.value = wet;
      p.connect(w).connect(this.reverb);
    }
    src.start(t, Math.random() * 1.5);
    src.stop(t + dur + 0.05);
  }

  tone({ t = this.now, freq = 440, dur = 0.5, type = 'sine', gain = 0.2, attack = 0.01, pan = 0, wet = 0.3, endFreq = null, dest = null } = {}) {
    const ctx = this.ctx;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (endFreq) o.frequency.exponentialRampToValueAtTime(endFreq, t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    o.connect(g).connect(p);
    p.connect(dest || this.master);
    if (wet > 0) {
      const w = ctx.createGain();
      w.gain.value = wet;
      p.connect(w).connect(this.reverb);
    }
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  // ---- 各種効果音 ----
  playerStep(crouch) {
    if (!this.ready) return;
    const g = crouch ? 0.05 : 0.11;
    this.noiseBurst({ dur: 0.09, freq: 260 + Math.random() * 60, q: 0.8, type: 'lowpass', gain: g, wet: 0.08 });
    this.noiseBurst({ dur: 0.04, freq: 1800, q: 2, gain: g * 0.25, wet: 0.05 });
  }

  // 革靴の足音（距離とパン付き）
  shoeStep(vol, pan) {
    if (!this.ready || vol < 0.003) return;
    const t = this.now;
    this.noiseBurst({ t, dur: 0.06, freq: 2600 + Math.random() * 300, q: 4, gain: 0.5 * vol, pan, wet: 0.5 });
    this.noiseBurst({ t, dur: 0.12, freq: 180, q: 1, type: 'lowpass', gain: 0.35 * vol, pan, wet: 0.4 });
    this.tone({ t, freq: 1300 + Math.random() * 100, dur: 0.03, type: 'square', gain: 0.03 * vol, pan, wet: 0.5 });
  }

  // 館内放送チャイム（上昇/下降）
  chime(up = true) {
    if (!this.ready) return 0;
    const t = this.now + 0.05;
    const notes = up ? [523.25, 659.25, 783.99, 1046.5] : [1046.5, 783.99, 659.25, 523.25];
    notes.forEach((f, i) => {
      this.tone({ t: t + i * 0.42, freq: f, dur: 1.4, type: 'sine', gain: 0.13, attack: 0.005, wet: 0.7 });
      this.tone({ t: t + i * 0.42, freq: f * 2.01, dur: 0.6, type: 'sine', gain: 0.03, attack: 0.005, wet: 0.7 });
    });
    return notes.length * 0.42 + 0.6;
  }

  // 声の合成（フォルマント）。pa=館内放送風、stalker=担当の者
  speak(text, { pa = false, stalker = false, staff = false, vol = 1, pan = 0, delay = 0 } = {}) {
    if (!this.ready) return 0;
    const ctx = this.ctx;
    const chars = [...text].filter((c) => !/[、。！？「」…・\s（）]/.test(c));
    const syl = pa ? 0.115 : stalker ? 0.16 : 0.1;
    const t0 = this.now + delay;
    const dur = chars.length * syl + 0.3;

    const out = ctx.createGain();
    out.gain.value = (pa ? 0.5 : stalker ? 0.55 : 0.4) * vol;
    const pn = ctx.createStereoPanner();
    pn.pan.value = pan;
    // 帯域制限（スピーカー越しの声）
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = pa ? 420 : 150;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = pa ? 3000 : 3600;
    out.connect(hp).connect(lp).connect(pn);
    pn.connect(this.master);
    const w = ctx.createGain();
    w.gain.value = pa ? 1.1 : stalker ? 0.5 : 0.2;
    pn.connect(w).connect(this.reverb);

    // 声帯（ノコギリ波）
    const src = ctx.createOscillator();
    src.type = 'sawtooth';
    const base = pa ? 230 : stalker ? 128 : 170;
    src.frequency.setValueAtTime(base * 1.08, t0);
    src.frequency.linearRampToValueAtTime(base * 0.86, t0 + dur);
    // ゆらぎ
    const vib = ctx.createOscillator();
    vib.frequency.value = stalker ? 0.7 : 5.5;
    const vibG = ctx.createGain();
    vibG.gain.value = stalker ? 6 : 2;
    vib.connect(vibG).connect(src.frequency);

    const amp = ctx.createGain();
    amp.gain.setValueAtTime(0, t0);
    const f1 = ctx.createBiquadFilter();
    f1.type = 'bandpass';
    f1.Q.value = 6;
    const f2 = ctx.createBiquadFilter();
    f2.type = 'bandpass';
    f2.Q.value = 8;
    const g2 = ctx.createGain();
    g2.gain.value = 0.6;
    src.connect(amp);
    amp.connect(f1).connect(out);
    amp.connect(f2).connect(g2).connect(out);

    const vowels = [[800, 1200], [300, 2300], [350, 1300], [500, 1900], [500, 900]];
    chars.forEach((c, i) => {
      const t = t0 + i * syl;
      const code = c.codePointAt(0);
      const v = vowels[code % 5];
      f1.frequency.setTargetAtTime(v[0], t, 0.015);
      f2.frequency.setTargetAtTime(v[1], t, 0.015);
      const peak = 0.9 + ((code >> 3) % 3) * 0.1;
      amp.gain.setTargetAtTime(peak, t + 0.01, 0.012);
      amp.gain.setTargetAtTime(0.15, t + syl * 0.72, 0.02);
      // 子音っぽいノイズ
      if (code % 3 === 0) {
        const n = ctx.createBufferSource();
        n.buffer = this.noiseBuf;
        const nf = ctx.createBiquadFilter();
        nf.type = 'highpass';
        nf.frequency.value = 3000;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0, t);
        ng.gain.linearRampToValueAtTime(0.25, t + 0.005);
        ng.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        n.connect(nf).connect(ng).connect(out);
        n.start(t, Math.random());
        n.stop(t + 0.07);
      }
      // 担当の者：音程がときどき不自然に跳ねる
      if (stalker && i % 4 === 3) src.frequency.setValueAtTime(base * (Math.random() < 0.5 ? 0.7 : 1.35), t);
    });
    amp.gain.setTargetAtTime(0, t0 + dur - 0.2, 0.05);
    src.start(t0);
    vib.start(t0);
    src.stop(t0 + dur + 0.3);
    vib.stop(t0 + dur + 0.3);
    return dur + delay;
  }

  printer() {
    if (!this.ready) return;
    const t = this.now;
    for (let i = 0; i < 9; i++) this.noiseBurst({ t: t + i * 0.07, dur: 0.06, freq: 1500 + (i % 2) * 400, q: 3, gain: 0.12, wet: 0.1 });
    this.tone({ t, freq: 220, dur: 0.7, type: 'square', gain: 0.02, wet: 0.1 });
    this.noiseBurst({ t: t + 0.7, dur: 0.05, freq: 3000, q: 2, gain: 0.2, wet: 0.2 });
  }

  stamp() {
    if (!this.ready) return;
    const t = this.now;
    this.noiseBurst({ t, dur: 0.15, freq: 140, type: 'lowpass', q: 1, gain: 0.6, wet: 0.2 });
    this.noiseBurst({ t, dur: 0.05, freq: 1200, q: 1, gain: 0.25, wet: 0.2 });
  }

  paper() {
    if (!this.ready) return;
    const t = this.now;
    this.noiseBurst({ t, dur: 0.25, freq: 4000, q: 0.7, type: 'highpass', gain: 0.08, attack: 0.05, wet: 0.1 });
    this.noiseBurst({ t: t + 0.18, dur: 0.15, freq: 3000, q: 0.7, type: 'highpass', gain: 0.06, attack: 0.03, wet: 0.1 });
  }

  bell() {
    if (!this.ready) return;
    this.tone({ freq: 1568, dur: 1.2, gain: 0.08, wet: 0.5 });
    this.tone({ freq: 3136, dur: 0.5, gain: 0.02, wet: 0.5 });
  }

  // 「順番をお守りください」時の低い警告
  denied() {
    if (!this.ready) return;
    this.tone({ freq: 196, dur: 0.6, type: 'triangle', gain: 0.12, wet: 0.4 });
    this.tone({ freq: 207.6, dur: 0.6, type: 'triangle', gain: 0.1, wet: 0.4 });
  }

  // たらい回し
  warp() {
    if (!this.ready) return;
    const t = this.now;
    this.tone({ t, freq: 420, endFreq: 50, dur: 1.8, type: 'sawtooth', gain: 0.08, attack: 0.3, wet: 0.8 });
    this.tone({ t, freq: 433, endFreq: 47, dur: 1.8, type: 'sine', gain: 0.12, attack: 0.3, wet: 0.8 });
    this.noiseBurst({ t, dur: 1.6, freq: 800, q: 0.5, type: 'lowpass', gain: 0.2, attack: 0.8, wet: 0.6 });
  }

  // 異変化の瞬間（ジジッ）
  glitch(pan = 0, vol = 1) {
    if (!this.ready) return;
    const t = this.now;
    for (let i = 0; i < 4; i++) this.noiseBurst({ t: t + i * 0.05 + Math.random() * 0.03, dur: 0.03, freq: 5000, q: 1, gain: 0.08 * vol, pan, wet: 0.3 });
    this.tone({ t, freq: 60, dur: 0.25, type: 'square', gain: 0.04 * vol, pan, wet: 0.2 });
  }

  // 捕まった瞬間
  sting() {
    if (!this.ready) return;
    const t = this.now;
    this.ambient.gain.setTargetAtTime(0, t, 0.02);
    this.drone.gain.setTargetAtTime(0, t, 0.02);
    [1760, 1864.7, 2489].forEach((f) => this.tone({ t: t + 0.6, freq: f, dur: 4, type: 'sine', gain: 0.05, attack: 1.5, wet: 0.6 }));
  }

  shutter(open = true) {
    if (!this.ready) return;
    const t = this.now;
    for (let i = 0; i < 40; i++) this.noiseBurst({ t: t + i * 0.09, dur: 0.08, freq: 600 + Math.random() * 300, q: 2, gain: 0.12, wet: 0.4 });
    this.tone({ t, freq: 70, dur: 3.6, type: 'sawtooth', gain: 0.04, attack: 0.3, wet: 0.3 });
  }

  heartbeat(vol = 1) {
    if (!this.ready) return;
    const t = this.now;
    this.tone({ t, freq: 60, endFreq: 40, dur: 0.15, gain: 0.35 * vol, wet: 0 });
    this.tone({ t: t + 0.22, freq: 55, endFreq: 38, dur: 0.15, gain: 0.25 * vol, wet: 0 });
  }

  clockTick() {
    if (!this.ready) return;
    this.noiseBurst({ dur: 0.02, freq: 4000, q: 4, gain: 0.05, wet: 0.3 });
  }

  setDrone(v) {
    if (!this.ready) return;
    this.drone.gain.setTargetAtTime(v, this.now, 0.6);
  }

  setAmbient(v) {
    if (!this.ready) return;
    this.ambient.gain.setTargetAtTime(v, this.now, 0.3);
  }

  stopAll() {
    if (!this.ready) return;
    this.ambient.gain.setTargetAtTime(0, this.now, 0.3);
    this.drone.gain.setTargetAtTime(0, this.now, 0.3);
  }
}
