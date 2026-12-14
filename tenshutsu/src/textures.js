// Canvasで生成するテクスチャ群（外部画像は使わない）
import * as THREE from 'three';

const FONT = '"Hiragino Kaku Gothic ProN","Noto Sans JP","Yu Gothic","Meiryo",sans-serif';
export { FONT };

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function toTex(c, repeatX = 1, repeatY = 1) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeatX, repeatY);
  }
  t.anisotropy = 2;
  return t;
}

function noise(ctx, w, h, amount, alpha = 0.05) {
  for (let i = 0; i < amount; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

// 床：ビニル床タイル（粒入り、目地は細く、タイルごとにわずかに色差）
export function floorTexture(rx, ry) {
  const N = 512;
  const c = canvas(N, N);
  const g = c.getContext('2d');
  const tiles = 2;
  const ts = N / tiles;
  for (let y = 0; y < tiles; y++)
    for (let x = 0; x < tiles; x++) {
      const v = 196 + Math.floor(Math.random() * 10);
      g.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
      g.fillRect(x * ts, y * ts, ts, ts);
    }
  // 粒（大理石調の斑点）
  for (let i = 0; i < 9000; i++) {
    const r = Math.random();
    g.fillStyle = r < 0.5 ? `rgba(120,112,100,${Math.random() * 0.35})` : r < 0.85 ? `rgba(255,252,245,${Math.random() * 0.4})` : `rgba(80,90,95,${Math.random() * 0.3})`;
    const sz = Math.random() < 0.9 ? 1.5 : 3;
    g.fillRect(Math.random() * N, Math.random() * N, sz, sz);
  }
  // 薄い汚れのムラ
  for (let i = 0; i < 14; i++) {
    const x = Math.random() * N, y = Math.random() * N, r = 30 + Math.random() * 80;
    const grd = g.createRadialGradient(x, y, 0, x, y, r);
    grd.addColorStop(0, 'rgba(110,100,85,0.06)');
    grd.addColorStop(1, 'rgba(110,100,85,0)');
    g.fillStyle = grd;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
  g.strokeStyle = 'rgba(95,90,82,0.45)';
  g.lineWidth = 2;
  for (let i = 0; i <= tiles; i++) {
    g.beginPath();
    g.moveTo(i * ts, 0);
    g.lineTo(i * ts, N);
    g.moveTo(0, i * ts);
    g.lineTo(N, i * ts);
    g.stroke();
  }
  return toTex(c, rx / 1, ry / 1);
}

// 壁：上はオフホワイト、下は腰壁パネルと見切り材、足元に巾木
export function wallTexture(rx, ry) {
  const c = canvas(256, 512);
  const g = c.getContext('2d');
  g.fillStyle = '#dcd9d0';
  g.fillRect(0, 0, 256, 512);
  noise(g, 256, 512, 2500, 0.04);
  const grd = g.createLinearGradient(0, 0, 0, 320);
  grd.addColorStop(0, 'rgba(0,0,0,0.07)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 320);
  // 腰壁（高さ約1m＝下から160px/512）
  const top = 512 - 160;
  g.fillStyle = '#c7cbc8';
  g.fillRect(0, top, 256, 160);
  noise(g, 256, 160, 600, 0.04);
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(127, top, 2, 160);
  g.fillStyle = '#8f938f';
  g.fillRect(0, top - 6, 256, 6);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillRect(0, top - 6, 256, 1.5);
  g.fillStyle = '#4e4c48';
  g.fillRect(0, 494, 256, 18);
  g.fillStyle = 'rgba(255,255,255,0.15)';
  g.fillRect(0, 494, 256, 1.5);
  return toTex(c, rx, ry);
}

// 木目（カウンター天板・記載台）
export function woodTexture(rx = 1, ry = 1, base = [196, 168, 128]) {
  const c = canvas(512, 128);
  const g = c.getContext('2d');
  g.fillStyle = `rgb(${base.join(',')})`;
  g.fillRect(0, 0, 512, 128);
  for (let i = 0; i < 70; i++) {
    const y = Math.random() * 128;
    const a = Math.random() * 0.12;
    g.strokeStyle = Math.random() < 0.5 ? `rgba(90,60,30,${a})` : `rgba(255,240,210,${a})`;
    g.lineWidth = 0.5 + Math.random() * 2;
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= 512; x += 32) g.lineTo(x, y + Math.sin(x * 0.01 + i) * 3);
    g.stroke();
  }
  return toTex(c, rx, ry);
}

// カウンター前面などの化粧板（縦目地）
export function panelTexture(rx = 1, ry = 1, color = '#c5bfb1') {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = color;
  g.fillRect(0, 0, 256, 256);
  noise(g, 256, 256, 1500, 0.035);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(255,255,255,0.08)');
  grd.addColorStop(1, 'rgba(0,0,0,0.12)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(0, 0, 3, 256);
  g.fillStyle = 'rgba(255,255,255,0.2)';
  g.fillRect(3, 0, 1, 256);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(0, 240, 256, 16);
  return toTex(c, rx, ry);
}

// 蛍光灯の拡散板（中央が明るく、ルーバーの筋）
export function diffuserTexture() {
  const c = canvas(64, 256);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 64, 0);
  grd.addColorStop(0, '#c9d0d8');
  grd.addColorStop(0.5, '#ffffff');
  grd.addColorStop(1, '#c9d0d8');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 256);
  g.fillStyle = 'rgba(150,160,170,0.35)';
  for (let y = 0; y < 256; y += 16) g.fillRect(0, y, 64, 2);
  return toTex(c);
}

// 柔らかい四角（接地の陰・映り込みに使う）
export function softRectTexture(color = '0,0,0') {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const img = g.createImageData(64, 64);
  const [r, gg, b] = color.split(',').map(Number);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 64; x++) {
      const dx = Math.max(0, Math.abs(x - 31.5) / 31.5 * 1.6 - 0.6);
      const dy = Math.max(0, Math.abs(y - 31.5) / 31.5 * 1.6 - 0.6);
      const d = Math.min(1, Math.hypot(dx, dy));
      const a = Math.pow(1 - d, 2);
      const k = (y * 64 + x) * 4;
      img.data[k] = r;
      img.data[k + 1] = gg;
      img.data[k + 2] = b;
      img.data[k + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  return toTex(c);
}

// 床への映り込み（照明の光だまり）
export function glowTexture() {
  const c = canvas(128, 64);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 32, 0, 64, 32, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.35)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.save();
  g.scale(1, 0.5);
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.restore();
  return toTex(c);
}

// 天井：システム天井
export function ceilingTexture(rx, ry) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#cfccc4';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 700; i++) {
    g.fillStyle = `rgba(80,80,80,${Math.random() * 0.25})`;
    g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  g.strokeStyle = '#a9a69d';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 128, 128);
  return toTex(c, rx, ry);
}

