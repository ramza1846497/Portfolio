// 市役所1階フロアの生成。見た目と同時に当たり判定・遮蔽物・ナビグリッド用の箱を登録する。
import * as THREE from 'three';
import * as T from './textures.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const BOUNDS = { minX: -20, maxX: 20, minZ: -12, maxZ: 12 };
export const CEIL = 3.2;

// 窓口の定義（番号・課名・プレイヤーが立つ位置・職員の席）
export const WINDOWS = {
  1: { no: 1, name: '総合案内', stand: [6.5, 5.9], face: [6.5, 7], seat: [6.5, 8.0], seatYaw: Math.PI, sign: [6.5, 2.55, 6.45], signYaw: Math.PI },
  2: { no: 2, name: '市民課', stand: [-13, -7.3], face: [-13, -8.5], seat: [-13, -9.7], seatYaw: 0, sign: [-13, 2.55, -8.05], signYaw: 0 },
  3: { no: 3, name: '税務課', stand: [4, -7.3], face: [4, -8.5], seat: [4, -9.7], seatYaw: 0, sign: [4, 2.55, -8.05], signYaw: 0 },
  4: { no: 4, name: '福祉課', stand: [14.8, -2], face: [16, -2], seat: [17.2, -2], seatYaw: -Math.PI / 2, sign: [15.55, 2.55, -2], signYaw: Math.PI / 2 },
};

// 職員の奥の席（担当の者が紛れる候補を含む）
export const BACK_SEATS = [
  { pos: [-16.5, -11.0], yaw: 0, dept: '市民課' },
  { pos: [-9.5, -11.0], yaw: 0, dept: '市民課' },
  { pos: [9.0, -11.0], yaw: 0, dept: '税務課' },
  { pos: [18.9, 1.5], yaw: -Math.PI / 2, dept: '福祉課' },
];

// たらい回しのワープ先候補
export const WARP_POINTS = [
  [-18.4, 10.6], [-18.4, -6.8], [13.5, 10.6], [-1.5, -6.6], [-13.5, 3.6], [11.5, 4.2], [-9, 10.6],
];

export const PLAYER_SPAWN = { x: 0, z: 10.2, yaw: 0 };

