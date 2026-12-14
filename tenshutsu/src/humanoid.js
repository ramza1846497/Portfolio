// 人型（職員NPCと担当の者で共用）。カプセル・回転体・球で丸みのある体を組む。
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as T from './textures.js';

export const SKIN = 0xe3c2a4;

const shared = {};
function S() {
  if (shared.ready) return shared;
  const L = (o) => new THREE.MeshLambertMaterial(o);
  shared.vest = L({ color: 0x1b2541 });
  shared.shirt = L({ color: 0xecebe6 });
  shared.pants = L({ color: 0x2b2d33 });
  shared.cover = L({ color: 0x141518 });
  shared.skin = L({ color: SKIN });
  shared.hair = new THREE.MeshPhongMaterial({ color: 0x17120f, shininess: 40, specular: 0x2a2622 });
  shared.shoe = new THREE.MeshPhongMaterial({ color: 0x0b0b0c, shininess: 60, specular: 0x444444 });
  shared.strap = L({ color: 0x2c4f86 });
  shared.chair = L({ color: 0x2e3338 });
  shared.chairMetal = new THREE.MeshPhongMaterial({ color: 0x8a8e93, shininess: 50 });
  shared.paper = L({ map: T.paperTexture() });
  shared.paperBack = L({ color: 0xe8e5dc });
  shared.shadow = new THREE.MeshBasicMaterial({ map: T.blobShadowTexture(), transparent: true, depthWrite: false });

  // ---- ジオメトリ（共有） ----
  const lathe = (pts, seg = 16) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  // 胴体（腰〜肩）。断面は楕円にするため後でz方向に縮める
  shared.torsoGeo = lathe([[0.001, -0.02], [0.145, -0.01], [0.15, 0.08], [0.158, 0.22], [0.178, 0.38], [0.19, 0.47], [0.175, 0.55], [0.12, 0.61], [0.05, 0.635], [0.001, 0.64]]);
  shared.shirtFrontGeo = new THREE.CircleGeometry(0.06, 3);
  shared.pelvisGeo = lathe([[0.001, -0.1], [0.12, -0.09], [0.155, 0.0], [0.15, 0.06], [0.001, 0.07]]);
  shared.thighGeo = new THREE.CapsuleGeometry(0.066, 0.3, 4, 10);
  shared.shinGeo = new THREE.CapsuleGeometry(0.054, 0.3, 4, 10);
  shared.shoeGeo = new THREE.CapsuleGeometry(0.048, 0.14, 4, 10);
  shared.upperArmGeo = new THREE.CapsuleGeometry(0.039, 0.2, 4, 10);
  shared.foreArmGeo = new THREE.CapsuleGeometry(0.05, 0.18, 4, 10);
  shared.handGeo = new THREE.SphereGeometry(1, 10, 8);
  shared.shoulderGeo = new THREE.SphereGeometry(0.06, 10, 8);
  shared.neckGeo = new THREE.CylinderGeometry(0.043, 0.05, 0.12, 12);
  shared.headGeo = new THREE.SphereGeometry(0.1, 20, 16);
  // 顔：頭の球面の前側だけを切り出した面に顔テクスチャを貼る
  shared.faceGeo = new THREE.SphereGeometry(0.1015, 20, 14, Math.PI / 2 - 0.95, 1.9, 0.75, 1.65);
  shared.hairGeo = new THREE.SphereGeometry(0.108, 20, 12, 0, Math.PI * 2, 0, 1.28);
  shared.hairBackGeo = new THREE.SphereGeometry(0.106, 18, 10, Math.PI * 1.05, Math.PI * 0.9, 0.6, 1.35);
  shared.earGeo = new THREE.SphereGeometry(0.022, 8, 6);
  shared.boardGeo = new RoundedBoxGeometry(0.25, 0.34, 0.012, 1, 0.005);
  shared.paperGeo = new THREE.PlaneGeometry(0.23, 0.32);
  shared.cardGeo = new RoundedBoxGeometry(0.075, 0.098, 0.004, 1, 0.002);
  shared.cardFaceGeo = new THREE.PlaneGeometry(0.072, 0.094);
  shared.strapGeo = new THREE.CylinderGeometry(0.004, 0.004, 0.22, 4);
  // 椅子
  shared.seatGeo = new RoundedBoxGeometry(0.46, 0.08, 0.44, 2, 0.03);
  shared.backGeo = new RoundedBoxGeometry(0.42, 0.46, 0.06, 2, 0.03);
  shared.poleGeo = new THREE.CylinderGeometry(0.025, 0.03, 0.36, 8);
  shared.starGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.3, 6);
  shared.casterGeo = new THREE.SphereGeometry(0.025, 6, 4);
  shared.ready = true;
  return shared;
}

function mesh(geo, mat, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.scale.set(sx, sy, sz);
  return m;
}

