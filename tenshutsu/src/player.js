// 一人称プレイヤー：移動・しゃがみ・着席・当たり判定
import * as THREE from 'three';
import { collideCircle } from './floor.js';

const EYE_STAND = 1.6;
const EYE_CROUCH = 0.9;
const EYE_SIT = 1.12;

export class Player {
  constructor(camera, colliders) {
    this.camera = camera;
    this.colliders = colliders;
    this.pos = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.radius = 0.3;
    this.walkSpeed = 3.2;
    this.crouchSpeed = 1.4;
    this.crouching = false;
    this.seated = null; // { bench, seat }
    this.eye = EYE_STAND;
    this.bob = 0;
    this.moving = false;
    this.stepDist = 0;
    this.onStep = null;
    this.frozen = false;
    this.velocity = new THREE.Vector3();
    camera.rotation.order = 'YXZ';
  }

  reset(x, z, yaw) {
    this.pos.set(x, 0, z);
    this.yaw = yaw;
    this.pitch = 0;
    this.crouching = false;
    this.seated = null;
    this.eye = EYE_STAND;
    this.frozen = false;
  }

  toggleCrouch() {
    if (this.seated) return;
    this.crouching = !this.crouching;
  }

  sit(bench, seat) {
    this.crouching = false;
    this.seated = { bench, seat, prev: this.pos.clone() };
    this.pos.set(seat.x, 0, seat.z);
    this.yaw = bench.yaw;
    this.pitch = 0;
  }

  stand() {
    if (!this.seated) return;
    const b = this.seated.bench;
    // ベンチの正面側に立つ
    const off = 0.65 * b.facing;
    if (b.alongX) this.pos.z = this.seated.seat.z + off;
    else this.pos.x = this.seated.seat.x + off;
    this.seated = null;
    collideCircle(this.pos, this.radius, this.colliders);
  }

  forward(out = new THREE.Vector3()) {
    return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
  }

  update(dt, input) {
    const look = input.consumeLook();
    if (!this.frozen) {
      this.yaw -= look.x;
      this.pitch -= look.y;
      this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch));
      if (this.seated) {
        // 座っている間は首を回せる範囲を制限
        let d = this.yaw - this.seated.bench.yaw;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        d = Math.max(-1.6, Math.min(1.6, d));
        this.yaw = this.seated.bench.yaw + d;
      }
    }

    const mv = this.frozen || this.seated ? { x: 0, y: 0 } : input.getMove();
    const speed = this.crouching ? this.crouchSpeed : this.walkSpeed;
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    const vx = (fx * mv.y + rx * mv.x) * speed;
    const vz = (fz * mv.y + rz * mv.x) * speed;
    // 少しだけ慣性
    const a = 1 - Math.exp(-dt * 14);
    this.velocity.x += (vx - this.velocity.x) * a;
    this.velocity.z += (vz - this.velocity.z) * a;
    const before = this.pos.clone();
    this.pos.x += this.velocity.x * dt;
    this.pos.z += this.velocity.z * dt;
    if (!this.seated) collideCircle(this.pos, this.radius, this.colliders);
    const moved = Math.hypot(this.pos.x - before.x, this.pos.z - before.z);
    this.moving = moved > 0.002;

    // 足音
    if (this.moving) {
      this.stepDist += moved;
      const stride = this.crouching ? 0.55 : 0.75;
      if (this.stepDist > stride) {
        this.stepDist -= stride;
        if (this.onStep) this.onStep(this.crouching);
      }
      this.bob += moved * (this.crouching ? 5 : 7.5);
    }

    const targetEye = this.seated ? EYE_SIT : this.crouching ? EYE_CROUCH : EYE_STAND;
    this.eye += (targetEye - this.eye) * (1 - Math.exp(-dt * 10));
    const bobY = this.moving ? Math.sin(this.bob) * 0.035 : 0;
    this.camera.position.set(this.pos.x, this.eye + bobY, this.pos.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
  }

  get eyePos() {
    return new THREE.Vector3(this.pos.x, this.eye, this.pos.z);
  }
}
