// PC（WASD＋マウス＋ポインターロック）とスマホ（バーチャルスティック＋スワイプ＋ボタン）の入力
export const isTouch = (() => {
  if (typeof window === 'undefined') return false;
  if (new URLSearchParams(location.search).has('touch')) return true;
  return 'ontouchstart' in window || (window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
})();

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.lookDX = 0;
    this.lookDY = 0;
    this.stick = { x: 0, y: 0 };
    this.pressed = new Set(); // このフレームで押されたアクション
    this.enabled = false;
    this.locked = false;
    this.onPauseRequest = null;
    this.onLockChange = null;
    this.sensitivity = 0.0022;
    this.touchSensitivity = 0.0055;

    window.addEventListener('keydown', (e) => {
      if (e.target && e.target.tagName === 'INPUT') return;
      const k = e.code;
      if (k === 'Tab') e.preventDefault();
      if (!this.keys.has(k)) {
        if (k === 'KeyE' || k === 'Enter') this.pressed.add('interact');
        if (k === 'KeyC' || k === 'ControlLeft') this.pressed.add('crouch');
        if (k === 'Tab' || k === 'KeyQ') this.pressed.add('docs');
      }
      this.keys.add(k);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    document.addEventListener('mousemove', (e) => {
      if (!this.locked || !this.enabled) return;
      // 一部ブラウザの異常値を抑制
      if (Math.abs(e.movementX) > 300 || Math.abs(e.movementY) > 300) return;
      this.lookDX += e.movementX * this.sensitivity;
      this.lookDY += e.movementY * this.sensitivity;
    });
    // ポインターロックが使えない環境向け：ドラッグで視点移動
    let drag = null;
    canvas.addEventListener('mousedown', (e) => {
      if (!this.locked) drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mouseup', () => (drag = null));
    window.addEventListener('mousemove', (e) => {
      if (!drag || this.locked || !this.enabled || isTouch) return;
      this.lookDX += (e.clientX - drag.x) * this.sensitivity * 1.4;
      this.lookDY += (e.clientY - drag.y) * this.sensitivity * 1.4;
      drag.x = e.clientX;
      drag.y = e.clientY;
    });
    document.addEventListener('pointerlockchange', () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (this.onLockChange) this.onLockChange(this.locked);
    });

    if (isTouch) this.setupTouch();
  }

  requestLock() {
    if (isTouch) return;
    try {
      const p = this.canvas.requestPointerLock();
      if (p && p.catch) p.catch(() => {});
    } catch (e) { /* 無視 */ }
  }

  exitLock() {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  setupTouch() {
    const base = document.getElementById('stick');
    const knob = document.getElementById('stick-knob');
    const lookZone = document.getElementById('touch-look');
    let stickId = null;
    let stickCenter = { x: 0, y: 0 };
    const lookTouches = new Map();
    const R = 50;

    const updateKnob = () => {
      knob.style.transform = `translate(${this.stick.x * R}px, ${this.stick.y * R}px)`;
    };

    base.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      stickId = t.identifier;
      const r = base.getBoundingClientRect();
      stickCenter = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      this.moveStick(t, stickCenter, R);
      updateKnob();
    }, { passive: false });

    lookZone.addEventListener('touchstart', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) lookTouches.set(t.identifier, { x: t.clientX, y: t.clientY });
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          this.moveStick(t, stickCenter, R);
          updateKnob();
        } else if (lookTouches.has(t.identifier)) {
          const p = lookTouches.get(t.identifier);
          if (this.enabled) {
            this.lookDX += (t.clientX - p.x) * this.touchSensitivity;
            this.lookDY += (t.clientY - p.y) * this.touchSensitivity;
          }
          p.x = t.clientX;
          p.y = t.clientY;
        }
      }
      if (stickId !== null || lookTouches.size) e.preventDefault();
    }, { passive: false });

    const end = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === stickId) {
          stickId = null;
          this.stick.x = this.stick.y = 0;
          updateKnob();
        }
        lookTouches.delete(t.identifier);
      }
    };
    window.addEventListener('touchend', end);
    window.addEventListener('touchcancel', end);

    const bindBtn = (id, action) => {
      const el = document.getElementById(id);
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.pressed.add(action);
        el.classList.add('down');
      }, { passive: false });
      el.addEventListener('touchend', () => el.classList.remove('down'));
    };
    bindBtn('btn-interact', 'interact');
    bindBtn('btn-crouch', 'crouch');
    bindBtn('btn-docs', 'docs');
  }

  moveStick(t, c, R) {
    let dx = (t.clientX - c.x) / R;
    let dy = (t.clientY - c.y) / R;
    const l = Math.hypot(dx, dy);
    if (l > 1) {
      dx /= l;
      dy /= l;
    }
    this.stick.x = dx;
    this.stick.y = dy;
  }

  // 移動入力（x:右, y:前）
  getMove() {
    let x = 0, y = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    x += this.stick.x;
    y -= this.stick.y;
    const l = Math.hypot(x, y);
    if (l > 1) {
      x /= l;
      y /= l;
    }
    // 小さすぎる入力は無視
    if (l < 0.12) return { x: 0, y: 0 };
    return { x, y };
  }

  consumeLook() {
    const r = { x: this.lookDX, y: this.lookDY };
    this.lookDX = this.lookDY = 0;
    return r;
  }

  consume(action) {
    if (this.pressed.has(action)) {
      this.pressed.delete(action);
      return true;
    }
    return false;
  }

  clearFrame() {
    this.pressed.clear();
  }
}
