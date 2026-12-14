// ゲーム進行：時刻・整理券・呼び出し放送・窓口手続き・書類・クリア判定・警戒度
import * as THREE from 'three';
import { WINDOWS, WARP_POINTS, collideCircle } from './floor.js';
import { makeDocument } from './documents.js';

export const SEC_PER_MIN = 16; // 現実16秒＝ゲーム内1分（30分で8分）
export const LIMIT_MIN = 30; // 16:45 → 17:15
export const ALERT_RELEASE = 55;

const NEED_LABEL = { 2: '住民票', 3: '納税証明書', 4: '確認印' };
const DOC_KIND = { 2: 'juminhyo', 3: 'nozei', 4: 'kakunin' };
const numText = (n) => String(n);

export class Game {
  constructor({ ui, audio, player, world, staff }) {
    this.ui = ui;
    this.audio = audio;
    this.player = player;
    this.world = world;
    this.staff = staff;
    this.anomaly = null; // 段階4で接続
    this.stalker = null; // 段階3で接続
    this.onEnd = null;
  }

  start(name) {
    this.name = name;
    this.min = 0;
    this.realT = 0;
    this.ticket = null;
    this.form = null;
    this.docs = { 2: null, 3: null, 4: null };
    this.myCall = null;
    this.nextCall = 9;
    this.othersSinceMine = 0;
    this.paQueue = [];
    this.paBusy = 0;
    this.alert = 0;
    this.released = false;
    this.phase = 'play'; // play / escaping / over / clear
    this.warned = {};
    this.shutterOpen = 0;
    this.busy = 0; // 窓口でのやり取り中
    this.firstDoc = true;
    this.world.shutterCollider.disabled = false;
    this.world.shutter.position.y = 2.85 / 2;
    this.ui.reset();
    this.refreshHUD();
    setTimeout(() => {
      if (this.phase !== 'play') return;
      this.broadcast('本日は○○市役所をご利用いただき、ありがとうございます。まもなく閉庁時間となります。お手続きの方はお急ぎください。');
    }, 2500);
  }

  // ---- 時刻 ----
  get clock() {
    const total = 45 + this.min;
    return { h: 16 + Math.floor(total / 60), m: total % 60 };
  }

  advanceTime(minutes) {
    this.min += minutes;
  }

  // ---- 警戒度 ----
  bumpAlert(v) {
    this.alert = Math.min(100, this.alert + v);
  }

  // ---- 放送（順番に流す） ----
  broadcast(text, { chime = true, onStart = null, endChime = false } = {}) {
    this.paQueue.push({ text, chime, onStart, endChime });
  }

  updatePA(dt) {
    if (this.paBusy > 0) {
      this.paBusy -= dt;
      return;
    }
    const item = this.paQueue.shift();
    if (!item) return;
    const chimeDur = item.chime ? this.audio.chime(true) || 1.9 : 0;
    setTimeout(() => {
      if (this.phase === 'over' && !item.force) return;
      if (item.onStart) item.onStart();
      const dur = this.audio.speak(item.text, { pa: true }) || item.text.length * 0.11;
      this.ui.say(item.text, 'pa', Math.max(3.5, dur + 1.2));
      if (item.endChime) setTimeout(() => this.audio.chime(false), dur * 1000 + 200);
    }, chimeDur * 1000);
    this.paBusy = chimeDur + item.text.length * 0.115 + 1.6;
  }

  // ---- 呼び出し ----
  neededWindows() {
    if (!this.ticket) return [];
    if (!this.form) return [1];
    const rest = [2, 3, 4].filter((n) => !this.docs[n]);
    return rest.length ? rest : [1];
  }

  otherNumber() {
    const base = this.ticket || 40;
    let n;
    do n = base - 18 + Math.floor(Math.random() * 36);
    while (n === this.ticket || n <= 0);
    return n;
  }

