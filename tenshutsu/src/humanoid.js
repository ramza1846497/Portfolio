// プリミティブで組む人型（職員NPCと担当の者で共用）
import * as THREE from 'three';
import * as T from './textures.js';

const shared = {};
function sharedMats() {
  if (shared.ready) return shared;
  shared.navy = new THREE.MeshLambertMaterial({ color: 0x1c2640 });
  shared.shirt = new THREE.MeshLambertMaterial({ color: 0xe8e8e4 });
  shared.pants = new THREE.MeshLambertMaterial({ color: 0x2a2c31 });
  shared.cover = new THREE.MeshLambertMaterial({ color: 0x18191b });
  shared.skin = new THREE.MeshLambertMaterial({ color: 0xe0bfa0 });
  shared.hair = new THREE.MeshLambertMaterial({ color: 0x1b1714 });
  shared.shoe = new THREE.MeshLambertMaterial({ color: 0x0c0c0c });
  shared.strap = new THREE.MeshLambertMaterial({ color: 0x2c4f86 });
  shared.chair = new THREE.MeshLambertMaterial({ color: 0x33383d });
  shared.paper = new THREE.MeshLambertMaterial({ map: T.paperTexture(), side: THREE.DoubleSide });
  shared.shadow = new THREE.MeshBasicMaterial({ map: T.blobShadowTexture(), transparent: true, depthWrite: false });
  shared.box = new THREE.BoxGeometry(1, 1, 1);
  shared.cyl = new THREE.CylinderGeometry(0.5, 0.5, 1, 8);
  shared.head = new THREE.SphereGeometry(1, 12, 10);
  shared.hairGeo = new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  shared.ready = true;
  return shared;
}