// シャッター
export function shutterTexture() {
  const c = canvas(64, 256);
  const g = c.getContext('2d');
  for (let y = 0; y < 256; y += 8) {
    const grd = g.createLinearGradient(0, y, 0, y + 8);
    grd.addColorStop(0, '#8c8f92');
    grd.addColorStop(0.5, '#b4b7ba');
    grd.addColorStop(1, '#6c6f72');
    g.fillStyle = grd;
    g.fillRect(0, y, 64, 8);
  }
  noise(g, 64, 256, 300, 0.15);
  return toTex(c, 4, 3);
}

// 窓（外は暗く、遠くの街灯のオレンジがにじむ）
export function windowTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#04060a';
  g.fillRect(0, 0, 128, 128);
  const grd = g.createRadialGradient(92, 40, 2, 92, 40, 60);
  grd.addColorStop(0, 'rgba(255,170,70,0.9)');
  grd.addColorStop(0.15, 'rgba(255,120,40,0.35)');
  grd.addColorStop(1, 'rgba(255,90,30,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // 木々のシルエット
  g.fillStyle = 'rgba(0,0,0,0.85)';
  for (let i = 0; i < 40; i++) {
    g.beginPath();
    g.arc(Math.random() * 128, 70 + Math.random() * 60, 6 + Math.random() * 14, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#3a3e42';
  g.fillRect(0, 0, 128, 6);
  g.fillRect(0, 122, 128, 6);
  g.fillRect(0, 0, 6, 128);
  g.fillRect(122, 0, 6, 128);
  g.fillRect(61, 0, 6, 128);
  return toTex(c);
}

// 文字看板（吊り案内板・窓口番号など）
export function drawSign(c, { number, label, sub, bg = '#1f4f8a', fg = '#ffffff', numBg = '#ffffff', numFg = '#1f4f8a' }) {
  const g = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.25)';
  g.lineWidth = 6;
  g.strokeRect(3, 3, w - 6, h - 6);
  let x = 24;
  if (number != null) {
    g.fillStyle = numBg;
    g.beginPath();
    g.arc(24 + h * 0.36, h / 2, h * 0.36, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = numFg;
    g.font = `bold ${Math.floor(h * 0.5)}px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(number), 24 + h * 0.36, h / 2 + 2);
    x = 24 + h * 0.72 + 24;
  }
  g.fillStyle = fg;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = `bold ${Math.floor(h * (sub ? 0.42 : 0.5))}px ${FONT}`;
  g.fillText(label, x, sub ? h * 0.4 : h / 2 + 2);
  if (sub) {
    g.font = `${Math.floor(h * 0.2)}px ${FONT}`;
    g.globalAlpha = 0.8;
    g.fillText(sub, x, h * 0.78);
    g.globalAlpha = 1;
  }
}

export function signTexture(opts, w = 512, h = 128) {
  const c = canvas(w, h);
  drawSign(c, opts);
  const t = toTex(c);
  t.userData = { canvas: c, crisp: true };
  return t;
}

// 汎用テキスト板
export function textTexture(lines, { w = 512, h = 128, bg = '#ffffff', fg = '#222', size = 48, align = 'center', bold = true } = {}) {
  const c = canvas(w, h);
  const g = c.getContext('2d');
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
  }
  g.fillStyle = fg;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.font = `${bold ? 'bold ' : ''}${size}px ${FONT}`;
  const arr = Array.isArray(lines) ? lines : [lines];
  const lh = h / arr.length;
  arr.forEach((l, i) => g.fillText(l, align === 'center' ? w / 2 : 16, lh * i + lh / 2));
  const t = toTex(c);
  t.userData = { canvas: c, crisp: true };
  return t;
}

// 書類（白い板）：罫線と文字のかすれ
export function paperTexture() {
  const c = canvas(128, 180);
  const g = c.getContext('2d');
  g.fillStyle = '#f4f2ec';
  g.fillRect(0, 0, 128, 180);
  g.fillStyle = '#333';
  g.font = `bold 14px ${FONT}`;
  g.textAlign = 'center';
  g.fillText('転 出 届', 64, 22);
  g.strokeStyle = 'rgba(60,60,60,0.6)';
  g.lineWidth = 1;
  for (let y = 36; y < 170; y += 14) {
    g.beginPath();
    g.moveTo(10, y);
    g.lineTo(118, y);
    g.stroke();
  }
  g.strokeRect(10, 36, 108, 134);
  g.beginPath();
  g.moveTo(44, 36);
  g.lineTo(44, 170);
  g.stroke();
  g.fillStyle = 'rgba(40,40,40,0.5)';
  for (let y = 44; y < 170; y += 14) {
    const len = 20 + Math.random() * 50;
    g.fillRect(50, y - 3, len, 2);
  }
  return toTex(c);
}

// 顔（頭の球面の前側に貼る。縁は肌色のままにして継ぎ目を目立たせない）
export function faceTexture({ smile = false, eyesOpen = true, skin = '#e3c2a4' } = {}) {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  g.fillStyle = skin;
  g.fillRect(0, 0, 256, 256);
  const soft = (x, y, rx, ry, color) => {
    const grd = g.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry));
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.save();
    g.translate(x, y);
    g.scale(rx / Math.max(rx, ry), ry / Math.max(rx, ry));
    g.translate(-x, -y);
    g.fillStyle = grd;
    g.beginPath();
    g.arc(x, y, Math.max(rx, ry), 0, Math.PI * 2);
    g.fill();
    g.restore();
  };
  // 陰影（眼窩・鼻筋・頬・あご）
  soft(84, 118, 30, 18, 'rgba(150,95,70,0.22)');
  soft(172, 118, 30, 18, 'rgba(150,95,70,0.22)');
  soft(128, 160, 10, 10, 'rgba(140,85,60,0.30)');
  soft(128, 232, 46, 18, 'rgba(150,95,70,0.18)');
  soft(76, 168, 22, 14, smile ? 'rgba(225,120,110,0.32)' : 'rgba(215,130,115,0.14)');
  soft(180, 168, 22, 14, smile ? 'rgba(225,120,110,0.32)' : 'rgba(215,130,115,0.14)');
  soft(128, 128, 18, 40, 'rgba(255,240,225,0.18)');

  // 眉
  g.strokeStyle = '#3b2a20';
  g.lineCap = 'round';
  g.lineWidth = 5;
  for (const sd of [-1, 1]) {
    g.beginPath();
    g.moveTo(128 + sd * 22, 98);
    g.quadraticCurveTo(128 + sd * 42, smile ? 88 : 91, 128 + sd * 62, 97);
    g.stroke();
  }

  // 目
  for (const sd of [-1, 1]) {
    const ex = 128 + sd * 43;
    const ey = 117;
    if (!eyesOpen) {
      g.strokeStyle = '#2a1c16';
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(ex - 15, ey);
      g.quadraticCurveTo(ex, ey + 5, ex + 15, ey);
      g.stroke();
      continue;
    }
    // 白目
    g.fillStyle = '#f3eee8';
    g.beginPath();
    if (smile) {
      // 笑っている形なのに、目は見開いたまま
      g.moveTo(ex - 16, ey + 2);
      g.quadraticCurveTo(ex, ey - 13, ex + 16, ey + 2);
      g.quadraticCurveTo(ex, ey + 4, ex - 16, ey + 2);
    } else {
      g.ellipse(ex, ey, 15, 6.5, 0, 0, Math.PI * 2);
    }
    g.fill();
    // 虹彩
    g.save();
    g.clip();
    g.fillStyle = '#3a2418';
    g.beginPath();
    g.arc(ex, ey - (smile ? 3 : 0), 7, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0d0907';
    g.beginPath();
    g.arc(ex, ey - (smile ? 3 : 0), 3.3, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.fillRect(ex + 1, ey - (smile ? 7 : 4), 2.5, 2.5);
    g.restore();
    // まぶた
    g.strokeStyle = '#21150f';
    g.lineWidth = 3;
    g.beginPath();
    if (smile) {
      g.moveTo(ex - 17, ey + 2);
      g.quadraticCurveTo(ex, ey - 14, ex + 17, ey + 2);
    } else {
      g.moveTo(ex - 16, ey + 1);
      g.quadraticCurveTo(ex, ey - 9, ex + 16, ey);
    }
    g.stroke();
    g.strokeStyle = 'rgba(120,70,50,0.35)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(ex - 13, ey + 5);
    g.quadraticCurveTo(ex, ey + 9, ex + 13, ey + 5);
    g.stroke();
  }

  // 鼻
  g.strokeStyle = 'rgba(140,85,62,0.45)';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(122, 160);
  g.quadraticCurveTo(128, 166, 134, 160);
  g.stroke();
  g.fillStyle = 'rgba(110,60,45,0.35)';
  g.beginPath();
  g.ellipse(121, 161, 3, 1.8, 0, 0, Math.PI * 2);
  g.ellipse(135, 161, 3, 1.8, 0, 0, Math.PI * 2);
  g.fill();

  // 口
  if (smile) {
    g.fillStyle = '#b5655b';
    g.beginPath();
    g.moveTo(98, 186);
    g.quadraticCurveTo(128, 212, 158, 186);
    g.quadraticCurveTo(128, 200, 98, 186);
    g.fill();
    g.strokeStyle = '#6e2e28';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(96, 185);
    g.quadraticCurveTo(128, 204, 160, 185);
    g.stroke();
  } else {
    g.fillStyle = 'rgba(185,105,95,0.7)';
    g.beginPath();
    g.ellipse(128, 193, 16, 4.5, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#7a3a33';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(111, 191);
    g.quadraticCurveTo(128, 194, 145, 191);
    g.stroke();
  }
  return toTex(c);
}

// 名札・IDカード
export function nameTagTexture(dept, name, { id = false } = {}) {
  const c = canvas(128, id ? 160 : 64);
  drawNameTag(c, dept, name, { id });
  const t = toTex(c);
  t.userData = { canvas: c, crisp: true };
  return t;
}

export function drawNameTag(c, dept, name, { id = false } = {}) {
  const g = c.getContext('2d');
  const w = c.width;
  const h = c.height;
  g.fillStyle = '#fbfbf7';
  g.fillRect(0, 0, w, h);
  if (id) {
    g.fillStyle = '#1f4f8a';
    g.fillRect(0, 0, w, 26);
    g.fillStyle = '#fff';
    g.font = `bold 14px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('職員証', w / 2, 13);
    // 写真欄：顔の部分だけ空白
    g.fillStyle = '#ddd';
    g.fillRect(34, 34, 60, 62);
    g.fillStyle = '#9a9a9a';
    g.beginPath();
    g.arc(64, 82, 26, Math.PI, 0);
    g.fill();
    g.fillStyle = '#ddd';
    g.fillRect(50, 44, 28, 26);
    g.fillStyle = '#222';
    g.font = `bold 12px ${FONT}`;
    g.fillText(dept, w / 2, 112);
    g.font = `bold ${name.length > 6 ? 14 : 18}px ${FONT}`;
    g.fillText(name, w / 2, 138);
  } else {
    g.strokeStyle = '#1f4f8a';
    g.lineWidth = 4;
    g.strokeRect(2, 2, w - 4, h - 4);
    g.fillStyle = '#1f4f8a';
    g.font = `bold 13px ${FONT}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(dept, w / 2, 18);
    g.fillStyle = '#111';
    g.font = `bold 22px ${FONT}`;
    g.fillText(name, w / 2, 44);
  }
}

// ブロブ影
export function blobShadowTexture() {
  const c = canvas(64, 64);
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grd.addColorStop(0, 'rgba(0,0,0,0.55)');
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return toTex(c);
}

// 壁掛け時計の文字盤
export function drawClockFace(c, hours, minutes, { bg = '#f5f3ee', rim = '#333' } = {}) {
  const g = c.getContext('2d');
  const s = c.width;
  const r = s / 2;
  g.clearRect(0, 0, s, s);
  g.fillStyle = rim;
  g.beginPath();
  g.arc(r, r, r - 1, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = bg;
  g.beginPath();
  g.arc(r, r, r * 0.9, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#222';
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const big = i % 5 === 0;
    g.lineWidth = big ? s * 0.025 : s * 0.008;
    const r1 = r * (big ? 0.72 : 0.8);
    g.beginPath();
    g.moveTo(r + Math.sin(a) * r1, r - Math.cos(a) * r1);
    g.lineTo(r + Math.sin(a) * r * 0.86, r - Math.cos(a) * r * 0.86);
    g.stroke();
  }
  const ha = ((hours % 12) + minutes / 60) / 12 * Math.PI * 2;
  const ma = (minutes / 60) * Math.PI * 2;
  g.lineCap = 'round';
  g.lineWidth = s * 0.05;
  g.beginPath();
  g.moveTo(r, r);
  g.lineTo(r + Math.sin(ha) * r * 0.45, r - Math.cos(ha) * r * 0.45);
  g.stroke();
  g.lineWidth = s * 0.03;
  g.beginPath();
  g.moveTo(r, r);
  g.lineTo(r + Math.sin(ma) * r * 0.7, r - Math.cos(ma) * r * 0.7);
  g.stroke();
  g.fillStyle = '#a22';
  g.beginPath();
  g.arc(r, r, s * 0.03, 0, Math.PI * 2);
  g.fill();
}

export function makeCanvas(w, h) {
  return canvas(w, h);
}
export { toTex };

// 中央の案内板（names: {1:'総合案内',...}）
export function drawDirectory(c, names) {
  const g = c.getContext('2d');
  const w = c.width, h = c.height;
  g.fillStyle = '#1f4f8a';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(255,255,255,0.3)';
  g.lineWidth = 8;
  g.strokeRect(4, 4, w - 8, h - 8);
  g.fillStyle = '#fff';
  g.font = `bold 34px ${FONT}`;
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText('窓口のご案内  FLOOR GUIDE', 30, 38);
  g.fillRect(24, 64, w - 48, 3);
  const arrows = { 1: '↘', 2: '↖', 3: '↑', 4: '→' };
  [1, 2, 3, 4].forEach((n, i) => {
    const x = 40 + (i % 2) * 490;
    const y = 120 + Math.floor(i / 2) * 82;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(x + 28, y, 28, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#1f4f8a';
    g.font = `bold 38px ${FONT}`;
    g.textAlign = 'center';
    g.fillText(String(n), x + 28, y + 2);
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.font = `bold 48px ${FONT}`;
    g.fillText(names[n], x + 76, y + 2);
    g.font = `bold 40px ${FONT}`;
    g.fillText(arrows[n], x + 400, y + 2);
  });
}
