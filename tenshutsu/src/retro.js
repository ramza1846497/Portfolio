// PS1風の画づくり：低解像度レンダリング＋頂点スナップ＋ニアレスト補間＋ディザ減色＋VHSノイズ
import * as THREE from 'three';

export const RETRO_HEIGHT = 240; // 内部解像度（縦）

const snapUniform = { value: new THREE.Vector2(160, 120) };

// 頂点を粗い画面グリッドに吸着させ、PS1特有の「ガタつき」を出す
function patchMaterial(m) {
  if (!m || m.userData.retro || m.isShaderMaterial) return;
  m.userData.retro = true;
  const prev = m.onBeforeCompile;
  m.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.uniforms.uSnap = snapUniform;
    sh.vertexShader = 'uniform vec2 uSnap;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (gl_Position.w > 0.0) {
        vec2 ndc = gl_Position.xy / gl_Position.w;
        ndc = floor(ndc * uSnap + 0.5) / uSnap;
        gl_Position.xy = ndc * gl_Position.w;
      }`,
    );
  };
  m.needsUpdate = true;
  // テクスチャはニアレスト補間でドット感を出す
  for (const k of ['map', 'emissiveMap']) {
    const t = m[k];
    if (t && !t.userData.retro) {
      t.userData.retro = true;
      // 文字の入ったテクスチャ（案内板・名札・時計など）は読めるように滑らかに補間する
      if (t.userData.crisp) {
        t.magFilter = THREE.LinearFilter;
        t.minFilter = THREE.LinearMipmapLinearFilter;
        t.anisotropy = 4;
        t.needsUpdate = true;
        continue;
      }
      t.magFilter = THREE.NearestFilter;
      t.minFilter = THREE.NearestMipmapNearestFilter;
      t.anisotropy = 1;
      t.needsUpdate = true;
    }
  }
}

export function retroify(root) {
  const textMeshes = [];
  root.traverse((o) => {
    if (o.isLight) o.layers.enable(TEXT_LAYER);
    if (!o.material || o.userData.textClone) return;
    (Array.isArray(o.material) ? o.material : [o.material]).forEach(patchMaterial);
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    if (o.isMesh && ms.some((m) => m.map && m.map.userData.crisp) && !o.userData.hasTextClone) textMeshes.push(o);
  });
  textMeshes.forEach(addTextClone);
}

// ---- 文字の入った面（案内板・名札・時計など）だけは高解像度で描く ----
// 低解像度で描いた深度と比べて、手前に何かあるところは描かない
export const TEXT_LAYER = 1;
const textUniforms = {
  uSceneDepth: { value: null },
  uFullRes: { value: new THREE.Vector2(1, 1) },
  uNear: { value: 0.05 },
  uFar: { value: 100 },
};
function makeTextMat(src) {
  // 同じ種類の材質を複製するので、照明の当たり方は元と同じになる
  const m = src.clone();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uSnap = snapUniform;
    Object.assign(sh.uniforms, textUniforms);
    sh.vertexShader = 'uniform vec2 uSnap;\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>
      if (gl_Position.w > 0.0) {
        vec2 ndc = gl_Position.xy / gl_Position.w;
        ndc = floor(ndc * uSnap + 0.5) / uSnap;
        gl_Position.xy = ndc * gl_Position.w;
      }`,
    );
    sh.fragmentShader = 'uniform sampler2D uSceneDepth;\nuniform vec2 uFullRes;\nuniform float uNear;\nuniform float uFar;\n'
      + 'float lin(float d) { return (uNear * uFar) / (uFar - d * (uFar - uNear)); }\n'
      + sh.fragmentShader.replace('void main() {', `void main() {
        float sd = lin(texture2D(uSceneDepth, gl_FragCoord.xy / uFullRes).r);
        float fd = lin(gl_FragCoord.z);
        if (fd > sd + 0.08 + fd * 0.02) discard;`);
  };
  return m;
}

function addTextClone(o) {
  o.userData.hasTextClone = true;
  const mat = Array.isArray(o.material) ? o.material.map(makeTextMat) : makeTextMat(o.material);
  const c = new THREE.Mesh(o.geometry, mat);
  c.userData.textClone = true;
  c.userData.srcMesh = o;
  c.layers.set(TEXT_LAYER);
  c.renderOrder = o.renderOrder;
  c.frustumCulled = o.frustumCulled;
  o.add(c);
}

