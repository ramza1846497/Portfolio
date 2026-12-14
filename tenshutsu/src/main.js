import * as THREE from 'three';
import { buildFloor, PLAYER_SPAWN } from './floor.js';
import { Input, isTouch } from './input.js';
import { Player } from './player.js';

const $ = (id) => document.getElementById(id);
if (isTouch) document.body.classList.add('touch');

// ---- レンダラ ----
const canvas = $('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !isTouch, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.25 : 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, 60);
scene.add(camera);

const world = buildFloor(scene);
const input = new Input(canvas);
const player = new Player(camera, world.colliders);
player.reset(PLAYER_SPAWN.x, PLAYER_SPAWN.z, PLAYER_SPAWN.yaw);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---- 蛍光灯の点滅 ----
function updateFlicker(t) {
  for (const f of world.flickers) {
    const s = t * 1.0 + f.phase;
    // ほとんど点いていて、ときどき瞬く
    const burst = Math.sin(s * 0.7) > 0.86;
    const on = burst ? Math.random() > 0.45 : Math.random() > 0.01;
    const v = on ? 1 : 0.15;
    f.mat.color.setScalar(v * 0.96);
    if (f.light) f.light.intensity = on ? 6 : 0.4;
  }
}

// ---- 状態 ----
let state = 'title';
let paused = false;

function startGame() {
  state = 'play';
  $('title').classList.add('hidden');
  $('hud').classList.remove('hidden');
  if (isTouch) $('touch-ui').classList.remove('hidden');
  input.enabled = true;
  input.requestLock();
}

$('start-btn').addEventListener('click', startGame);
$('name-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') startGame();
});

input.onLockChange = (locked) => {
  if (state !== 'play' || isTouch) return;
  paused = !locked;
  $('pause').classList.toggle('hidden', locked);
};
$('pause').addEventListener('click', () => input.requestLock());
canvas.addEventListener('click', () => {
  if (state === 'play' && !input.locked) input.requestLock();
});

// ---- ループ ----
let last = performance.now();
let t = 0;
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  t += dt;
  updateFlicker(t);
  if (state === 'play' && !paused) {
    if (input.consume('crouch')) player.toggleCrouch();
    player.update(dt, input);
  } else {
    // タイトル背景としてゆっくり見回す
    if (state === 'title') {
      camera.position.set(0, 1.6, 9);
      camera.rotation.set(-0.05, Math.sin(t * 0.08) * 0.6, 0, 'YXZ');
    }
  }
  input.clearFrame();
  renderer.render(scene, camera);
}
loop();

// デバッグ用
window.__game = { scene, camera, player, world, input, startGame };