function part(geo, mat, sx, sy, sz, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

/**
 * opts: { faceMode: 'normal'|'reading'|'board', armScale, nameTex, idTex, chair }
 * 前方は +Z。
 */
export function createHumanoid(opts = {}) {
  const S = sharedMats();
  const armScale = opts.armScale || 1;
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.88;
  root.add(hips);

  // 脚（股関節が原点、下へ伸びる）
  const legs = [-0.1, 0.1].map((x) => {
    const g = new THREE.Group();
    g.position.set(x, 0, 0);
    g.add(part(S.box, S.pants, 0.13, 0.84, 0.15, 0, -0.42, 0));
    g.add(part(S.box, S.shoe, 0.12, 0.07, 0.26, 0, -0.85, 0.05));
    hips.add(g);
    return g;
  });

  // 胴体（腰が原点、上へ伸びる）
  const torso = new THREE.Group();
  hips.add(torso);
  torso.add(part(S.box, S.navy, 0.4, 0.62, 0.22, 0, 0.31, 0));
  torso.add(part(S.box, S.shirt, 0.12, 0.2, 0.01, 0, 0.52, 0.112)); // 襟元
  torso.add(part(S.box, S.pants, 0.4, 0.12, 0.23, 0, 0.0, 0)); // ベルト付近

  // 腕（肩が原点、下へ伸びる）。アームカバー付き
  const arms = [-1, 1].map((s) => {
    const g = new THREE.Group();
    g.position.set(s * 0.25, 0.58, 0);
    const up = 0.3 * armScale;
    const lo = 0.3 * armScale;
    g.add(part(S.box, S.navy, 0.1, up, 0.11, 0, -up / 2, 0));
    g.add(part(S.box, S.cover, 0.11, lo, 0.12, 0, -up - lo / 2, 0));
    g.add(part(S.box, S.skin, 0.08, 0.1, 0.09, 0, -up - lo - 0.05, 0));
    torso.add(g);
    return g;
  });

  // 首と頭
  const neck = new THREE.Group();
  neck.position.y = 0.64;
  torso.add(neck);
  neck.add(part(S.cyl, S.skin, 0.09, 0.1, 0.09, 0, 0.03, 0));
  const head = new THREE.Group();
  head.position.y = 0.17;
  neck.add(head);
  head.add(part(S.head, S.skin, 0.11, 0.13, 0.115));
  const hair = part(S.hairGeo, S.hair, 0.118, 0.14, 0.125, 0, 0.01, -0.012);
  hair.rotation.x = -0.25;
  head.add(hair);
  // 顔
  const faceMat = new THREE.MeshBasicMaterial({ map: opts.faceTex || T.faceTexture({ eyesOpen: Math.random() > 0.3 }), transparent: false });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.2), faceMat);
  face.position.set(0, -0.01, 0.107);
  head.add(face);

  // 顔を隠す書類（白い板）
  let board = null;
  if (opts.faceMode === 'board' || opts.faceMode === 'reading') {
    board = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.36), S.paper);
    board.position.set(0, -0.02, 0.2);
    head.add(board);
  }

  // 名札（左胸）
  let nameTag = null;
  if (opts.nameTex) {
    nameTag = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.05), new THREE.MeshBasicMaterial({ map: opts.nameTex }));
    nameTag.position.set(0.1, 0.48, 0.113);
    torso.add(nameTag);
  }

  // IDカード（首から下げる）
  let card = null;
  if (opts.idTex) {
    card = new THREE.Group();
    card.position.set(0, 0.62, 0.11);
    torso.add(card);
    const strapL = part(S.box, S.strap, 0.012, 0.2, 0.005, -0.04, -0.09, 0.005);
    strapL.rotation.z = -0.2;
    const strapR = part(S.box, S.strap, 0.012, 0.2, 0.005, 0.04, -0.09, 0.005);
    strapR.rotation.z = 0.2;
    card.add(strapL, strapR);
    const c = new THREE.Mesh(new THREE.PlaneGeometry(0.075, 0.095), new THREE.MeshBasicMaterial({ map: opts.idTex, side: THREE.DoubleSide }));
    c.position.set(0, -0.23, 0.008);
    card.add(c);
  }

  // 椅子
  let chair = null;
  if (opts.chair) {
    chair = new THREE.Group();
    chair.add(part(S.box, S.chair, 0.46, 0.06, 0.44, 0, 0.45, -0.02));
    chair.add(part(S.box, S.chair, 0.44, 0.5, 0.05, 0, 0.75, -0.24));
    chair.add(part(S.cyl, S.chair, 0.05, 0.42, 0.05, 0, 0.21, 0));
    root.add(chair);
  }

  // ブロブ影
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), S.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.01;
  root.add(shadow);

  const h = { root, hips, legs, torso, arms, neck, head, face, faceMat, board, nameTag, card, chair, shadow };
  setStanding(h);
  return h;
}

export function setSeated(h) {
  h.hips.position.y = 0.5;
  h.hips.position.z = 0;
  h.legs.forEach((l) => (l.rotation.x = -Math.PI / 2 + 0.05));
  h.torso.rotation.x = 0.05;
  h.arms.forEach((a, i) => {
    a.rotation.x = -0.7;
    a.rotation.z = (i ? -1 : 1) * 0.08;
  });
  h.neck.rotation.set(0, 0, 0);
  h.head.rotation.set(0.25, 0, 0);
}

export function setStanding(h) {
  h.hips.position.y = 0.88;
  h.legs.forEach((l) => (l.rotation.x = 0));
  h.torso.rotation.x = 0;
  h.arms.forEach((a) => {
    a.rotation.x = 0;
    a.rotation.z = 0;
  });
  h.head.rotation.set(0, 0, 0);
}

// 歩行ポーズ（phaseは0..2π）。bowはお辞儀の角度（ラジアン）
export function walkPose(h, phase, amount, bow = 0) {
  const s = Math.sin(phase) * 0.45 * amount;
  h.hips.position.y = 0.88 - Math.abs(Math.cos(phase)) * 0.025 * amount;
  h.legs[0].rotation.x = s;
  h.legs[1].rotation.x = -s;
  h.torso.rotation.x = bow;
  // 腕は世界に対して垂直に垂れ下がる（お辞儀でも床に向かう）
  h.arms[0].rotation.x = -bow - s * 0.5;
  h.arms[1].rotation.x = -bow + s * 0.5;
  h.arms[0].rotation.z = 0;
  h.arms[1].rotation.z = 0;
}