  makeCall() {
    const needs = this.neededWindows();
    const canMine = this.ticket && needs.length && !this.myCall && this.phase === 'play';
    if (canMine && (this.othersSinceMine >= 2 || Math.random() < 0.35)) {
      // 異変化中の窓口に呼ばれることもある（気づけるかどうか）
      const w = needs[Math.floor(Math.random() * needs.length)];
      const num = this.ticket;
      this.othersSinceMine = 0;
      this.myCall = { window: w, until: Infinity, pending: true };
      this.broadcast(`${numText(num)}番の方、${w}番窓口へお越しください。`, {
        onStart: () => {
          if (this.myCall && this.myCall.window === w) {
            this.myCall.pending = false;
            this.myCall.until = this.realT + 45;
          }
        },
      });
    } else {
      const w = 1 + Math.floor(Math.random() * 4);
      this.othersSinceMine++;
      this.broadcast(`${numText(this.otherNumber())}番の方、${w}番窓口へお越しください。`);
    }
  }

  updateCalls(dt) {
    this.nextCall -= dt;
    if (this.nextCall <= 0 && this.paQueue.length === 0) {
      this.makeCall();
      this.nextCall = 13 + Math.random() * 6;
    }
    if (this.myCall && !this.myCall.pending && this.realT > this.myCall.until) {
      const n = this.ticket;
      this.myCall = null;
      this.broadcast(`${numText(n)}番の方、いらっしゃいませんか。`, { chime: false });
      this.nextCall = Math.min(this.nextCall, 8);
    }
  }

  // ---- インタラクト ----
  interactables() {
    const list = [];
    const ip = this.world.interactPoints;
    list.push({ id: 'ticket', pos: ip.ticket, range: 2.0, label: this.ticket ? '整理券（取得済み）' : '整理券を取る' });
    for (const no of [1, 2, 3, 4]) {
      const w = WINDOWS[no];
      list.push({ id: 'window' + no, pos: ip['window' + no], range: 2.3, label: `${no}番窓口 ${this.signName(no)}で手続きする` });
    }
    list.push({ id: 'shutter', pos: ip.shutter, range: 2.6, label: 'シャッターを調べる' });
    this.world.benches.forEach((b, i) => list.push({ id: 'bench' + i, pos: b.center, range: 1.9, label: '座って順番を待つ' }));
    return list;
  }

  signName(no) {
    return this.anomaly ? this.anomaly.currentName(no) : WINDOWS[no].name;
  }

  staffSay(no, text, dur = 3.5) {
    const npc = this.staff.byWindow(no);
    const pos = npc ? npc.h.root.position : new THREE.Vector3();
    this.ui.say(text, 'staff', dur, npc ? `${npc.name}` : '職員');
    this.audio.speak(text, { staff: true, vol: 0.8, pan: this.panOf(pos) });
  }

  panOf(pos) {
    const p = this.player.pos;
    const right = new THREE.Vector3(Math.cos(this.player.yaw), 0, -Math.sin(this.player.yaw));
    const d = new THREE.Vector3(pos.x - p.x, 0, pos.z - p.z);
    const l = d.length() || 1;
    return Math.max(-0.8, Math.min(0.8, d.dot(right) / l));
  }

  interact(id) {
    if (this.busy > 0 || this.phase === 'over' || this.phase === 'clear') return;
    if (id === 'ticket') return this.takeTicket();
    if (id === 'shutter') {
      this.ui.say(this.shutterOpen ? 'シャッターは開いている。' : 'シャッターは閉まっている。「本日の業務は終了しました」', 'sys', 3);
      return;
    }
    if (id.startsWith('bench')) {
      const b = this.world.benches[+id.slice(5)];
      const seat = b.seats.reduce((a, s) => (s.distanceTo(this.player.pos) < a.distanceTo(this.player.pos) ? s : a));
      this.player.sit(b, seat);
      this.ui.say(this.ticket ? '（ベンチに座り、順番を待つふりをした）' : '（ベンチに座った……整理券は持っていない）', 'sys', 3);
      return;
    }
    if (id.startsWith('window')) return this.atWindow(+id.slice(6));
  }

  takeTicket() {
    if (this.ticket) {
      this.ui.say(`整理券は持っている。${String(this.ticket).padStart(3, '0')}番。`, 'sys', 2.5);
      return;
    }
    this.ticket = 40 + Math.floor(Math.random() * 50);
    this.audio.printer();
    this.ui.say(`整理券 ${String(this.ticket).padStart(3, '0')}番 を受け取った。呼ばれるまでお待ちください。`, 'sys', 4);
    this.othersSinceMine = 1;
    this.nextCall = Math.min(this.nextCall, 5);
    this.refreshHUD();
  }