// 椅子は部品を素材ごとに1つの形状へまとめ、描画回数を減らす（全員で共有）
function makeChair(s) {
  if (!s.chairGeos) {
    const fabric = [];
    const metal = [];
    const add = (arr, geo, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const g = geo.clone();
      g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1)));
      arr.push(g.index ? g.toNonIndexed() : g);
    };
    add(fabric, s.seatGeo, 0, 0.47, -0.02);
    add(fabric, s.backGeo, 0, 0.8, -0.25, -0.08);
    add(metal, s.poleGeo, 0, 0.27, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const leg = s.starGeo.clone().rotateZ(Math.PI / 2).translate(0.14, 0.07, 0).rotateY(a);
      metal.push(leg.toNonIndexed());
      const c = s.casterGeo.clone().translate(0.28, 0.025, 0).rotateY(a);
      metal.push(c.toNonIndexed());
    }
    const strip = (g) => {
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      return g;
    };
    s.chairGeos = [mergeGeometries(fabric.map(strip)), mergeGeometries(metal.map(strip))];
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(s.chairGeos[0], s.chair), new THREE.Mesh(s.chairGeos[1], s.chairMetal));
  return g;
}

/**
 * opts: { faceMode: 'normal'|'reading'|'board', armScale, nameTex, idTex, chair, faceTex, longHair }
 * 前方は +Z。
 */
export function createHumanoid(opts = {}) {
  const s = S();
  const armScale = opts.armScale || 1;
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.88;
  root.add(hips);
  const pelvis = mesh(s.pelvisGeo, s.pants, 0, 0, 0, 1, 1, 0.72);
  hips.add(pelvis);

  // 脚：股関節→膝→足
  const legs = [];
  const knees = [];
  [-0.085, 0.085].forEach((x) => {
    const g = new THREE.Group();
    g.position.set(x, -0.04, 0);
    g.add(mesh(s.thighGeo, s.pants, 0, -0.2, 0));
    const knee = new THREE.Group();
    knee.position.y = -0.41;
    knee.add(mesh(s.shinGeo, s.pants, 0, -0.2, 0));
    const shoe = mesh(s.shoeGeo, s.shoe, 0, -0.41, 0.05, 1.1, 1, 0.75);
    shoe.rotation.x = Math.PI / 2;
    knee.add(shoe);
    g.add(knee);
    hips.add(g);
    legs.push(g);
    knees.push(knee);
  });

  // 胴体
  const torso = new THREE.Group();
  hips.add(torso);
  torso.add(mesh(s.torsoGeo, s.vest, 0, 0, 0, 1, 1, 0.62));
  // 胸元のシャツ（V字）
  const v = mesh(s.shirtFrontGeo, s.shirt, 0, 0.57, 0.103, 0.75, 0.6, 1);
  v.rotation.z = -Math.PI / 2;
  v.rotation.x = -0.25;
  torso.add(v);

  // 腕：肩→肘→手。シャツの袖＋黒いアームカバー
  const arms = [];
  const elbows = [];
  const up = 0.27 * armScale;
  const lo = 0.25 * armScale;
  [-1, 1].forEach((sd) => {
    const g = new THREE.Group();
    g.position.set(sd * 0.205, 0.53, 0);
    g.add(mesh(s.shoulderGeo, s.shirt, 0, -0.015, 0, 0.72, 0.72, 0.72));
    g.add(mesh(s.upperArmGeo, s.shirt, 0, -up / 2, 0, 1, up / 0.29, 1));
    const el = new THREE.Group();
    el.position.y = -up;
    el.add(mesh(s.foreArmGeo, s.cover, 0, -lo / 2 + 0.01, 0, 1, lo / 0.28, 1));
    el.add(mesh(s.handGeo, s.skin, 0, -lo - 0.04, 0.005, 0.038, 0.062, 0.024));
    g.add(el);
    torso.add(g);
    arms.push(g);
    elbows.push(el);
  });

  // 首と頭
  const neck = new THREE.Group();
  neck.position.y = 0.6;
  torso.add(neck);
  neck.add(mesh(s.neckGeo, s.skin, 0, 0.05, 0));
  const head = new THREE.Group();
  head.position.y = 0.17;
  neck.add(head);
  const skull = mesh(s.headGeo, s.skin, 0, 0, 0, 0.95, 1.12, 1.0);
  head.add(skull);
  const faceMat = new THREE.MeshLambertMaterial({ map: opts.faceTex || T.faceTexture() });
  const face = mesh(s.faceGeo, faceMat, 0, 0, 0, 0.95, 1.12, 1.0);
  head.add(face);
  head.add(mesh(s.earGeo, s.skin, -0.095, -0.005, -0.005, 0.5, 1, 0.8));
  head.add(mesh(s.earGeo, s.skin, 0.095, -0.005, -0.005, 0.5, 1, 0.8));
  const hair = mesh(s.hairGeo, s.hair, 0, 0.008, -0.006, 0.97, 1.1, 1.03);
  hair.rotation.x = -0.27;
  head.add(hair);
  // 後頭部〜襟足（長髪は肩まで）
  head.add(mesh(s.hairBackGeo, s.hair, 0, opts.longHair ? -0.03 : 0.0, 0, 1.02, opts.longHair ? 1.55 : 1.12, 1.04));

  // 顔を隠す書類
  let board = null;
  if (opts.faceMode === 'board' || opts.faceMode === 'reading') {
    board = new THREE.Group();
    board.position.set(0, -0.02, 0.2);
    board.add(mesh(s.boardGeo, s.paperBack));
    board.add(mesh(s.paperGeo, s.paper, 0, 0, 0.0065));
    head.add(board);
  }

  // 名札（左胸）
  let nameTag = null;
  if (opts.nameTex) {
    nameTag = new THREE.Mesh(new THREE.PlaneGeometry(0.09, 0.045), new THREE.MeshLambertMaterial({ map: opts.nameTex }));
    nameTag.position.set(0.09, 0.45, 0.115);
    nameTag.rotation.y = 0.12;
    torso.add(nameTag);
  }

  // IDカード（首から下げる）。children[2] がカード本体
  let card = null;
  if (opts.idTex) {
    card = new THREE.Group();
    card.position.set(0, 0.6, 0.08);
    torso.add(card);
    const sl = mesh(s.strapGeo, s.strap, -0.035, -0.1, 0.02);
    sl.rotation.z = -0.25;
    const sr = mesh(s.strapGeo, s.strap, 0.035, -0.1, 0.02);
    sr.rotation.z = 0.25;
    card.add(sl, sr);
    const c = new THREE.Group();
    c.position.set(0, -0.25, 0.03);
    c.add(mesh(s.cardGeo, s.paperBack));
    c.add(mesh(s.cardFaceGeo, new THREE.MeshLambertMaterial({ map: opts.idTex }), 0, 0, 0.0025));
    card.add(c);
  }

  let chair = null;
  if (opts.chair) {
    chair = makeChair(s);
    root.add(chair);
  }

  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.9), s.shadow);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.012;
  root.add(shadow);

  const h = { root, hips, legs, knees, torso, arms, elbows, neck, head, face, faceMat, board, nameTag, card, chair, shadow };
  setStanding(h);
  return h;
}

