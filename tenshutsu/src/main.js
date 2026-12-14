import * as THREE from 'three';
import { buildFloor, PLAYER_SPAWN, BACK_SEATS } from './floor.js';
import { Input, isTouch } from './input.js';
import { Player } from './player.js';
import { UI } from './ui.js';
import { AudioSys } from './audio.js';
import { StaffManager } from './staff.js';
import { Game } from './game.js';
import { drawClockFace } from './textures.js';
import { Stalker } from './stalker.js';
import { AnomalySys } from './anomaly.js';

const $ = (id) => document.getElementById(id);
if (isTouch) document.body.classList.add('touch');

// ---- レンダラ ----
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.25 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 60);
scene.add(camera);

const world = buildFloor(scene);
const input = new Input(canvas);
const player = new Player(camera, world.colliders);
player.reset(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw);
const ui = new UI();
const audio = new AudioSys();
const stalkerSeat = Math.floor(Math.random() * BACK_SEATS.length);
const staff = new StaffManager(scene, stalkerSeat);
const game = new Game({ ui, audio, player, world, staff });
player.onStep = (crouch) => audio.playerStep(crouch);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- 蛍光灯の点滅・消灯 ----
function updateLights(t, dt) {
  if (world.lightsOut) {
    world.hemi.intensity += (0.05 - world.hemi.intensity) * Math.min(1, dt * 3);
    world.mats.lightPanel.color.setScalar(0.08);
    world.ceilMat.emissive.multiplyScalar(1 - Math.min(1, dt * 3));
    scene.fog.color.multiplyScalar(1 - Math.min(1, dt * 2));
    for (const f of world.flickers) {
      f.mat.color.setScalar(0.08);
      if (f.light) f.light.intensity = 0;
    }
    return;
  }
  // 異変化の瞬間や追跡中は点滅が激しくなる
  const agitated = (anomaly && anomaly.flash > 0) || (stalker && stalker.state === 'chase');
  for (const f of world.flickers) {
    const s = t + f.phase;
    const burst = agitated || Math.sin(s * 0.7) > 0.86;
    const on = burst ? Math.random() > 0.45 : Math.random() > 0.01;
    f.mat.color.setScalar(on ? 0.96 : 0.15);
    if (f.light) f.light.intensity = on ? 6 : 0.4;
  }
}

// ---- 調べる対象の判定 ----
const tmpV = new THREE.Vector3();
const fwd = new THREE.Vector3();
function findFocus() {
  camera.getWorldDirection(fwd);
  let best = null;
  let bestScore = Infinity;
  for (const it of game.interactables()) {
    tmpV.copy(it.pos).sub(camera.position);
    const hd = Math.hypot(tmpV.x, tmpV.z);
    if (hd > it.range) continue;
    const ang = tmpV.normalize().angleTo(fwd);
    const thr = 0.42 + 0.35 * (1 - hd / it.range);
    if (ang < thr && ang < bestScore) {
      bestScore = ang;
      best = it;
    }
  }
  return best;
}

function findLook() {
  camera.getWorldDirection(fwd);
  let best = null;
  let bestAng = 0.14;
  for (const l of lookables()) {
    const p = l.pos();
    tmpV.copy(p).sub(camera.position);
    const d = tmpV.length();
    if (d > l.range) continue;
    const ang = tmpV.normalize().angleTo(fwd);
    if (ang < bestAng + 0.1 / Math.max(d, 0.5)) {
      bestAng = ang;
      best = l;
    }
  }
  return best;
}

let extraLookables = [];
let stalker = null;
let anomaly = null;
function lookables() {
  return staff.lookables().concat(extraLookables);
}

// ---- 状態 ----
let state = 'title';
let paused = false;
const nameInput = $('name-input');
try {
  nameInput.value = localStorage.getItem('tenshutsu-name') || '';
} catch (e) { /* 使えない環境 */ }

function startGame() {
  if (state !== 'title') return;
  let name = nameInput.value.trim().replace(/\s+/g, ' ');
  if (!name) name = '山田 太郎';
  try {
    localStorage.setItem('tenshutsu-name', name);
  } catch (e) { /* 使えない環境 */ }
  state = 'play';
  audio.init();
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touch-ui').classList.remove('hidden');
  input.enabled = true;
  input.requestLock();
  player.reset(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw);
  stalker = new Stalker({ scene, world, game, player, audio, ui, camera, seatIndex: stalkerSeat, playerName: name });
  game.stalker = stalker;
  anomaly = new AnomalySys({ world, game, audio, player });
  game.anomaly = anomaly;
  extraLookables = stalker.lookables();
  game.start(name);
  if (hooks.onStart) hooks.onStart(name);
}