export function buildFloor(scene) {
  const colliders = []; // {minX,maxX,minZ,maxZ,minY,maxY, solid, occlude, hide, playerOnly}
  const hideSpots = []; // しゃがみで隠れられる箱
  const benches = [];
  const flickers = [];
  const signs = {};
  const interactPoints = {};

  const mats = {
    wall: new THREE.MeshLambertMaterial({ map: T.wallTexture(8, 1) }),
    wallShort: new THREE.MeshLambertMaterial({ map: T.wallTexture(2, 1) }),
    counterTop: new THREE.MeshPhongMaterial({ map: T.woodTexture(1, 1), shininess: 30, specular: 0x222222 }),
    counterBody: new THREE.MeshLambertMaterial({ map: T.panelTexture(1, 1) }),
    pillar: new THREE.MeshLambertMaterial({ map: T.panelTexture(1, 1, '#d8d5cc') }),
    partition: new THREE.MeshLambertMaterial({ map: T.panelTexture(1, 1, '#8e9aa2') }),
    partitionFrame: new THREE.MeshPhongMaterial({ color: 0x8d9296, shininess: 50 }),
    benchSeat: new THREE.MeshPhongMaterial({ color: 0x35607e, shininess: 25, specular: 0x333333 }),
    benchLeg: new THREE.MeshPhongMaterial({ color: 0xa0a4a8, shininess: 60 }),
    desk: new THREE.MeshLambertMaterial({ map: T.woodTexture(1, 1, [210, 196, 170]) }),
    deskBody: new THREE.MeshLambertMaterial({ color: 0x8a8e91 }),
    metal: new THREE.MeshPhongMaterial({ color: 0xa3a6aa, shininess: 50 }),
    dark: new THREE.MeshLambertMaterial({ color: 0x2a2c2e }),
    monitor: new THREE.MeshLambertMaterial({ color: 0x1a1c1e, emissive: 0x0a1418 }),
    cabinet: new THREE.MeshLambertMaterial({ map: T.panelTexture(1, 1, '#b9bcb7') }),
    pot: new THREE.MeshLambertMaterial({ color: 0xd9d4c8 }),
    leaf: new THREE.MeshLambertMaterial({ color: 0x46683c, side: THREE.DoubleSide }),
    chair: new THREE.MeshLambertMaterial({ color: 0x33383d }),
    acrylic: new THREE.MeshLambertMaterial({ color: 0xcfe6ee, transparent: true, opacity: 0.25, depthWrite: false }),
    lightPanel: new THREE.MeshBasicMaterial({ color: 0xf4f8ff }),
    window: new THREE.MeshBasicMaterial({ map: T.windowTexture() }),
  };

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  // 角を丸める素材と、テクスチャを何mごとに繰り返すか
  const ROUND = new Map([
    [mats.counterTop, [0.02, 1.6]], [mats.counterBody, [0.02, 1.2]], [mats.pillar, [0.06, 0]], [mats.partition, [0.035, 1.2]],
    [mats.partitionFrame, [0.012, 0]], [mats.desk, [0.015, 1.4]], [mats.deskBody, [0.015, 0]], [mats.cabinet, [0.02, 0.9]],
    [mats.metal, [0.01, 0]], [mats.dark, [0.004, 0]], [mats.monitor, [0.012, 0]], [mats.benchSeat, [0.025, 0]], [mats.benchLeg, [0.01, 0]],
  ]);
  const geoCache = new Map();
  function rgeo(w, h, d, r, tile) {
    const key = [w, h, d, r, tile].map((v) => v.toFixed(3)).join(',');
    if (geoCache.has(key)) return geoCache.get(key);
    const rr = Math.min(r, Math.min(w, h, d) * 0.45);
    const geo = new RoundedBoxGeometry(w, h, d, 2, rr);
    if (tile) {
      // 長いカウンターなどでテクスチャが伸びないよう、UVを実寸に合わせる
      const uv = geo.attributes.uv;
      const n = geo.attributes.normal;
      for (let i = 0; i < uv.count; i++) {
        const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i));
        const uLen = ax > 0.5 ? d : w;
        const vLen = ay > 0.5 ? d : h;
        uv.setXY(i, (uv.getX(i) * uLen) / tile, ay > 0.5 ? uv.getY(i) : uv.getY(i) * Math.max(1, vLen / 1.2));
      }
    }
    geoCache.set(key, geo);
    return geo;
  }

  // 接地の陰（あとで1枚にまとめる）
  const aoRects = [];
  function ao(minX, maxX, minZ, maxZ, pad = 0.25, strength = 1) {
    aoRects.push([minX - pad, maxX + pad, minZ - pad, maxZ + pad, strength]);
  }

  function mesh(geo, mat, x, y, z, sx = 1, sy = 1, sz = 1) {
    const rd = geo === boxGeo && ROUND.get(mat);
    const m = new THREE.Mesh(rd ? rgeo(sx, sy, sz, rd[0], rd[1]) : geo, mat);
    m.position.set(x, y, z);
    if (!rd) m.scale.set(sx, sy, sz);
    m.matrixAutoUpdate = false;
    m.updateMatrix();
    scene.add(m);
    return m;
  }

  // 箱を置いて当たり判定も登録
  function box(minX, maxX, minZ, maxZ, y0, y1, mat, opt = {}) {
    const m = mesh(boxGeo, mat, (minX + maxX) / 2, (y0 + y1) / 2, (minZ + maxZ) / 2, maxX - minX, y1 - y0, maxZ - minZ);
    if (y0 < 0.06 && opt.ao !== false) ao(minX, maxX, minZ, maxZ, opt.aoPad ?? 0.22);
    if (opt.collide !== false) {
      const c = { minX, maxX, minZ, maxZ, minY: y0, maxY: y1, occlude: opt.occlude !== false, playerOnly: !!opt.playerOnly };
      colliders.push(c);
      if (opt.hide) hideSpots.push(c);
    }
    return m;
  }

  // ---- 床・天井 ----
  const W = BOUNDS.maxX - BOUNDS.minX;
  const D = BOUNDS.maxZ - BOUNDS.minZ;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D + 4), new THREE.MeshLambertMaterial({ map: T.floorTexture(W / 2, (D + 4) / 2) }));
  floor.rotation.x = -Math.PI / 2;
  floor.position.z = 2;
  scene.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D + 4), new THREE.MeshLambertMaterial({ map: T.ceilingTexture(W / 0.6, (D + 4) / 0.6), emissive: 0x000000 }));
  ceil.rotation.x = Math.PI / 2;
  const ceilMat = ceil.material;
  ceil.position.set(0, CEIL, 2);
  scene.add(ceil);

  // ---- 外壁 ----
  const t = 0.3;
  const noAo = { ao: false };
  box(BOUNDS.minX - t, BOUNDS.maxX + t, BOUNDS.minZ - t, BOUNDS.minZ, 0, CEIL, mats.wall, noAo); // 北
  box(BOUNDS.minX - t, BOUNDS.minX, BOUNDS.minZ, BOUNDS.maxZ, 0, CEIL, mats.wall, noAo); // 西
  box(BOUNDS.maxX, BOUNDS.maxX + t, BOUNDS.minZ, BOUNDS.maxZ, 0, CEIL, mats.wall, noAo); // 東
  box(BOUNDS.minX - t, -3, BOUNDS.maxZ, BOUNDS.maxZ + t, 0, CEIL, mats.wall, noAo); // 南（西側）
  box(3, BOUNDS.maxX + t, BOUNDS.maxZ, BOUNDS.maxZ + t, 0, CEIL, mats.wall, noAo); // 南（東側）
  // 壁際の陰
  ao(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minZ - 0.1, BOUNDS.minZ, 0.35, 0.7);
  ao(BOUNDS.minX - 0.1, BOUNDS.minX, BOUNDS.minZ, BOUNDS.maxZ, 0.35, 0.7);
  ao(BOUNDS.maxX, BOUNDS.maxX + 0.1, BOUNDS.minZ, BOUNDS.maxZ, 0.35, 0.7);
  ao(BOUNDS.minX, -3, BOUNDS.maxZ, BOUNDS.maxZ + 0.1, 0.35, 0.7);
  ao(3, BOUNDS.maxX, BOUNDS.maxZ, BOUNDS.maxZ + 0.1, 0.35, 0.7);
  box(-3, 3, BOUNDS.maxZ, BOUNDS.maxZ + t, 2.85, CEIL, mats.wallShort, { collide: false }); // シャッター上部

  // 風除室（シャッターの外）
  box(-3.3, -3, 12, 16, 0, CEIL, mats.wallShort);
  box(3, 3.3, 12, 16, 0, CEIL, mats.wallShort);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(6, CEIL), new THREE.MeshBasicMaterial({ color: 0x000000 }));
  outside.position.set(0, CEIL / 2, 15.9);
  outside.rotation.y = Math.PI;
  scene.add(outside);
  const glassDoor = mesh(boxGeo, mats.window, 0, 1.3, 15.6, 5.8, 2.6, 0.05);
  glassDoor.material = new THREE.MeshBasicMaterial({ color: 0x07090c });

  // 窓（真っ暗）
  const winGeo = new THREE.PlaneGeometry(2.2, 1.5);
  [-6, -1.5, 3, 7.5].forEach((z) => {
    const w = new THREE.Mesh(winGeo, mats.window);
    w.position.set(BOUNDS.minX + 0.01, 1.75, z);
    w.rotation.y = Math.PI / 2;
    scene.add(w);
  });
  [-15, -9.5, 7, 11.5].forEach((x) => {
    const w = new THREE.Mesh(winGeo, mats.window);
    w.position.set(x, 1.75, BOUNDS.maxZ - 0.01);
    w.rotation.y = Math.PI;
    scene.add(w);
  });

  // ---- シャッター ----
  const shutter = new THREE.Mesh(new THREE.BoxGeometry(6, 2.85, 0.12), new THREE.MeshLambertMaterial({ map: T.shutterTexture() }));
  shutter.position.set(0, 2.85 / 2, 12.0);
  scene.add(shutter);
  const shutterCollider = { minX: -3, maxX: 3, minZ: 11.9, maxZ: 12.15, minY: 0, maxY: 2.85, occlude: true };
  colliders.push(shutterCollider);
  interactPoints.shutter = new THREE.Vector3(0, 1.2, 11.9);
  const shutterSign = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicMaterial({ map: T.textTexture(['本日の業務は終了しました'], { w: 512, h: 128, bg: '#fafafa', fg: '#222', size: 40 }) }));
  shutterSign.position.set(0, 1.6 - 2.85 / 2, -0.08);
  shutterSign.rotation.y = Math.PI;
  shutter.add(shutterSign);

  // ---- カウンター ----
  function counterX(minX, maxX, zc) {
    box(minX, maxX, zc - 0.4, zc + 0.4, 0, 1.0, mats.counterBody, { hide: true });
    mesh(boxGeo, mats.counterTop, (minX + maxX) / 2, 1.03, zc, maxX - minX + 0.04, 0.06, 0.9);
  }
  function counterZ(minZ, maxZ, xc) {
    box(xc - 0.4, xc + 0.4, minZ, maxZ, 0, 1.0, mats.counterBody, { hide: true });
    mesh(boxGeo, mats.counterTop, xc, 1.03, (minZ + maxZ) / 2, 0.9, 0.06, maxZ - minZ + 0.04);
  }
  counterX(-19.6, -7, -8.5);
  counterX(-5.8, 16.4, -8.5);
  counterZ(-8.1, 4, 16);
  // 職員通用口の扉（低いスイングドア）
  mesh(boxGeo, mats.metal, -6.4, 0.5, -8.5, 1.1, 0.04, 0.05);
  mesh(boxGeo, mats.metal, 16, 0.5, 4.6, 0.05, 0.04, 1.1);
  // 収納庫ブロック
  box(15.6, 20, 5.2, 12, 0, CEIL, mats.wallShort);
  const staffOnly = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 0.35), new THREE.MeshBasicMaterial({ map: T.textTexture('関係者以外立入禁止', { w: 512, h: 128, bg: '#f2f2f2', fg: '#a11', size: 52 }) }));
  staffOnly.position.set(15.58, 1.7, 8.5);
  staffOnly.rotation.y = -Math.PI / 2;
  scene.add(staffOnly);
  const door = mesh(boxGeo, mats.cabinet, 15.58, 1.05, 8.5, 0.04, 2.1, 1.0);
  door.material = new THREE.MeshLambertMaterial({ color: 0x8f9696 });

  // 窓口の仕切り（アクリル板）とカウンター上の小物
  Object.values(WINDOWS).forEach((w) => {
    const [fx, fz] = w.face;
    if (w.no === 4) {
      mesh(boxGeo, mats.acrylic, fx, 1.35, fz - 0.8, 0.7, 0.6, 0.02);
      mesh(boxGeo, mats.acrylic, fx, 1.35, fz + 0.8, 0.7, 0.6, 0.02);
    } else if (w.no !== 1) {
      mesh(boxGeo, mats.acrylic, fx - 0.8, 1.35, fz, 0.02, 0.6, 0.7);
      mesh(boxGeo, mats.acrylic, fx + 0.8, 1.35, fz, 0.02, 0.6, 0.7);
    }
    interactPoints['window' + w.no] = new THREE.Vector3(fx, 1.1, fz);
  });

  // ---- 総合案内（島型） ----
  box(4.4, 8.6, 6.6, 8.8, 0, 1.0, mats.counterBody, { hide: true });
  mesh(boxGeo, mats.counterTop, 6.5, 1.03, 7.0, 4.3, 0.06, 0.9);
  box(4.4, 8.6, 8.6, 8.85, 1.0, 2.0, mats.partition, { collide: false });
  // 内側は見通し用に低く、背面パネルだけ高い
  const infoPanel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.5), new THREE.MeshBasicMaterial({ map: T.textTexture(['INFORMATION  総合案内'], { w: 512, h: 96, bg: '#1f4f8a', fg: '#fff', size: 40 }) }));
  infoPanel.position.set(6.5, 1.65, 8.58);
  infoPanel.rotation.y = Math.PI;
  scene.add(infoPanel);

  // ---- 職員エリアの机・キャビネット ----
  function staffDesk(x, z, yaw) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    const part = (mat, w, h, d, x, y, zz) => {
      const rd = ROUND.get(mat) || [0.01, 0];
      const m = new THREE.Mesh(rgeo(w, h, d, rd[0], rd[1]), mat);
      m.position.set(x, y, zz);
      g.add(m);
      return m;
    };
    part(mats.desk, 1.4, 0.04, 0.7, 0, 0.72, 0.55);
    part(mats.deskBody, 1.38, 0.68, 0.04, 0, 0.36, 0.88);
    part(mats.deskBody, 0.4, 0.66, 0.66, -0.48, 0.35, 0.55);
    part(mats.monitor, 0.52, 0.32, 0.035, 0.28, 0.98, 0.76);
    part(mats.metal, 0.05, 0.16, 0.05, 0.28, 0.8, 0.79);
    part(mats.dark, 0.42, 0.015, 0.14, 0.2, 0.75, 0.42);
    part(new THREE.MeshLambertMaterial({ color: 0xeeeee8 }), 0.3, 0.08, 0.22, -0.4, 0.78, 0.5);
    part(new THREE.MeshLambertMaterial({ color: 0x3b5d8a }), 0.06, 0.24, 0.2, -0.62, 0.86, 0.78);
    part(new THREE.MeshLambertMaterial({ color: 0x8b2f2f }), 0.05, 0.24, 0.2, -0.56, 0.86, 0.78);
    scene.add(g);
    // 当たり判定は机の範囲（回転を考慮した軸平行箱）
    const v = new THREE.Vector3(0, 0, 0.55).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const hw = Math.abs(Math.cos(yaw)) * 0.7 + Math.abs(Math.sin(yaw)) * 0.35;
    const hd = Math.abs(Math.sin(yaw)) * 0.7 + Math.abs(Math.cos(yaw)) * 0.35;
    colliders.push({ minX: x + v.x - hw, maxX: x + v.x + hw, minZ: z + v.z - hd, maxZ: z + v.z + hd, minY: 0, maxY: 0.75, occlude: false });
    ao(x + v.x - hw, x + v.x + hw, z + v.z - hd, z + v.z + hd, 0.15, 0.8);
  }
  BACK_SEATS.forEach((s) => staffDesk(s.pos[0], s.pos[1], s.yaw));
  [[-18.5, -11.6], [-17.6, -11.6], [-4, -11.6], [-3.1, -11.6], [12, -11.6], [12.9, -11.6], [13.8, -11.6]].forEach(([x, z]) => {
    box(x - 0.44, x + 0.44, z - 0.38, z + 0.38, 0, 1.8, mats.cabinet, { occlude: true });
  });

  // ---- 柱 ----
  [[-7.5, -3.8], [0, -3.8], [7.5, -3.8], [-7.5, 3.6], [0, 3.6], [7.5, 3.6]].forEach(([x, z]) => {
    box(x - 0.4, x + 0.4, z - 0.4, z + 0.4, 0, CEIL, mats.pillar);
  });

  // ---- 間仕切り ----
  function partition(minX, maxX, minZ, maxZ) {
    box(minX, maxX, minZ, maxZ, 0.05, 2.05, mats.partition);
    // 脚とフレーム（見た目のみ）
    mesh(boxGeo, mats.partitionFrame, (minX + maxX) / 2, 2.07, (minZ + maxZ) / 2, maxX - minX + 0.02, 0.04, maxZ - minZ + 0.02);
  }
  partition(-6.5, -2.2, 4.95, 5.07);
  partition(8.9, 9.02, -2.4, 2.2);
  partition(-19.7, -16.3, 1.95, 2.07);
  partition(-7.56, -7.44, -0.1, 2.6);
  partition(-1.2, 1.6, -6.45, -6.33);

  // ---- 待合ベンチ ----
  // 待合ベンチ：金属の梁に成形樹脂の座面が4つ並ぶ連結椅子
  const seatShells = [];
  const seatBacks = [];
  const benchMetal = [];
  function bench(cx, cz, alongX, facing) {
    const len = 2.4;
    const sx = alongX ? len : 0.5;
    const sz = alongX ? 0.5 : len;
    colliders.push({ minX: cx - sx / 2, maxX: cx + sx / 2, minZ: cz - sz / 2, maxZ: cz + sz / 2, minY: 0.0, maxY: 0.46, occlude: false });
    ao(cx - sx / 2, cx + sx / 2, cz - sz / 2, cz + sz / 2, 0.18, 0.7);
    const yaw = alongX ? (facing > 0 ? Math.PI : 0) : (facing > 0 ? -Math.PI / 2 : Math.PI / 2);
    // ローカル座標（前方=-Z）を世界座標へ
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const place = (arr, lx, ly, lz, rx = 0) => {
      const p = new THREE.Vector3(lx, ly, lz).applyQuaternion(q).add(new THREE.Vector3(cx, 0, cz));
      const r = new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, yaw, 0, 'YXZ'));
      arr.push(new THREE.Matrix4().compose(p, r, new THREE.Vector3(1, 1, 1)));
    };
    for (let i = 0; i < 4; i++) {
      const lx = -0.84 + i * 0.56;
      place(seatShells, lx, 0.43, -0.02, 0.06);
      place(seatBacks, lx, 0.72, 0.21, -0.16);
    }
    place(benchMetal, 0, 0.32, 0.05); // 梁
    for (const lx of [-0.9, 0.9]) {
      place(benchMetal, lx, 0.16, 0.05, Math.PI / 2); // 脚（後で別形状）
    }
    const seats = [-0.6, 0.6].map((o) => new THREE.Vector3(alongX ? cx + o : cx + facing * 0.02, 0, alongX ? cz + facing * 0.02 : cz + o));
    benches.push({ center: new THREE.Vector3(cx, 0.45, cz), seats, yaw, alongX, facing });
  }
  // 北向き（facing=-1：-Z方向を向いて座る）
  [-5.3, -2.5].forEach((z) => [-15, -11, -3.4, 3.4].forEach((x) => bench(x, z, true, -1)));
  [0.5].forEach((z) => [-15, -11].forEach((x) => bench(x, z, true, -1)));
  // 福祉課向き（+X）
  bench(12, -1.5, false, 1);
  bench(12, 1.6, false, 1);
  {
    const shellGeo = new RoundedBoxGeometry(0.5, 0.05, 0.44, 3, 0.022);
    const backGeo = new RoundedBoxGeometry(0.48, 0.4, 0.04, 3, 0.018);
    const shells = new THREE.InstancedMesh(shellGeo, mats.benchSeat, seatShells.length);
    seatShells.forEach((m, i) => shells.setMatrixAt(i, m));
    const backs = new THREE.InstancedMesh(backGeo, mats.benchSeat, seatBacks.length);
    seatBacks.forEach((m, i) => backs.setMatrixAt(i, m));
    // 梁と脚は同じ配列に交互に入っている（梁, 脚, 脚）
    const beams = benchMetal.filter((_, i) => i % 3 === 0);
    const legs = benchMetal.filter((_, i) => i % 3 !== 0);
    const beam = new THREE.InstancedMesh(new RoundedBoxGeometry(2.3, 0.06, 0.08, 2, 0.02), mats.benchLeg, beams.length);
    beams.forEach((m, i) => beam.setMatrixAt(i, m));
    const leg = new THREE.InstancedMesh(new RoundedBoxGeometry(0.06, 0.42, 0.32, 2, 0.02), mats.benchLeg, legs.length);
    legs.forEach((m, i) => leg.setMatrixAt(i, m));
    scene.add(shells, backs, beam, leg);
  }

  // ---- 記載台（しゃがむと隠れられる） ----
  const deskMat = new THREE.MeshLambertMaterial({ map: T.woodTexture(1, 1, [214, 204, 184]) });
  ROUND.set(deskMat, [0.02, 1.2]);
  function writingDesk(cx, cz, w, d) {
    box(cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2, 0, 1.0, mats.deskBody, { hide: true });
    mesh(boxGeo, deskMat, cx, 1.03, cz, w + 0.1, 0.05, d + 0.1);
    // 記入例の紙・ボールペン
    mesh(boxGeo, new THREE.MeshLambertMaterial({ color: 0xf8f8f2 }), cx - w * 0.2, 1.065, cz, 0.21, 0.005, 0.3);
    mesh(boxGeo, mats.dark, cx + w * 0.2, 1.07, cz, 0.14, 0.01, 0.01);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.22), new THREE.MeshBasicMaterial({ map: T.textTexture('記 載 台', { w: 256, h: 64, bg: '#eef2f4', fg: '#334', size: 34 }) }));
    sign.position.set(cx, 1.2, cz);
    sign.rotation.x = -0.3;
    scene.add(sign);
    // 背面にも
    const s2 = sign.clone();
    s2.rotation.set(-0.3, Math.PI, 0, 'YXZ');
    scene.add(s2);
  }
  writingDesk(-17.5, 6.5, 2.0, 0.8);
  writingDesk(-11.5, 9.2, 2.0, 0.8);
  writingDesk(12, 9.4, 2.0, 0.8);
  writingDesk(11, -6.2, 2.0, 0.8);
  writingDesk(-3.5, 8.6, 0.8, 1.8);

  // ---- 観葉植物（鉢＋放射状の葉） ----
  const leafGeo = new THREE.SphereGeometry(1, 8, 6, 0, Math.PI * 2, 0, Math.PI / 2);
  leafGeo.scale(0.09, 0.03, 0.42);
  leafGeo.translate(0, 0, 0.36);
  const potGeo = new THREE.CylinderGeometry(0.27, 0.2, 0.5, 18);
  const soilGeo = new THREE.CircleGeometry(0.25, 16);
  const soilMat = new THREE.MeshLambertMaterial({ color: 0x3a2e24 });
  const stemMat = new THREE.MeshLambertMaterial({ color: 0x5a6a3a });
  const leafMats = [mats.leaf, new THREE.MeshLambertMaterial({ color: 0x5a7d48, side: THREE.DoubleSide }), new THREE.MeshLambertMaterial({ color: 0x3a5a33, side: THREE.DoubleSide })];
  const leafList = [];
  [[-19.2, 11.2], [2.6, 11.4], [-19.2, -7.6], [15.1, 4.7], [-2.6, 11.4]].forEach(([x, z]) => {
    colliders.push({ minX: x - 0.28, maxX: x + 0.28, minZ: z - 0.28, maxZ: z + 0.28, minY: 0, maxY: 0.5, occlude: false });
    ao(x - 0.27, x + 0.27, z - 0.27, z + 0.27, 0.2, 0.9);
    mesh(potGeo, mats.pot, x, 0.25, z);
    const soil = mesh(soilGeo, soilMat, x, 0.47, z);
    soil.rotation.x = -Math.PI / 2;
    soil.updateMatrix();
    mesh(new THREE.CylinderGeometry(0.02, 0.03, 0.7, 6), stemMat, x, 0.8, z);
    for (let i = 0; i < 22; i++) {
      const y = 0.75 + Math.random() * 0.75;
      const yaw = Math.random() * Math.PI * 2;
      const pitch = -0.2 + (y - 0.75) * -0.5 + Math.random() * 0.5;
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3(x, y, z),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')),
        new THREE.Vector3(1, 1, 0.7 + Math.random() * 0.6),
      );
      leafList.push([m, i % 3]);
    }
  });
  leafMats.forEach((lm, k) => {
    const list = leafList.filter(([, j]) => j === k);
    const im = new THREE.InstancedMesh(leafGeo, lm, list.length);
    list.forEach(([m], i) => im.setMatrixAt(i, m));
    scene.add(im);
  });

  // ---- 整理券発券機 ----
  const tm = new THREE.Group();
  tm.position.set(-5.5, 0, 10.9);
  const tmBody = new THREE.Mesh(new RoundedBoxGeometry(0.6, 1.35, 0.5, 3, 0.06), new THREE.MeshPhongMaterial({ color: 0xe9e6de, shininess: 40 }));
  tmBody.position.y = 0.675;
  tm.add(tmBody);
  const tmScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.3), new THREE.MeshBasicMaterial({ map: T.textTexture(['整理券', '発券機'], { w: 256, h: 192, bg: '#1d6a4f', fg: '#fff', size: 56 }) }));
  tmScreen.position.set(0, 1.12, -0.252);
  tmScreen.rotation.y = Math.PI;
  tm.add(tmScreen);
  const tmBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.03, 12), new THREE.MeshBasicMaterial({ color: 0xd23b3b }));
  tmBtn.rotation.x = Math.PI / 2;
  tmBtn.position.set(0, 0.86, -0.26);
  tm.add(tmBtn);
  const tmSlot = new THREE.Mesh(boxGeo, mats.dark);
  tmSlot.scale.set(0.2, 0.02, 0.02);
  tmSlot.position.set(0, 0.7, -0.26);
  tm.add(tmSlot);
  scene.add(tm);
  colliders.push({ minX: -5.8, maxX: -5.2, minZ: 10.65, maxZ: 11.15, minY: 0, maxY: 1.35, occlude: true });
  ao(-5.8, -5.2, 10.65, 11.15, 0.2, 0.9);
  interactPoints.ticket = new THREE.Vector3(-5.5, 1.0, 10.6);
  const tmStand = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.3), new THREE.MeshBasicMaterial({ map: T.textTexture('まず整理券をお取りください', { w: 512, h: 128, bg: '#fffbe0', fg: '#333', size: 38 }) }));
  tmStand.position.set(-5.5, 1.75, 11.0);
  tmStand.rotation.y = Math.PI;
  scene.add(tmStand);

  // ---- 吊り案内板（窓口） ----
  const signGeo = new THREE.BoxGeometry(1.8, 0.45, 0.06);
  Object.values(WINDOWS).forEach((w) => {
    const tex = T.signTexture({ number: w.no, label: w.name });
    const m = new THREE.Mesh(signGeo, [mats.metal, mats.metal, mats.metal, mats.metal, new THREE.MeshBasicMaterial({ map: tex }), new THREE.MeshBasicMaterial({ map: tex })]);
    m.position.set(w.sign[0], w.sign[1], w.sign[2]);
    m.rotation.y = w.signYaw;
    scene.add(m);
    // 吊りワイヤー
    for (const s of [-0.7, 0.7]) {
      const wire = new THREE.Mesh(boxGeo, mats.dark);
      const off = new THREE.Vector3(s, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), w.signYaw);
      wire.scale.set(0.01, CEIL - w.sign[1] - 0.22, 0.01);
      wire.position.set(w.sign[0] + off.x, (CEIL + w.sign[1] + 0.22) / 2, w.sign[2] + off.z);
      scene.add(wire);
    }
    signs[w.no] = { mesh: m, tex, canvas: tex.userData.canvas };
  });

  // 中央の大きな案内板
  const dirCanvas = T.makeCanvas(1024, 256);
  const dirTex = T.toTex(dirCanvas);
  dirTex.userData.crisp = true;
  const dir = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.9, 0.06), [mats.metal, mats.metal, mats.metal, mats.metal, new THREE.MeshBasicMaterial({ map: dirTex }), new THREE.MeshBasicMaterial({ map: dirTex })]);
  dir.position.set(-4, 2.7, 0.8);
  scene.add(dir);
  for (const s of [-1.6, 1.6]) mesh(boxGeo, mats.dark, -4 + s, (CEIL + 3.15) / 2, 0.8, 0.01, CEIL - 3.15, 0.01);
  signs.directory = { mesh: dir, tex: dirTex, canvas: dirCanvas };
  T.drawDirectory(dirCanvas, { 1: '総合案内', 2: '市民課', 3: '税務課', 4: '福祉課' });
  dirTex.needsUpdate = true;

  // ---- 壁掛け時計 ----
  const clockCanvas = T.makeCanvas(256, 256);
  const clockTex = T.toTex(clockCanvas);
  clockTex.userData.crisp = true;
  T.drawClockFace(clockCanvas, 16, 45);
  const clock = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.MeshBasicMaterial({ map: clockTex }));
  clock.position.set(-6.4, 2.35, BOUNDS.minZ + 0.02);
  scene.add(clock);
  const clock2 = new THREE.Mesh(new THREE.CircleGeometry(0.42, 32), new THREE.MeshBasicMaterial({ map: clockTex }));
  clock2.position.set(-9, 2.35, BOUNDS.maxZ - 0.02);
  clock2.rotation.y = Math.PI;
  scene.add(clock2);

  // ---- 照明 ----
  // 閉庁後：天井灯はほとんど消え、青緑がかった蛍光灯が数本だけ点いている。
  // 他は赤い消火栓灯、緑の非常口誘導灯、自販機の明かりだけ。
  const hemi = new THREE.HemisphereLight(0x1c3442, 0x0a0505, 0.5);
  scene.add(hemi);
  const diffuser = T.diffuserTexture();
  diffuser.rotation = Math.PI / 2;
  diffuser.center.set(0.5, 0.5);
  mats.lightPanel.map = diffuser;
  mats.lightPanel.color.set(0x2a3030); // 消えている蛍光灯
  const panelGeo = new THREE.PlaneGeometry(1.2, 0.3);
  panelGeo.rotateX(Math.PI / 2);
  const frameGeo = new RoundedBoxGeometry(1.32, 0.06, 0.42, 2, 0.02);
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x9a9c98 });
  const lightPositions = [];
  for (let x = -16; x <= 16; x += 4) for (let z = -10; z <= 10; z += 4) lightPositions.push([x, z]);
  // 点いている蛍光灯 [x, z, 点滅のしやすさ]
  const onLights = [[-12, -6, 0.05], [4, -6, 0.6], [12, -2, 0.1], [8, 6, 0.15, 0xffa04a], [-4, 10, 0.45], [-12, 6, 0.25]];
  const isOn = (x, z) => onLights.some(([ox, oz]) => ox === x && oz === z);
  const off = lightPositions.filter(([x, z]) => !isOn(x, z));
  const inst = new THREE.InstancedMesh(panelGeo, mats.lightPanel, off.length);
  const frames = new THREE.InstancedMesh(frameGeo, frameMat, lightPositions.length);
  const mtx = new THREE.Matrix4();
  off.forEach(([x, z], i) => {
    mtx.makeTranslation(x, CEIL - 0.061, z);
    inst.setMatrixAt(i, mtx);
  });
  lightPositions.forEach(([x, z], i) => {
    mtx.makeTranslation(x, CEIL - 0.03, z);
    frames.setMatrixAt(i, mtx);
  });
  scene.add(inst, frames);
  const FLUO = new THREE.Color(0xb8ffe8);
  onLights.forEach(([x, z, flick, warm]) => {
    // 総合案内の上だけ、切れかけた電球色の灯り
    const col = warm ? new THREE.Color(warm) : FLUO;
    const mat = new THREE.MeshBasicMaterial({ color: col.clone(), map: diffuser });
    const m = new THREE.Mesh(panelGeo, mat);
    m.position.set(x, CEIL - 0.061, z);
    scene.add(m);
    const l = new THREE.PointLight(warm ? 0xff8a30 : 0x9cf5d6, 16, 11, 1.7);
    l.position.set(x, CEIL - 0.5, z);
    scene.add(l);
    flickers.push({ type: 'fluo', mat, color: col, light: l, base: 16, flick, phase: Math.random() * 100, x, z });
  });
  // 床に映る光だまり（点いている灯りの下だけ）
  const glowQuads = onLights.map(([x, z]) => {
    const g = new THREE.PlaneGeometry(3.2, 1.6);
    g.rotateX(-Math.PI / 2);
    g.translate(x, 0.006, z);
    return g;
  });
  const glowMat = new THREE.MeshBasicMaterial({ map: T.glowTexture(), color: 0x7fffd0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const glow = new THREE.Mesh(mergeGeometries(glowQuads), glowMat);
  glow.renderOrder = 1;
  scene.add(glow);

  // 消火栓（赤い表示灯が壁を真っ赤に染める）
  function hydrant(x, z, yaw) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = yaw;
    const boxM = new THREE.MeshLambertMaterial({ color: 0x9a1612 });
    const body = new THREE.Mesh(new RoundedBoxGeometry(0.9, 1.1, 0.18, 2, 0.03), boxM);
    body.position.set(0, 0.95, 0.09);
    g.add(body);
    const label = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.22), new THREE.MeshBasicMaterial({ map: T.textTexture('消 火 栓', { w: 256, h: 80, bg: '#a31512', fg: '#f5e6d8', size: 44 }) }));
    label.position.set(0, 1.25, 0.185);
    g.add(label);
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xff1a10 });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), lampMat);
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(0, 1.75, 0.02);
    g.add(lamp);
    scene.add(g);
    const l = new THREE.PointLight(0xff2010, 10, 12, 1.4);
    l.position.copy(new THREE.Vector3(0, 1.8, 0.6).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw).add(g.position));
    scene.add(l);
    flickers.push({ type: 'pulse', mat: lampMat, color: new THREE.Color(0xff1a10), light: l, base: 10, phase: Math.random() * 10 });
  }
  hydrant(BOUNDS.minX + 0.01, 0.75, Math.PI / 2);
  hydrant(15.6, 6.6, -Math.PI / 2);

  // 非常口の誘導灯（シャッターの上）
  const exitMat = new THREE.MeshBasicMaterial({ map: T.textTexture(['非常口  EXIT'], { w: 256, h: 96, bg: '#14c45a', fg: '#ffffff', size: 40 }) });
  const exit = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.3, 0.08, 2, 0.02), [frameMat, frameMat, frameMat, frameMat, frameMat, exitMat]);
  exit.rotation.y = Math.PI;
  exit.position.set(0, 3.02, 11.9);
  scene.add(exit);
  const exitL = new THREE.PointLight(0x30ff80, 2.5, 6, 1.5);
  exitL.position.set(0, 2.8, 11.3);
  scene.add(exitL);
  flickers.push({ type: 'steady', mat: exitMat, color: new THREE.Color(1, 1, 1), light: exitL, base: 2.5 });

  // 自販機（入口わきの冷たい白い光）
  {
    const g = new THREE.Group();
    g.position.set(4.45, 0, 11.55);
    g.rotation.y = Math.PI;
    const body = new THREE.Mesh(new RoundedBoxGeometry(1.0, 1.85, 0.75, 2, 0.04), new THREE.MeshLambertMaterial({ color: 0xcfd3d6 }));
    body.position.y = 0.925;
    g.add(body);
    const c = T.makeCanvas(128, 256);
    const cg = c.getContext('2d');
    cg.fillStyle = '#e8f4ff';
    cg.fillRect(0, 0, 128, 256);
    const cols = ['#c0392b', '#2e86c1', '#27ae60', '#f39c12', '#8e44ad', '#16a085'];
    for (let r = 0; r < 3; r++)
      for (let k = 0; k < 6; k++) {
        cg.fillStyle = cols[(r * 2 + k) % 6];
        cg.fillRect(8 + k * 19, 16 + r * 52, 12, 30);
        cg.fillStyle = '#333';
        cg.fillRect(8 + k * 19, 50 + r * 52, 12, 5);
      }
    cg.fillStyle = '#1c2a36';
    cg.fillRect(0, 180, 128, 76);
    cg.fillStyle = '#05070a';
    cg.fillRect(20, 215, 88, 26);
    const front = new THREE.Mesh(new THREE.PlaneGeometry(0.86, 1.7), new THREE.MeshBasicMaterial({ map: T.toTex(c) }));
    front.position.set(0, 0.95, 0.38);
    g.add(front);
    scene.add(g);
    colliders.push({ minX: 3.95, maxX: 4.95, minZ: 11.15, maxZ: 11.95, minY: 0, maxY: 1.85, occlude: true });
    ao(3.95, 4.95, 11.15, 11.95, 0.2, 1);
    const l = new THREE.PointLight(0xdff2ff, 8, 7, 1.6);
    l.position.set(4.45, 1.2, 10.6);
    scene.add(l);
    flickers.push({ type: 'steady', mat: front.material, color: new THREE.Color(1, 1, 1), light: l, base: 8 });
  }

  // 接地の陰を1枚のメッシュにまとめる
  {
    const geos = aoRects.map(([x0, x1, z0, z1, k]) => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0);
      g.rotateX(-Math.PI / 2);
      g.translate((x0 + x1) / 2, 0.004, (z0 + z1) / 2);
      const col = new Float32Array(g.attributes.position.count * 4).fill(1);
      for (let i = 0; i < g.attributes.position.count; i++) col[i * 4 + 3] = k;
      g.setAttribute('color', new THREE.BufferAttribute(col, 4));
      return g;
    });
    const aoMesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshBasicMaterial({ map: T.softRectTexture(), transparent: true, opacity: 0.5, depthWrite: false, vertexColors: true }));
    aoMesh.renderOrder = 1;
    scene.add(aoMesh);
  }

  scene.fog = new THREE.Fog(0x05080a, 4, 26);
  scene.background = new THREE.Color(0x020304);

  return {
    colliders,
    hideSpots,
    benches,
    flickers,
    signs,
    shutter,
    shutterCollider,
    clockCanvas,
    clockTex,
    interactPoints,
    hemi,
    mats,
    ceilMat,
  };
}

