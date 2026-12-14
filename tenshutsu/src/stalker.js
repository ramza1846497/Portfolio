// 追跡者「担当の者」
import * as THREE from 'three';
import { createHumanoid, setSeated, walkPose } from './humanoid.js';
import { nameTagTexture, drawNameTag, faceTexture } from './textures.js';
import { BACK_SEATS, segmentBlocked, collideCircle } from './floor.js';
import { NavGrid } from './nav.js';
import { SURNAMES } from './staff.js';

const BOW = (110 * Math.PI) / 180;
const VIEW_RANGE = 15;
const VIEW_HALF = (55 * Math.PI) / 180;
const CATCH_DIST = 0.85;

const LINES_IDLE = ['お待たせいたしておりませんでした。', 'ご本人様は、ご本人様ですか。', '番号札を、お持ちでございますか。', 'こちらの窓口は、ございません。', 'ご記入、いただきましたでしょうか。'];
const LINES_CHASE = ['お待たせいたしておりませんでした。', 'ご案内いたします。ご案内いたします。', 'お手続きは、こちらでございます。', 'ご本人様、ご本人様。'];
const LINES_LOST = ['担当の者を呼んでまいります。', '少々お待ちくださいませんでした。', '……ただいま、席を外しております。'];

export class Stalker {
  constructor({ scene, world, game, player, audio, ui, camera, seatIndex, playerName }) {
    this.world = world;
    this.game = game;
    this.player = player;
    this.audio = audio;
    this.ui = ui;
    this.camera = camera;
    this.playerName = playerName;
    this.nav = new NavGrid(world.colliders.filter((c) => c !== world.shutterCollider));

    const seat = BACK_SEATS[seatIndex];
    this.seat = seat;
    this.dept = seat.dept;
    this.tagCanvas = null;
    const nameTex = nameTagTexture(this.dept, this.randomName());
    this.nameTex = nameTex;
    this.faceTex = faceTexture({ smile: true });
    const idTex = nameTagTexture('担当', playerName, { id: true });
    const h = (this.h = createHumanoid({ armScale: 1.16, faceMode: 'board', nameTex, idTex, chair: true, faceTex: this.faceTex }));
    h.root.scale.setScalar(1.05);
    h.root.position.set(seat.pos[0], 0, seat.pos[1]);
    h.root.rotation.y = seat.yaw;
    setSeated(h);
    scene.add(h.root);
    // 椅子は席に残す
    this.chair = h.chair;
    h.root.remove(this.chair);
    this.chair.position.set(seat.pos[0], 0, seat.pos[1]);
    this.chair.rotation.y = seat.yaw;
    this.chair.scale.setScalar(1.05);
    scene.add(this.chair);

    this.pos = h.root.position;
    // 捕まった瞬間だけ顔を照らす灯り
    this.catchLight = new THREE.PointLight(0xffe8d0, 0, 3, 1.4);
    scene.add(this.catchLight);
    this.yaw = seat.yaw;
    this.state = 'lurk';
    this.stateT = 0;
    this.bow = 0;
    this.walkPhase = 0;
    this.speed = 0;
    this.chaseSpeed = 2.5;
    this.path = null;
    this.pathT = 0;
    this.target = null;
    this.lastSeen = new THREE.Vector3();
    this.unseenT = 0;
    this.lineT = 8;
    this.ignoreT = 0;
    this.wasInView = false;
    this.seeing = false;
    this.lastStepSign = 0;
    this.heartT = 0;
  }

  randomName() {
    const n = SURNAMES[Math.floor(Math.random() * SURNAMES.length)];
    if (this.lastName === n) return this.randomName();
    this.lastName = n;
    return n;
  }

  changeName() {
    drawNameTag(this.nameTex.userData.canvas, this.dept, this.randomName());
    this.nameTex.needsUpdate = true;
  }

  distanceTo(x, z) {
    return Math.hypot(this.pos.x - x, this.pos.z - z);
  }

