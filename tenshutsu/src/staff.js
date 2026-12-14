// 普通の職員NPC
import * as THREE from 'three';
import { createHumanoid, setSeated } from './humanoid.js';
import { nameTagTexture, faceTexture } from './textures.js';
import { WINDOWS, BACK_SEATS } from './floor.js';

export const SURNAMES = ['佐藤', '鈴木', '高橋', '田中', '伊藤', '渡辺', '山本', '中村', '小林', '加藤', '吉田', '山田', '松本', '井上', '木村', '斎藤', '清水', '森'];

export class StaffManager {
  constructor(scene, reservedBackSeat) {
    this.scene = scene;
    this.list = [];
    // 普通の職員はまばたきする（担当の者はしない）
    this.faceOpen = faceTexture({ eyesOpen: true });
    this.faceClosed = faceTexture({ eyesOpen: false });
    const names = [...SURNAMES].sort(() => Math.random() - 0.5);
    let ni = 0;
    Object.values(WINDOWS).forEach((w) => {
      this.add({ pos: w.seat, yaw: w.seatYaw, dept: w.name, name: names[ni++], windowNo: w.no, reading: false });
    });
    BACK_SEATS.forEach((s, i) => {
      if (i === reservedBackSeat) return;
      // 一人だけ、普通の職員も書類で顔を隠して読んでいる（見分けにくくするため）
      this.add({ pos: s.pos, yaw: s.yaw, dept: s.dept, name: names[ni++], reading: this.list.filter((n) => n.reading).length === 0 && Math.random() < 0.7 });
    });
  }

  add({ pos, yaw, dept, name, windowNo = null, reading = false }) {
    const tex = nameTagTexture(dept, name);
    const h = createHumanoid({ nameTex: tex, chair: true, faceMode: reading ? 'reading' : 'normal', faceTex: this.faceOpen });
    h.faceMat = h.face.material = new THREE.MeshBasicMaterial({ map: this.faceOpen, alphaTest: 0.5 });
    setSeated(h);
    h.root.position.set(pos[0], 0, pos[1]);
    h.root.rotation.y = yaw;
    if (reading) h.head.rotation.x = -0.05;
    this.scene.add(h.root);
    const npc = { h, dept, name, windowNo, reading, phase: Math.random() * 10, yaw, blinkT: Math.random() * 4 };
    this.list.push(npc);
    return npc;
  }

  byWindow(no) {
    return this.list.find((n) => n.windowNo === no);
  }

  update(dt, t, playerPos) {
    for (const n of this.list) {
      const p = n.h.root.position;
      const dx = playerPos.x - p.x;
      const dz = playerPos.z - p.z;
      const d = Math.hypot(dx, dz);
      // 窓口の職員は近づくとこちらを見る
      if (n.windowNo && d < 4.5 && !n.reading) {
        let a = Math.atan2(dx, dz) - n.yaw;
        a = Math.atan2(Math.sin(a), Math.cos(a));
        a = Math.max(-0.9, Math.min(0.9, a));
        n.h.head.rotation.y += (a - n.h.head.rotation.y) * Math.min(1, dt * 3);
        n.h.head.rotation.x += (0.0 - n.h.head.rotation.x) * Math.min(1, dt * 3);
      } else {
        n.h.head.rotation.y += (Math.sin(t * 0.3 + n.phase) * 0.15 - n.h.head.rotation.y) * Math.min(1, dt * 2);
        if (!n.reading) n.h.head.rotation.x += (0.3 - n.h.head.rotation.x) * Math.min(1, dt * 2);
      }
      n.blinkT -= dt;
      if (n.blinkT <= 0) {
        n.h.faceMat.map = this.faceClosed;
        if (n.blinkT < -0.12) {
          n.h.faceMat.map = this.faceOpen;
          n.blinkT = 2 + Math.random() * 4;
        }
      }
      // 事務作業の小さな動き
      n.h.arms[0].rotation.x = -0.75 + Math.sin(t * 7 + n.phase) * 0.03;
      n.h.arms[1].rotation.x = -0.75 + Math.cos(t * 6 + n.phase) * 0.03;
      n.h.torso.rotation.x = 0.05 + Math.sin(t * 0.8 + n.phase) * 0.01;
    }
  }

  // 名札を読む対象（胸の位置）
  lookables() {
    return this.list.map((n) => ({
      pos: () => n.h.nameTag.getWorldPosition(new THREE.Vector3()),
      text: () => `名札：${n.dept}　${n.name}`,
      range: 3.2,
    }));
  }
}
