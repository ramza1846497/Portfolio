// HUD・字幕・書類ビューア・結果画面
import { drawClockFace } from './textures.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

export class UI {
  constructor() {
    this.subs = $('subtitles');
    this.promptEl = $('prompt');
    this.clockCanvas = $('hud-clock');
    this.timeEl = $('hud-time');
    this.docs = [];
    this.docIndex = 0;
    this.onDocsToggle = null;
    this.lastClockKey = '';
    $('doc-close').addEventListener('click', () => this.closeDocs());
    $('doc-prev').addEventListener('click', () => this.showDoc(this.docIndex - 1));
    $('doc-next').addEventListener('click', () => this.showDoc(this.docIndex + 1));
    $('docs-list').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-i]');
      if (li) this.openDocs(+li.dataset.i);
    });
  }

  reset() {
    this.subs.innerHTML = '';
    this.setTicket(null);
    this.setDocs([]);
    this.setObjective('');
    this.prompt('');
    this.closeDocs();
    this.setStatus([]);
    this.lastClockKey = '';
  }

  setTicket(n) {
    $('ticket-no').textContent = n == null ? 'なし' : `${String(n).padStart(3, '0')} 番`;
  }

  setDocs(docs) {
    this.docs = docs;
    const ul = $('docs-list');
    if (!docs.length) {
      ul.innerHTML = '<li class="empty">（なし）</li>';
      return;
    }
    ul.innerHTML = docs.map((d, i) => `<li data-i="${i}">${esc(d.title)}</li>`).join('');
  }

  setObjective(text) {
    $('objective').textContent = text ? `▷ ${text}` : '';
    $('objective').style.display = text ? '' : 'none';
  }

  setStatus(tags) {
    $('status-tags').innerHTML = tags.map((t) => `<span>${esc(t)}</span>`).join('');
  }

  prompt(text, warn = false) {
    if (text) this.promptEl.textContent = text;
    this.promptEl.classList.toggle('warn', warn);
    this.promptEl.classList.toggle('show', !!text);
  }

  // kind: pa / staff / stalker / sys
  say(text, kind = 'sys', duration = 4, speaker = '') {
    const div = document.createElement('div');
    div.className = `line ${kind}`;
    div.textContent = speaker ? `${speaker}「${text}」` : text;
    this.subs.appendChild(div);
    while (this.subs.children.length > 3) this.subs.firstChild.remove();
    setTimeout(() => {
      div.style.transition = 'opacity 0.5s';
      div.style.opacity = '0';
      setTimeout(() => div.remove(), 500);
    }, duration * 1000);
  }

  clearSubs() {
    this.subs.innerHTML = '';
  }

  drawClock(h, m, late) {
    const key = `${h}:${Math.floor(m)}`;
    if (key === this.lastClockKey) return;
    this.lastClockKey = key;
    drawClockFace(this.clockCanvas, h, m, { bg: '#d9d1bf', rim: '#120c0a' });
    this.timeEl.textContent = `${h}:${String(Math.floor(m)).padStart(2, '0')}`;
    this.timeEl.classList.toggle('late', !!late);
  }

  get docsOpen() {
    return !$('doc-viewer').classList.contains('hidden');
  }

  toggleDocs() {
    if (this.docsOpen) this.closeDocs();
    else this.openDocs(this.docs.length - 1);
  }

  openDocs(i) {
    if (!this.docs.length) {
      this.say('書類を何も持っていない。', 'sys', 2);
      return;
    }
    $('doc-viewer').classList.remove('hidden');
    this.showDoc(i);
    if (this.onDocsToggle) this.onDocsToggle(true);
  }

  closeDocs() {
    if (!this.docsOpen) return;
    $('doc-viewer').classList.add('hidden');
    if (this.onDocsToggle) this.onDocsToggle(false);
  }

  showDoc(i) {
    if (!this.docs.length) return;
    i = (i + this.docs.length) % this.docs.length;
    this.docIndex = i;
    const d = this.docs[i];
    const rows = d.fields
      .map(([k, v, cls]) => `<tr><td class="k">${esc(k)}</td><td class="${cls || ''}">${v === '' ? '&nbsp;' : esc(v)}</td></tr>`)
      .join('');
    $('doc-paper').innerHTML = `<h3>${esc(d.title)}</h3><table>${rows}</table>${d.stamp ? `<div style="text-align:right"><span class="stamp">${esc(d.stamp)}</span></div>` : ''}<div class="foot">${esc(d.foot || '')}</div>`;
    $('doc-page').textContent = `${i + 1} / ${this.docs.length}`;
  }

  showResult(kind, title, text) {
    const r = $('result');
    r.classList.remove('hidden', 'over', 'clear');
    r.classList.add(kind);
    $('result-title').textContent = title;
    $('result-text').textContent = text;
  }

  hideResult() {
    $('result').classList.add('hidden');
  }

  fade(v, ms = 600) {
    const f = $('fade');
    f.style.transition = `opacity ${ms}ms`;
    f.style.opacity = String(v);
  }

  setVignette(alert) {
    $('vignette').classList.toggle('alert', alert);
  }
}