  get headPos() {
    return this.h.head.getWorldPosition(new THREE.Vector3());
  }

  // ---- 名札・IDカードの見え方 ----
  lookables() {
    const list = [
      {
        pos: () => this.h.nameTag.getWorldPosition(new THREE.Vector3()),
        text: () => `名札：${this.dept}　${this.lastName}`,
        range: 3.4,
      },
      {
        pos: () => this.h.card.children[2].getWorldPosition(new THREE.Vector3()),
        text: () => `IDカード：「${this.playerName}」`,
        range: this.state === 'lurk' ? 3.4 : 2.2,
      },
    ];
    return list;
  }

  release() {
    if (this.state !== 'lurk') return;
    this.setState('rise');
  }

  setState(s) {
    this.state = s;
    this.stateT = 0;
    this.path = null;
  }

  say(text, force = false) {
    const d = this.distanceTo(this.player.pos.x, this.player.pos.z);
    if (!force && d > 13) return;
    this.ui.say(text, 'stalker', 3.8, '担当の者');
  }

  // プレイヤーが隠れているか
  playerHidden() {
    const p = this.player;
    if (!p.crouching) return false;
    for (const c of this.world.hideSpots) {
      const cx = Math.max(c.minX, Math.min(p.pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(p.pos.z, c.maxZ));
      if (Math.hypot(p.pos.x - cx, p.pos.z - cz) < 0.75) return true;
    }
    return false;
  }

  // 視界判定：扇形＋遮蔽レイ
  canSee() {
    const p = this.player;
    const dx = p.pos.x - this.pos.x;
    const dz = p.pos.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (this.playerHidden() && d > 1.0) return false;
    const eye = this.headPos;
    eye.y = Math.max(eye.y, 0.7);
    const target = new THREE.Vector3(p.pos.x, p.eye - 0.1, p.pos.z);
    // 整理券なしで座っていると目立つ
    const seatedNoTicket = p.seated && !this.game.ticket;
    let inCone = d < 1.6;
    if (!inCone && d < VIEW_RANGE) {
      let a = Math.atan2(dx, dz) - this.yaw;
      a = Math.atan2(Math.sin(a), Math.cos(a));
      inCone = Math.abs(a) < VIEW_HALF || (seatedNoTicket && d < 10);
    }
    if (!inCone) return false;
    return !segmentBlocked(eye, target, this.world.colliders);
  }

  pickWanderTarget() {
    const p = this.player.pos;
    const near = Math.random() < 0.3 + this.game.alert / 250;
    return this.nav.randomPoint((x, z) => {
      const d = Math.hypot(x - p.x, z - p.z);
      if (near) return d > 3 && d < 9;
      return d > 4 && Math.hypot(x - this.pos.x, z - this.pos.z) > 5;
    });
  }

  moveTowards(tx, tz, speed, dt) {
    const dx = tx - this.pos.x;
    const dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.05) return d;
    const step = Math.min(d, speed * dt);
    this.pos.x += (dx / d) * step;
    this.pos.z += (dz / d) * step;
    collideCircle(this.pos, 0.3, this.world.colliders, false);
    const targetYaw = Math.atan2(dx, dz);
    let dy = targetYaw - this.yaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yaw += dy * Math.min(1, dt * 6);
    this.speed = speed;
    return d;
  }

  followPath(goalX, goalZ, speed, dt, repath = 0.6) {
    this.pathT -= dt;
    if (!this.path || this.pathT <= 0) {
      this.path = this.nav.findPath(this.pos.x, this.pos.z, goalX, goalZ);
      this.pathT = repath;
    }
    if (!this.path || !this.path.length) {
      this.speed = 0;
      return true;
    }
    const [wx, wz] = this.path[0];
    const d = this.moveTowards(wx, wz, speed, dt);
    if (d < 0.25) this.path.shift();
    return this.path.length === 0;
  }