export function setSeated(h) {
  h.hips.position.y = 0.55;
  h.legs.forEach((l) => (l.rotation.x = -Math.PI / 2 + 0.08));
  h.knees.forEach((k) => (k.rotation.x = Math.PI / 2 - 0.05));
  h.torso.rotation.x = 0.06;
  h.arms.forEach((a, i) => {
    a.rotation.x = -0.35;
    a.rotation.z = (i ? -1 : 1) * 0.12;
  });
  h.elbows.forEach((e) => (e.rotation.x = -1.0));
  h.neck.rotation.set(0, 0, 0);
  h.head.rotation.set(0.25, 0, 0);
}

export function setStanding(h) {
  h.hips.position.y = 0.88;
  h.legs.forEach((l) => (l.rotation.x = 0));
  h.knees.forEach((k) => (k.rotation.x = 0));
  h.torso.rotation.x = 0;
  h.arms.forEach((a) => {
    a.rotation.x = 0;
    a.rotation.z = 0;
  });
  h.elbows.forEach((e) => (e.rotation.x = 0));
  h.head.rotation.set(0, 0, 0);
}

// 歩行ポーズ（phaseは0..2π）。bowはお辞儀の角度（ラジアン）
export function walkPose(h, phase, amount, bow = 0) {
  const s = Math.sin(phase) * 0.42 * amount;
  h.hips.position.y = 0.88 - Math.abs(Math.cos(phase)) * 0.025 * amount;
  h.legs[0].rotation.x = s;
  h.legs[1].rotation.x = -s;
  // 脚を後ろに振ったときに膝を曲げる
  h.knees[0].rotation.x = Math.max(0, -Math.sin(phase + 0.6)) * 0.7 * amount;
  h.knees[1].rotation.x = Math.max(0, Math.sin(phase + 0.6)) * 0.7 * amount;
  h.torso.rotation.x = bow;
  // 腕は世界に対して垂直に垂れ下がる（お辞儀でも床に向かう）
  h.arms[0].rotation.x = -bow - s * 0.4;
  h.arms[1].rotation.x = -bow + s * 0.4;
  h.arms[0].rotation.z = 0.04;
  h.arms[1].rotation.z = -0.04;
  h.elbows.forEach((e) => (e.rotation.x = -0.08));
}