$('start-btn').addEventListener('click', startGame);
nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startGame();
});
$('retry-btn').addEventListener('click', () => location.reload());

input.onLockChange = (locked) => {
  if (state !== 'play' || isTouch) return;
  if (ui.docsOpen) return;
  paused = !locked;
  $('pause').classList.toggle('hidden', locked);
};
$('pause').addEventListener('click', () => input.requestLock());
canvas.addEventListener('click', () => {
  if (state === 'play' && !input.locked && !ui.docsOpen) input.requestLock();
});
ui.onDocsToggle = (open) => {
  if (isTouch) return;
  if (open) input.exitLock();
  else input.requestLock();
};

game.onEnd = (kind) => {
  state = 'end';
  const ct = document.getElementById('caught-text');
  if (ct) ct.remove();
  input.enabled = false;
  input.exitLock();
  $('touch-ui').classList.add('hidden');
  $('hud').classList.add('hidden');
  if (kind === 'clear') {
    ui.fade(0, 400);
    ui.showResult('clear', '転出完了', `${game.name} 様の転出届は、正しく受理されました。\n外は、いつもどおりの夜でした。\n\n―― またのお越しを、お待ちしております。`);
  } else if (kind === 'time') {
    ui.showResult('over', '閉庁', '本日の受付は終了しました。\nあなたは、まだ庁舎の中にいます。\n\n―― またのお越しを、お待ちしておりません。');
  } else {
    ui.showResult('over', '受理いたしました', `${game.name} 様は、担当の者が承りました。\n\n―― 転出先：こちら側`);
  }
};

// 段階4以降のフック
const hooks = { onStart: null, update: null };
game.onCaught = () => {
  state = 'caught';
  ui.closeDocs();
  $('touch-ui').classList.add('hidden');
  $('hud').classList.add('hidden');
};

// 壁掛け時計
let wallKey = '';
function updateWallClock() {
  const c = game.min === undefined ? { h: 16, m: 45 } : game.clock;
  const key = `${c.h}:${Math.floor(c.m)}`;
  if (key === wallKey) return;
  wallKey = key;
  drawClockFace(world.clockCanvas, c.h, c.m);
  world.clockTex.needsUpdate = true;
  if (state === 'play') audio.clockTick();
}

// ---- ループ ----
let last = performance.now();
let t = 0;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  t += dt;
  updateLights(t, dt);
  staff.update(dt, t, player.pos);
  if (state === 'play' && !paused) {
    if (input.consume('docs')) ui.toggleDocs();
    if (input.consume('crouch')) player.toggleCrouch();
    player.update(dt, input);
    if (!ui.docsOpen) {
      const focus = player.seated ? null : findFocus();
      if (input.consume('interact')) {
        if (player.seated) player.stand();
        else if (focus) game.interact(focus.id);
      }
      if (focus && game.busy <= 0) ui.prompt(`${isTouch ? '' : '[E] '}${focus.label}`);
      else if (player.seated) ui.prompt(`${isTouch ? '' : '[E] '}立ち上がる`);
      else {
        const look = findLook();
        ui.prompt(look ? look.text() : '');
      }
    } else ui.prompt('');
    game.update(dt);
    if (stalker) stalker.update(dt, t);
    if (anomaly) anomaly.update(dt);
    if (hooks.update) hooks.update(dt, t);
    updateWallClock();
    $('btn-crouch').classList.toggle('on', player.crouching);
  } else if (state === 'title') {
    camera.position.set(0, 1.6, 9);
    camera.rotation.set(-0.05, Math.sin(t * 0.08) * 0.6, 0, 'YXZ');
  } else if (state === 'caught') {
    if (stalker) stalker.update(dt, t);
  } else if (state === 'end') {
    if (hooks.update) hooks.update(dt, t);
  }
  input.clearFrame();
  renderer.render(scene, camera);
}
updateWallClock();
loop();

export const ctx = { getStalker: () => stalker, scene, camera, player, world, input, ui, audio, staff, game, hooks, stalkerSeat, setState: (s) => (state = s), getState: () => state, setExtraLookables: (l) => (extraLookables = l) };
// デバッグ用
window.__game = { ...ctx, startGame, renderer };