// ---- 当たり判定ユーティリティ ----
export function collideCircle(pos, radius, colliders, isPlayer = true) {
  // 軸平行箱と円の押し出し（2回反復）
  for (let iter = 0; iter < 2; iter++) {
    for (const c of colliders) {
      if (c.disabled) continue;
      if (!isPlayer && c.playerOnly) continue;
      if (c.maxY < 0.3) continue;
      const cx = Math.max(c.minX, Math.min(pos.x, c.maxX));
      const cz = Math.max(c.minZ, Math.min(pos.z, c.maxZ));
      const dx = pos.x - cx;
      const dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x += (dx / d) * (radius - d);
          pos.z += (dz / d) * (radius - d);
        } else {
          // 中心が箱の中：最短方向へ
          const l = pos.x - c.minX, r = c.maxX - pos.x, b = pos.z - c.minZ, f = c.maxZ - pos.z;
          const m = Math.min(l, r, b, f);
          if (m === l) pos.x = c.minX - radius;
          else if (m === r) pos.x = c.maxX + radius;
          else if (m === b) pos.z = c.minZ - radius;
          else pos.z = c.maxZ + radius;
        }
      }
    }
  }
  pos.x = Math.max(BOUNDS.minX + radius, Math.min(BOUNDS.maxX - radius, pos.x));
  pos.z = Math.max(BOUNDS.minZ + radius, Math.min(BOUNDS.maxZ + 3.5 - radius, pos.z));
}

// 3D線分と箱の交差（スラブ法）
export function segmentBlocked(a, b, colliders) {
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  for (const c of colliders) {
    if (c.disabled || !c.occlude) continue;
    let t0 = 0, t1 = 1;
    const axes = [
      [a.x, dx, c.minX, c.maxX],
      [a.y, dy, c.minY, c.maxY],
      [a.z, dz, c.minZ, c.maxZ],
    ];
    let hit = true;
    for (const [o, d, mn, mx] of axes) {
      if (Math.abs(d) < 1e-9) {
        if (o < mn || o > mx) { hit = false; break; }
      } else {
        let ta = (mn - o) / d, tb = (mx - o) / d;
        if (ta > tb) [ta, tb] = [tb, ta];
        t0 = Math.max(t0, ta);
        t1 = Math.min(t1, tb);
        if (t0 > t1) { hit = false; break; }
      }
    }
    if (hit) return true;
  }
  return false;
}