  update(dt, t) {
    this.stateT += dt;
    const p = this.player;
    const distP = this.distanceTo(p.pos.x, p.pos.z);
    this.speed = 0;
    if (this.game.phase === 'over' && this.state !== 'catch') return;

    switch (this.state) {
      case 'lurk': {
        // 見るたびに名札の名前が変わる
        const inView = this.isInView();
        if (inView && !this.wasInView) this.changeName();
        this.wasInView = inView;
        this.h.head.rotation.y = Math.sin(t * 0.2) * 0.1;
        break;
      }
      case 'rise': {
        // ゆっくり立ち上がり、深く頭を下げる
        const k = Math.min(1, this.stateT / 2.5);
        this.h.hips.position.y = 0.55 + (0.88 - 0.55) * Math.min(1, k * 2);
        this.h.legs.forEach((l) => (l.rotation.x = (-Math.PI / 2 + 0.08) * Math.max(0, 1 - k * 2)));
        this.h.knees.forEach((kn) => (kn.rotation.x = (Math.PI / 2 - 0.05) * Math.max(0, 1 - k * 2)));
        this.h.elbows.forEach((e) => (e.rotation.x = -1.0 * Math.max(0, 1 - k * 2)));
        this.bow = BOW * Math.max(0, k * 1.5 - 0.5);
        this.h.torso.rotation.x = this.bow;
        this.h.arms.forEach((a) => (a.rotation.x = -this.bow));
        if (k >= 1) {
          this.setState('wander');
          this.say('担当の者でございます。', true);
        }
        break;
      }
      case 'wander': {
        if (!this.target || this.stateT > 25) {
          this.target = this.pickWanderTarget();
          this.stateT = 0;
          this.path = null;
        }
        const done = this.followPath(this.target[0], this.target[1], 1.25 + this.game.alert / 200, dt, 3);
        if (done) this.target = null;
        this.lineT -= dt;
        if (this.lineT <= 0 && distP < 11) {
          this.lineT = 14 + Math.random() * 10;
          this.say(LINES_IDLE[Math.floor(Math.random() * LINES_IDLE.length)]);
        }
        this.checkSight(dt);
        break;
      }
      case 'investigate': {
        const done = this.followPath(this.lastSeen.x, this.lastSeen.z, 1.9, dt, 1.5);
        if (done || this.stateT > 20) this.setState('lost');
        this.checkSight(dt);
        break;
      }
      case 'chase': {
        const sees = this.canSee();
        if (p.seated && this.game.ticket) {
          // 順番待ちと見なす
          this.setState('inspect');
          break;
        }
        if (sees) {
          this.lastSeen.copy(p.pos);
          this.unseenT = 0;
          this.chaseSpeed = Math.min(3.75, this.chaseSpeed + dt * 0.11);
        } else {
          this.unseenT += dt;
          this.chaseSpeed = Math.max(2.4, this.chaseSpeed - dt * 0.4);
        }
        if (sees && this.nav.lineFree(this.pos.x, this.pos.z, p.pos.x, p.pos.z)) {
          this.path = null;
          this.moveTowards(p.pos.x, p.pos.z, this.chaseSpeed, dt);
        } else {
          this.followPath(this.lastSeen.x, this.lastSeen.z, this.chaseSpeed, dt, 0.4);
        }
        if (distP < CATCH_DIST && !(p.seated && this.game.ticket)) {
          this.startCatch();
          break;
        }
        if (this.unseenT > 1.2 && this.distanceTo(this.lastSeen.x, this.lastSeen.z) < 0.6) {
          this.setState('lost');
          this.say(LINES_LOST[Math.floor(Math.random() * LINES_LOST.length)]);
        } else if (this.unseenT > 6) {
          this.setState('lost');
        }
        break;
      }
      case 'lost': {
        // 見失い：その場で見回す
        this.yaw += Math.sin(this.stateT * 1.7) * dt * 1.6;
        if (this.stateT > 3.5) {
          this.target = null;
          this.setState('wander');
        }
        if (distP < CATCH_DIST + 0.2 && !(p.seated && this.game.ticket)) {
          this.startCatch();
          break;
        }
        this.checkSight(dt);
        break;
      }
      case 'inspect': {
        // 座っているプレイヤーのそばまで来て、覗き込む
        if (!p.seated) {
          if (distP < 6 && this.canSee()) this.startChase();
          else this.setState('wander');
          break;
        }
        if (distP > 1.4 && this.stateT < 8) this.followPath(p.pos.x, p.pos.z, 1.4, dt, 0.8);
        else if (!this.inspectSaid) {
          this.inspectSaid = true;
          this.inspectT = this.stateT;
          this.say('ご本人様は、ご本人様ですか。', true);
        }
        if (this.inspectSaid && this.stateT - this.inspectT > 4) {
          this.say('……順番を、お待ちくださいませ。', true);
          this.inspectSaid = false;
          this.ignoreT = 12;
          this.target = this.nav.randomPoint((x, z) => Math.hypot(x - p.pos.x, z - p.pos.z) > 10);
          this.setState('wander');
          this.stateT = 0;
        }
        break;
      }
      case 'catch':
        this.updateCatch(dt);
        break;
    }

    this.ignoreT = Math.max(0, this.ignoreT - dt);
    this.animate(dt);
    this.updateAudio(dt, distP);
  }

