// 案内板の異変：課名がときどき変わる
import { WINDOWS } from './floor.js';
import { drawSign, drawDirectory } from './textures.js';

const VARIANTS = {
  1: ['葬合案内', 'お迎え課'],
  2: ['死民課', 'お迎え課'],
  3: ['贄務課', 'お迎え課'],
  4: ['福死課', 'お迎え課'],
};

export class AnomalySys {
  constructor({ world, game, audio, player }) {
    this.world = world;
    this.game = game;
    this.audio = audio;
    this.player = player;
    this.names = { 1: WINDOWS[1].name, 2: WINDOWS[2].name, 3: WINDOWS[3].name, 4: WINDOWS[4].name };
    this.active = {}; // no -> 残り秒
    this.next = 28;
    this.flash = 0;
  }

  isAnomalous(no) {
    return this.active[no] > 0;
  }

  currentName(no) {
    return this.names[no];
  }

  redraw(no) {
    const s = this.world.signs[no];
    const odd = this.isAnomalous(no);
    drawSign(s.canvas, {
      number: no,
      label: this.names[no],
      // 色はほんの少しだけ違う
      bg: odd ? '#1d4a86' : '#1f4f8a',
    });
    s.tex.needsUpdate = true;
    const d = this.world.signs.directory;
    drawDirectory(d.canvas, this.names);
    d.tex.needsUpdate = true;
  }

  trigger(no) {
    const v = VARIANTS[no];
    // 「お迎え課」はたまにだけ
    this.names[no] = Math.random() < 0.25 ? v[1] : v[0];
    this.active[no] = 13 + Math.random() * 9;
    this.redraw(no);
    const w = WINDOWS[no];
    const pan = this.game.panOf({ x: w.sign[0], z: w.sign[2] });
    const d = Math.hypot(this.player.pos.x - w.sign[0], this.player.pos.z - w.sign[2]);
    this.audio.glitch(pan, Math.max(0.2, 1 - d / 25));
    this.flash = 0.5;
  }

  restore(no) {
    this.active[no] = 0;
    this.names[no] = WINDOWS[no].name;
    this.redraw(no);
  }

  onTarai(no) {
    // たらい回しの後もしばらくそのまま
    this.active[no] = Math.max(this.active[no], 6);
  }

  update(dt) {
    if (this.game.phase !== 'play' && this.game.phase !== 'escaping') return;
    this.flash = Math.max(0, this.flash - dt);
    for (const k of Object.keys(this.active)) {
      if (this.active[k] > 0) {
        this.active[k] -= dt;
        if (this.active[k] <= 0) this.restore(+k);
      }
    }
    this.next -= dt;
    if (this.next <= 0) {
      // 自分が呼ばれている窓口が狙われやすい
      const call = this.game.myCall;
      let no;
      if (call && !call.pending && Math.random() < 0.5) no = call.window;
      else no = 1 + Math.floor(Math.random() * 4);
      if (!this.isAnomalous(no)) this.trigger(no);
      // 時間が進むほど頻度が上がる
      this.next = Math.max(12, 30 - this.game.min * 0.5) + Math.random() * 10;
    }
  }
}
