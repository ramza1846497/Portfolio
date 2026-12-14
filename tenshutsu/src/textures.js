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

// 床：長尺シート風のタイル
export function floorTexture(rx, ry) {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  const cols = ['#bdb8aa', '#c4bfb2', '#b7b2a4', '#c1bcae'];
  for (let y = 0; y < 2; y++)
    for (let x = 0; x < 2; x++) {
      g.fillStyle = cols[(x + y * 2) % 4];
      g.fillRect(x * 128, y * 128, 128, 128);
    }
  noise(g, 256, 256, 2500, 0.08);
  // 斑点
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(90,85,75,${Math.random() * 0.25})`;
    g.fillRect(Math.random() * 256, Math.random() * 256, 1.5, 1.5);
  }
  g.strokeStyle = 'rgba(70,65,60,0.35)';
  g.lineWidth = 2;
  g.strokeRect(0, 0, 128, 128);
  g.strokeRect(128, 0, 128, 128);
  g.strokeRect(0, 128, 128, 128);
  g.strokeRect(128, 128, 128, 128);
  return toTex(c, rx, ry);
}

// 壁：オフホワイトに巾木
export function wallTexture(rx, ry) {
  const c = canvas(128, 256);
  const g = c.getContext('2d');
  g.fillStyle = '#d9d6cc';
  g.fillRect(0, 0, 128, 256);
  noise(g, 128, 256, 900, 0.05);
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, 'rgba(0,0,0,0.06)');
  grd.addColorStop(0.8, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 256);
  g.fillStyle = '#5b5852';
  g.fillRect(0, 244, 128, 12); // 巾木
  return toTex(c, rx, ry);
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

// 窓（外は真っ暗）
export function windowTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#05070a';
  g.fillRect(0, 0, 128, 128);
  const grd = g.createLinearGradient(0, 0, 128, 128);
  grd.addColorStop(0, 'rgba(120,140,160,0.10)');
  grd.addColorStop(0.5, 'rgba(120,140,160,0.0)');
  grd.addColorStop(1, 'rgba(120,140,160,0.06)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#6f7378';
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
  t.userData = { canvas: c };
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
  t.userData = { canvas: c };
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

// 普通の職員の顔
export function faceTexture({ smile = false, eyesOpen = true, skin = '#e3c3a5' } = {}) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = skin;
  g.beginPath();
  g.ellipse(64, 66, 58, 62, 0, 0, Math.PI * 2);
  g.fill();
  // 眉
  g.strokeStyle = '#3a2a20';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(32, 46);
  g.lineTo(52, 44);
  g.moveTo(76, 44);
  g.lineTo(96, 46);
  g.stroke();
  // 目
  g.fillStyle = '#1b1410';
  if (eyesOpen) {
    if (smile) {
      // 細めた笑顔の目……だが黒目は開いたまま
      g.lineWidth = 3;
      g.beginPath();
      g.arc(42, 62, 9, Math.PI * 1.1, Math.PI * 1.9);
      g.arc(86, 62, 9, Math.PI * 1.1, Math.PI * 1.9);
      g.stroke();
      g.beginPath();
      g.arc(42, 60, 4.5, 0, Math.PI * 2);
      g.arc(86, 60, 4.5, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.fillRect(41, 57, 2, 2);
      g.fillRect(85, 57, 2, 2);
    } else {
      g.fillRect(36, 58, 12, 5);
      g.fillRect(80, 58, 12, 5);
    }
  } else {
    g.fillRect(36, 61, 12, 2);
    g.fillRect(80, 61, 12, 2);
  }
  // 鼻
  g.strokeStyle = 'rgba(150,100,80,0.35)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(62, 72);
  g.lineTo(60, 80);
  g.lineTo(65, 81);
  g.stroke();
  // 口
  g.strokeStyle = '#7a3f36';
  g.lineWidth = 3;
  g.beginPath();
  if (smile) {
    g.arc(64, 86, 16, Math.PI * 0.15, Math.PI * 0.85);
  } else {
    g.moveTo(54, 96);
    g.lineTo(74, 96);
  }
  g.stroke();
  if (smile) {
    g.fillStyle = 'rgba(220,120,110,0.25)';
    g.beginPath();
    g.arc(30, 82, 9, 0, Math.PI * 2);
    g.arc(98, 82, 9, 0, Math.PI * 2);
    g.fill();
  }
  return toTex(c);
}

// 名札・IDカード
export function nameTagTexture(dept, name, { id = false } = {}) {
  const c = canvas(128, id ? 160 : 64);
  drawNameTag(c, dept, name, { id });
  const t = toTex(c);
  t.userData = { canvas: c };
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