const POST_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const POST_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uRes;
uniform sampler2D tText;
uniform float uTime;
uniform float uRed;
uniform float uNoise;
uniform float uFade;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec2 uv = vUv;
  float line = floor(uv.y * uRes.y);
  // VHSの横揺れ：全体の微小なゆらぎ＋ときどき走るノイズ帯
  float band = step(0.985, hash(vec2(floor(uTime * 6.0), floor(line / 6.0))));
  float roll = fract(uTime * 0.07);
  float tear = smoothstep(0.02, 0.0, abs(uv.y - roll)) * 0.006;
  uv.x += sin(line * 0.9 + uTime * 23.0) * 0.0005 * (1.0 + uNoise * 3.0) + band * 0.006 * (hash(vec2(line, uTime)) - 0.5) + tear;

  // 色ずれ
  float ca = (1.2 + uNoise * 2.5) / uRes.x;
  vec3 c;
  c.r = texture2D(tDiffuse, uv + vec2(ca, 0.0)).r;
  c.g = texture2D(tDiffuse, uv).g;
  c.b = texture2D(tDiffuse, uv - vec2(ca, 0.0)).b;
  // 文字の面は高解像度のものを重ねる
  vec4 tx = texture2D(tText, uv);
  c = mix(c, tx.rgb, tx.a);
  c = pow(max(c, 0.0), vec3(1.0 / 2.2));

  // 色調：彩度を強め、暗部は青緑へ、明部はオレンジへ寄せる
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, 1.45);
  c = (c - 0.5) * 1.3 + 0.5 - 0.03;
  c += vec3(-0.015, 0.018, 0.028) * (1.0 - l) * (1.0 - l);
  c += vec3(0.07, 0.025, -0.04) * l * l;
  // 追跡中は画面が赤く焼ける
  c = mix(c, vec3(l * 1.5 + 0.06, l * 0.35, l * 0.3), uRed * 0.55);

  // ビネット
  vec2 d = vUv - 0.5;
  c *= 1.0 - dot(d, d) * 1.25;

  // フィルムの粒子とVHSノイズ帯
  vec2 px = floor(vUv * uRes);
  float g = hash(px + fract(uTime * 13.0) * 100.0);
  c += (g - 0.5) * (0.05 + uNoise * 0.25);
  c += band * 0.08 * hash(px.yx + uTime);

  // 4x4ディザで減色（PS1らしい階調の粗さ）
  float levels = 18.0;
  c = floor(c * levels + bayer4(px)) / levels;

  // 走査線
  c *= 0.93 + 0.07 * mod(px.y, 2.0);

  c *= 1.0 - uFade;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

export class RetroPipeline {
  constructor(renderer) {
    this.renderer = renderer;
    this.rt = new THREE.WebGLRenderTarget(4, 4, {
      minFilter: THREE.NearestFilter,
      magFilter: THREE.NearestFilter,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
    });
    this.rt.depthTexture = new THREE.DepthTexture(4, 4);
    // 文字の面だけを描く高解像度ターゲット（透明な部分は低解像度の画がそのまま見える）
    this.textRt = new THREE.WebGLRenderTarget(4, 4, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: true,
    });
    textUniforms.uSceneDepth.value = this.rt.depthTexture;
    this.uniforms = {
      tDiffuse: { value: this.rt.texture },
      tText: { value: this.textRt.texture },
      uRes: { value: new THREE.Vector2(4, 4) },
      uTime: { value: 0 },
      uRed: { value: 0 },
      uNoise: { value: 0 },
      uFade: { value: 0 },
    };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: this.uniforms, vertexShader: POST_VERT, fragmentShader: POST_FRAG, depthTest: false, depthWrite: false }));
    this.quad.frustumCulled = false;
    this.postScene = new THREE.Scene();
    this.postScene.add(this.quad);
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(w, h) {
    const rh = RETRO_HEIGHT;
    const rw = Math.max(1, Math.round((rh * w) / h));
    this.rt.setSize(rw, rh);
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    const fw = Math.round(w * pr), fh = Math.round(h * pr);
    this.textRt.setSize(fw, fh);
    textUniforms.uFullRes.value.set(fw, fh);
    this.uniforms.uRes.value.set(rw, rh);
    // 頂点スナップのグリッドは内部解像度の半分
    snapUniform.value.set(rw / 2, rh / 2);
  }

  render(scene, camera, t) {
    this.uniforms.uTime.value = t;
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    // 文字の面だけ高解像度で描き直す
    textUniforms.uNear.value = camera.near;
    textUniforms.uFar.value = camera.far;
    const bg = scene.background, mask = camera.layers.mask;
    scene.background = null;
    camera.layers.set(TEXT_LAYER);
    r.setRenderTarget(this.textRt);
    r.setClearColor(0x000000, 0);
    r.clear();
    r.render(scene, camera);
    camera.layers.mask = mask;
    scene.background = bg;
    r.setRenderTarget(null);
    r.render(this.postScene, this.postCam);
  }
}