  atWindow(no) {
    this.busy = 1.2;
    // 案内板が異変化している窓口 → たらい回し
    if (this.anomaly && this.anomaly.isAnomalous(no)) {
      this.tarai(no);
      return;
    }
    if (!this.ticket) {
      this.staffSay(no, '恐れ入りますが、整理券をお取りになって、お待ちください。');
      return;
    }
    if (!this.myCall || this.myCall.pending || this.myCall.window !== no) {
      this.staffSay(no, '順番をお守りください。');
      this.audio.denied();
      this.bumpAlert(18);
      if (this.stalker) this.stalker.notify(WINDOWS[no].stand[0], WINDOWS[no].stand[1]);
      return;
    }
    this.process(no);
  }

  process(no) {
    this.busy = 2;
    if (no === 1) {
      if (!this.form) {
        this.form = makeDocument('form', this.name);
        this.audio.paper();
        this.staffSay(no, '転出届ですね。住民票、納税証明書、確認印をそろえて、こちらへご提出ください。', 5);
        this.afterDoc();
      } else if ([2, 3, 4].every((n) => this.docs[n])) {
        this.submit();
        return;
      } else {
        this.staffSay(no, '書類がおそろいでないようです。');
        return;
      }
    } else if (!this.form) {
      this.staffSay(no, '先に総合案内で、用紙をお受け取りください。');
      return;
    } else if (!this.docs[no]) {
      this.docs[no] = makeDocument(DOC_KIND[no], this.name);
      if (no === 2) {
        this.audio.printer();
        this.staffSay(no, '住民票の写しです。ご本人様で、お間違いないですね。', 4);
      } else if (no === 3) {
        this.audio.printer();
        this.staffSay(no, '納税証明書です。未納は……ございませんでした。', 4);
      } else {
        this.audio.stamp();
        this.staffSay(no, '確認いたしました。こちら、確認印です。', 4);
      }
      this.afterDoc();
    }
    this.myCall = null;
    this.nextCall = Math.min(this.nextCall, 7);
    this.refreshHUD();
  }

  afterDoc() {
    if (this.firstDoc) {
      this.firstDoc = false;
      setTimeout(() => this.ui.say('書類を受け取った。（所持書類から内容を確認できる）', 'sys', 3.5), 1800);
    }
  }

  submit() {
    this.phase = 'escaping';
    this.myCall = null;
    this.audio.stamp();
    this.staffSay(1, '……はい。転出届、受理しました。どうぞ、お気をつけてお帰りください。', 5);
    this.refreshHUD();
    setTimeout(() => {
      this.broadcast('ただいまより、正面玄関のシャッターを開けます。', { chime: true });
      setTimeout(() => {
        this.audio.shutter(true);
        this.shutterOpen = 0.001;
      }, 5200);
    }, 3500);
  }

  // たらい回し：反対側へ飛ばされ、時計が5分進む
  tarai(no) {
    this.busy = 3;
    this.staffSay(no, 'それはうちじゃないですね。', 2.5);
    this.player.frozen = true;
    setTimeout(() => {
      this.ui.fade(1, 500);
      this.audio.warp();
    }, 900);
    setTimeout(() => {
      const [wx, wz] = WINDOWS[no].stand;
      let best = WARP_POINTS[0];
      let bd = -1;
      for (const p of WARP_POINTS) {
        const d = Math.hypot(p[0] - wx, p[1] - wz);
        if (d > bd && (!this.stalker || this.stalker.distanceTo(p[0], p[1]) > 6)) {
          bd = d;
          best = p;
        }
      }
      this.player.seated = null;
      this.player.crouching = false;
      this.player.pos.set(best[0], 0, best[1]);
      collideCircle(this.player.pos, this.player.radius, this.world.colliders);
      this.player.yaw = Math.atan2(-(wx - best[0]), -(wz - best[1]));
      this.advanceTime(5);
      this.bumpAlert(22);
      if (this.anomaly) this.anomaly.onTarai(no);
    }, 1500);
    setTimeout(() => {
      this.ui.fade(0, 900);
      this.player.frozen = false;
      this.ui.say('（たらい回しにされた。時計が進んでいる……）', 'sys', 4);
    }, 2300);
  }

