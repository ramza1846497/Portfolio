// 担当の者用のナビグリッドとA*
import { BOUNDS } from './floor.js';

export class NavGrid {
  constructor(colliders, cell = 0.5, inflate = 0.32) {
    this.cell = cell;
    this.w = Math.round((BOUNDS.maxX - BOUNDS.minX) / cell);
    this.h = Math.round((BOUNDS.maxZ - BOUNDS.minZ) / cell);
    this.blocked = new Uint8Array(this.w * this.h);
    for (let j = 0; j < this.h; j++)
      for (let i = 0; i < this.w; i++) {
        const x = BOUNDS.minX + (i + 0.5) * cell;
        const z = BOUNDS.minZ + (j + 0.5) * cell;
        let b = x < BOUNDS.minX + inflate || x > BOUNDS.maxX - inflate || z < BOUNDS.minZ + inflate || z > BOUNDS.maxZ - inflate;
        if (!b)
          for (const c of colliders) {
            if (c.maxY < 0.3) continue;
            if (x > c.minX - inflate && x < c.maxX + inflate && z > c.minZ - inflate && z < c.maxZ + inflate) {
              b = true;
              break;
            }
          }
        this.blocked[j * this.w + i] = b ? 1 : 0;
      }
    this.walkable = [];
    for (let k = 0; k < this.blocked.length; k++) if (!this.blocked[k]) this.walkable.push(k);
  }

  toCell(x, z) {
    const i = Math.max(0, Math.min(this.w - 1, Math.floor((x - BOUNDS.minX) / this.cell)));
    const j = Math.max(0, Math.min(this.h - 1, Math.floor((z - BOUNDS.minZ) / this.cell)));
    return [i, j];
  }

  center(i, j) {
    return [BOUNDS.minX + (i + 0.5) * this.cell, BOUNDS.minZ + (j + 0.5) * this.cell];
  }

  isFree(i, j) {
    return i >= 0 && j >= 0 && i < this.w && j < this.h && !this.blocked[j * this.w + i];
  }

  // 近くの通行可能セル
  nearestFree(i, j) {
    if (this.isFree(i, j)) return [i, j];
    for (let r = 1; r < 8; r++)
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          if (this.isFree(i + di, j + dj)) return [i + di, j + dj];
        }
    return [i, j];
  }

  randomPoint(filter) {
    for (let tries = 0; tries < 40; tries++) {
      const k = this.walkable[Math.floor(Math.random() * this.walkable.length)];
      const [x, z] = this.center(k % this.w, Math.floor(k / this.w));
      if (!filter || filter(x, z)) return [x, z];
    }
    const k = this.walkable[Math.floor(Math.random() * this.walkable.length)];
    return this.center(k % this.w, Math.floor(k / this.w));
  }

  // 2点間を直進できるか（グリッド上でサンプリング）
  lineFree(x0, z0, x1, z1) {
    const d = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.ceil(d / (this.cell * 0.5));
    for (let s = 0; s <= n; s++) {
      const t = s / Math.max(n, 1);
      const [i, j] = this.toCell(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t);
      if (!this.isFree(i, j)) return false;
    }
    return true;
  }

  findPath(x0, z0, x1, z1) {
    const [si, sj] = this.nearestFree(...this.toCell(x0, z0));
    const [gi, gj] = this.nearestFree(...this.toCell(x1, z1));
    const W = this.w;
    const start = sj * W + si;
    const goal = gj * W + gi;
    const N = this.w * this.h;
    const g = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = [];
    const push = (k, f) => {
      heap.push([f, k]);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (heap[p][0] <= heap[c][0]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = c * 2 + 1, r = l + 1;
          let m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]];
          c = m;
        }
      }
      return top[1];
    };
    const hfn = (k) => {
      const dx = Math.abs((k % W) - gi), dz = Math.abs(Math.floor(k / W) - gj);
      return Math.max(dx, dz) + 0.414 * Math.min(dx, dz);
    };
    g[start] = 0;
    push(start, hfn(start));
    let found = false;
    let iter = 0;
    while (heap.length && iter++ < 6000) {
      const k = pop();
      if (closed[k]) continue;
      closed[k] = 1;
      if (k === goal) {
        found = true;
        break;
      }
      const ci = k % W, cj = Math.floor(k / W);
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          if (!di && !dj) continue;
          const ni = ci + di, nj = cj + dj;
          if (!this.isFree(ni, nj)) continue;
          if (di && dj && (!this.isFree(ci + di, cj) || !this.isFree(ci, cj + dj))) continue;
          const nk = nj * W + ni;
          if (closed[nk]) continue;
          const ng = g[k] + (di && dj ? 1.414 : 1);
          if (ng < g[nk]) {
            g[nk] = ng;
            came[nk] = k;
            push(nk, ng + hfn(nk));
          }
        }
    }
    if (!found) return null;
    const cells = [];
    for (let k = goal; k !== -1; k = came[k]) cells.push(k);
    cells.reverse();
    let pts = cells.map((k) => this.center(k % W, Math.floor(k / W)));
    pts[pts.length - 1] = [x1, z1];
    // 経路の間引き（直進できる点まで飛ばす）
    const out = [];
    let cur = [x0, z0];
    let idx = 0;
    while (idx < pts.length) {
      let far = idx;
      for (let k = pts.length - 1; k > idx; k--) {
        if (this.lineFree(cur[0], cur[1], pts[k][0], pts[k][1])) {
          far = k;
          break;
        }
      }
      out.push(pts[far]);
      cur = pts[far];
      idx = far + 1;
    }
    return out;
  }
}