  checkSight() {
    const p = this.player;
    if (this.canSee()) {
      if (p.seated && this.game.ticket) {
        if (this.ignoreT <= 0 && this.distanceTo(p.pos.x, p.pos.z) < 9) {
          this.inspectSaid = false;
          this.setState('inspect');
        }
        return;
      }
      this.startChase();
    }
  }

  startChase() {
    const first = this.state !== 'chase';
    this.setState('chase');
    this.lastSeen.copy(this.player.pos);
    this.unseenT = 0;
    this.chaseSpeed = 2.5;
    if (first) {
      this.say(LINES_CHASE[Math.floor(Math.random() * LINES_CHASE.length)], true);
      this.audio.glitch(0, 0.6);
    }
  }

  // ルール違反などで呼び寄せられる
  notify(x, z) {
    if (this.state === 'wander' || this.state === 'lost') {
      this.lastSeen.set(x, 0, z);
      this.setState('investigate');
    }
  }

  isInView() {
    const hp = this.headPos;
    const cam = this.camera;
    const d = hp.distanceTo(cam.position);
    if (d > 14) return false;
    const fwd = cam.getWorldDirection(new THREE.Vector3());
    const to = hp.clone().sub(cam.position).normalize();
    if (to.dot(fwd) < Math.cos(0.6)) return false;
    return !segmentBlocked(cam.position, hp, this.world.colliders);
  }

  animate(dt) {
    const h = this.h;
    h.root.rotation.y = this.yaw;
    if (this.state === 'lurk' || this.state === 'rise') return;
    if (this.state === 'catch') return;
    const moving = this.speed > 0.05;
    this.walkPhase += dt * (moving ? this.speed * 3.6 : 0);
    walkPose(h, this.walkPhase, moving ? 1 : 0, BOW);
    // 首だけプレイヤーの方を向く
    h.root.updateMatrixWorld(true);
    const target = this.camera.position.clone();
    const d = this.distanceTo(this.player.pos.x, this.player.pos.z);
    if (d < 16) {
      h.head.lookAt(target);
    } else {
      h.head.rotation.set(-BOW + 0.2, 0, 0);
    }
    // IDカードは重力に従って垂れ下がる
    this.hangCard();
  }

  hangCard() {
    const card = this.h.card;
    const parentQ = new THREE.Quaternion();
    card.parent.getWorldQuaternion(parentQ);
    const want = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
    card.quaternion.copy(parentQ.invert().multiply(want));
  }