  refreshHUD() {
    const ui = this.ui;
    ui.setTicket(this.ticket);
    const docs = [];
    if (this.form) docs.push(this.form);
    [2, 3, 4].forEach((n) => this.docs[n] && docs.push(this.docs[n]));
    ui.setDocs(docs);
    let obj = '';
    if (this.phase === 'escaping') obj = 'シャッターから外へ出る';
    else if (!this.ticket) obj = '発券機で整理券を取る';
    else if (!this.form) obj = '番号を呼ばれたら 1番「総合案内」で転出届の用紙をもらう';
    else {
      const rest = [2, 3, 4].filter((n) => !this.docs[n]);
      if (rest.length) obj = `必要書類：${rest.map((n) => `${NEED_LABEL[n]}(${n}番)`).join('・')}`;
      else obj = '番号を呼ばれたら 1番「総合案内」へ提出する';
    }
    ui.setObjective(obj);
  }

  // ---- 毎フレーム ----
  update(dt) {
    if (this.phase === 'over' || this.phase === 'clear') return;
    this.realT += dt;
    this.busy = Math.max(0, this.busy - dt);
    if (this.phase === 'play') this.min += dt / SEC_PER_MIN;
    this.updatePA(dt);
    if (this.phase === 'play') this.updateCalls(dt);

    // 時間経過で警戒度がじわじわ上がる
    this.alert = Math.min(100, this.alert + dt * 0.22);
    if (!this.released && this.alert >= ALERT_RELEASE && this.phase !== 'over') {
      this.released = true;
      this.paQueue.unshift({
        text: 'お客様のご案内のため、担当の者が参ります。そのまま、お待ちください。',
        chime: true,
        onStart: () => this.stalker && this.stalker.release(),
      });
    }

    // 閉庁の予告
    const c = this.clock;
    if (this.phase === 'play') {
      if (this.min >= 15 && !this.warned[15]) {
        this.warned[15] = true;
        this.broadcast('閉庁15分前となりました。本日の受付は、17時15分で終了いたします。');
      }
      if (this.min >= 25 && !this.warned[25]) {
        this.warned[25] = true;
        this.broadcast('閉庁5分前です。お手続き中の方は、お急ぎください。お急ぎください。');
        this.bumpAlert(10);
      }
      if (this.min >= LIMIT_MIN) this.closingTime();
    }

    // シャッター
    if (this.shutterOpen > 0 && this.shutterOpen < 1) {
      this.shutterOpen = Math.min(1, this.shutterOpen + dt / 4);
      this.world.shutter.position.y = 2.85 / 2 + this.shutterOpen * 2.55;
      if (this.shutterOpen > 0.75) this.world.shutterCollider.disabled = true;
    }
    if (this.phase === 'escaping' && this.world.shutterCollider.disabled && this.player.pos.z > 13.3) this.escape();

    // HUD
    this.ui.drawClock(c.h, c.m, this.min >= 25);
    const tags = [];
    if (this.myCall && !this.myCall.pending) {
      const left = Math.max(0, Math.ceil(this.myCall.until - this.realT));
      tags.push(`呼出中：${this.myCall.window}番窓口（${left}秒）`);
    }
    if (this.player.seated) tags.push('着席中（調べる で立つ）');
    else if (this.player.crouching) tags.push('しゃがみ');
    this.ui.setStatus(tags);
  }

  closingTime() {
    this.phase = 'over';
    this.player.frozen = true;
    this.paQueue = [];
    this.audio.chime(false);
    const text = '17時15分になりました。本日の業務は、終了いたしました。';
    setTimeout(() => {
      this.audio.speak(text, { pa: true });
      this.ui.say(text, 'pa', 6);
    }, 1900);
    setTimeout(() => {
      this.world.lightsOut = true;
      this.audio.stopAll();
    }, 6500);
    setTimeout(() => {
      if (this.onEnd) this.onEnd('time');
    }, 9000);
  }

  escape() {
    this.phase = 'clear';
    this.player.frozen = true;
    this.ui.fade(1, 1500);
    this.audio.stopAll();
    setTimeout(() => this.onEnd && this.onEnd('clear'), 1700);
  }

  // 捕まった
  caught() {
    if (this.phase === 'over' || this.phase === 'clear') return;
    this.phase = 'over';
    this.paQueue = [];
    if (this.onCaught) this.onCaught();
  }
}