  updateAudio(dt, distP) {
    // 足音：見た目の接地から少しずれたタイミングで鳴る
    if (this.speed > 0.05) {
      const s = Math.sign(Math.sin(this.walkPhase + 0.55));
      if (s !== this.lastStepSign) {
        this.lastStepSign = s;
        const vol = Math.min(1, 2.2 / (1 + distP * 0.55));
        const occluded = segmentBlocked(this.camera.position, this.headPos.setY(1.2), this.world.colliders);
        this.audio.shoeStep(vol * (occluded ? 0.55 : 1), this.game.panOf(this.pos));
      }
    }
    // 追跡中の心音とドローン
    const chasing = this.state === 'chase';
    this.audio.setDrone(chasing ? 0.9 : this.state === 'investigate' || this.state === 'inspect' ? 0.35 : 0);
    if (chasing || distP < 5) {
      this.heartT -= dt;
      if (this.heartT <= 0) {
        this.heartT = chasing ? 0.62 : 0.95;
        this.audio.heartbeat(chasing ? 1 : 0.5);
      }
    }
    this.ui.setVignette(chasing);
  }

  // ---- 捕まえる ----
  startCatch() {
    this.setState('catch');
    this.game.caught();
    this.player.frozen = true;
    this.player.crouching = false;
    this.audio.sting();
    this.ui.clearSubs();
    this.ui.prompt('');
    // プレイヤーの正面に立つ
    const p = this.player.pos;
    const dir = new THREE.Vector3(this.pos.x - p.x, 0, this.pos.z - p.z).normalize();
    if (dir.lengthSq() < 0.01) dir.set(-Math.sin(this.player.yaw), 0, -Math.cos(this.player.yaw));
    this.pos.set(p.x + dir.x * 1.0, 0, p.z + dir.z * 1.0);
    collideCircle(this.pos, 0.2, this.world.colliders, false);
    this.yaw = Math.atan2(-dir.x, -dir.z);
    this.catchFrom = { yaw: this.player.yaw, pitch: this.player.pitch };
  }

  updateCatch(dt) {
    const t = this.stateT;
    const h = this.h;
    h.root.rotation.y = this.yaw;
    walkPose(h, 0, 0, BOW * Math.max(0, 1 - t / 0.5));
    h.arms.forEach((a) => (a.rotation.x = 0));
    h.root.updateMatrixWorld(true);
    h.head.lookAt(this.camera.position);
    this.hangCard();
    // 書類を下ろして顔を見せる
    if (h.board) {
      const k = Math.min(1, Math.max(0, (t - 0.9) / 0.4));
      h.board.position.y = -0.02 - k * 0.45;
      h.board.rotation.x = k * 0.9;
    }
    // カメラを顔へ
    const cam = this.camera;
    const head = this.headPos;
    this.catchLight.position.copy(head).lerp(cam.position, 0.55);
    this.catchLight.position.y += 0.25;
    this.catchLight.intensity = t > 0.9 ? (Math.random() < 0.06 ? 0.3 : 3.2) : 0;
    const look = new THREE.Matrix4().lookAt(cam.position, head, new THREE.Vector3(0, 1, 0));
    const q = new THREE.Quaternion().setFromRotationMatrix(look);
    cam.quaternion.slerp(q, Math.min(1, dt * 5));
    cam.fov += (40 - cam.fov) * Math.min(1, dt * 1.5);
    cam.updateProjectionMatrix();
    this.player.camera.position.y += (1.55 - this.player.camera.position.y) * Math.min(1, dt * 3);
    if (t > 1.7 && !this.caughtSaid) {
      this.caughtSaid = true;
    }
    if (t > 2.6 && !this.caughtText) {
      this.caughtText = true;
      this.showCaughtText();
    }
    if (t > 6.2 && !this.caughtEnd) {
      this.caughtEnd = true;
      if (this.game.onEnd) this.game.onEnd('caught');
    }
  }

  showCaughtText() {
    const el = document.createElement('div');
    el.id = 'caught-text';
    el.textContent = '受理いたしました';
    document.body.appendChild(el);
  }
}
