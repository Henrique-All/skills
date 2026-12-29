/**
 * bridge.js — script injetado nos previews: apontar elementos, desenhar pinos sobre o
 * design, repassar atalhos e preservar a rolagem entre recargas.
 *
 * O preview roda num iframe isolado (sandbox, origem opaca). A conversa com o Studio é só
 * por postMessage; o Studio confere a janela de origem antes de aceitar.
 */

'use strict';

// Sem origem própria, localStorage/sessionStorage lançam erro. Uma versão em memória evita quebrar o protótipo.
const STORAGE_SHIM = `<script data-ds-studio>
(function(){['localStorage','sessionStorage'].forEach(function(k){try{window[k]}catch(e){var m=new Map();
Object.defineProperty(window,k,{configurable:true,value:{getItem:function(i){return m.has(String(i))?m.get(String(i)):null},setItem:function(i,v){m.set(String(i),String(v))},removeItem:function(i){m.delete(String(i))},clear:function(){m.clear()},key:function(i){return Array.from(m.keys())[i]||null},get length(){return m.size}}})}})})();
</script>`;

/* eslint-disable no-undef */
function bridgeMain(embedded) {
  const PIN = '#ff6b4a';
  const send = (type, payload) => window.parent.postMessage({ type, payload }, '*');
  let picking = false;
  let hovered = null;
  let pins = [];

  const layer = document.createElement('div');
  layer.setAttribute('data-ds-studio', '');
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646;margin:0;padding:0;border:0;';
  const box = document.createElement('div');
  box.style.cssText = `position:absolute;display:none;border:2px solid ${PIN};border-radius:3px;box-sizing:border-box;`;
  const tag = document.createElement('div');
  tag.style.cssText = `position:absolute;left:-2px;background:${PIN};color:#1a0d08;font:600 12px/1 system-ui,sans-serif;padding:5px 8px;border-radius:3px;white-space:nowrap;`;
  box.appendChild(tag);
  layer.appendChild(box);
  const mount = () => { if (!layer.isConnected && document.body) document.body.appendChild(layer); };

  const isOurs = (el) => !!(el && el.closest && el.closest('[data-ds-studio]'));

  // Caminho estável dentro da seção: sobrevive a mudanças em outras partes da página.
  function selectorFor(el) {
    const section = el.closest('[data-section]');
    const root = section || document.body;
    const parts = [];
    for (let n = el; n && n !== root; n = n.parentElement) {
      const same = [...n.parentElement.children].filter((c) => c.tagName === n.tagName);
      parts.unshift(n.tagName.toLowerCase() + (same.length > 1 ? `:nth-of-type(${same.indexOf(n) + 1})` : ''));
    }
    const base = section ? `[data-section="${CSS.escape(section.getAttribute('data-section'))}"]` : 'body';
    return [base, ...parts].join(' > ');
  }

  function describe(el) {
    const section = el.closest('[data-section]');
    const text = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60);
    return {
      section: section ? section.getAttribute('data-section') : 'página',
      elementLabel: el.getAttribute('data-label') || (text ? `${el.tagName.toLowerCase()} “${text}”` : el.tagName.toLowerCase()),
      selector: selectorFor(el)
    };
  }

  function drawBox(el) {
    if (!el) { box.style.display = 'none'; return; }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { display: 'block', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    tag.textContent = describe(el).elementLabel.slice(0, 48);
    tag.style.top = r.top > 28 ? '-26px' : '2px';
  }

  function drawPins() {
    for (const p of pins) {
      let el = null;
      try { el = p.selector ? document.querySelector(p.selector) : null; } catch { /* seletor inválido */ }
      const r = el && el.getBoundingClientRect();
      if (!r || (!r.width && !r.height)) { p.node.style.display = 'none'; continue; }
      p.node.style.display = 'flex';
      const x = Math.min(Math.max(r.left + r.width * (p.xPct / 100), 0), window.innerWidth - 28);
      // A ponta do balão (canto inferior esquerdo) marca o ponto clicado, sem cobrir o elemento.
      p.node.style.transform = `translate(${x}px, ${r.top + r.height * (p.yPct / 100) - 28}px)`;
    }
  }

  function setPins(list) {
    pins.forEach((p) => p.node.remove());
    pins = (Array.isArray(list) ? list : []).map((p) => {
      const node = document.createElement('button');
      node.type = 'button';
      node.textContent = String(p.number);
      node.setAttribute('aria-label', `Pino ${p.number}`);
      node.style.cssText = `position:absolute;left:0;top:0;width:28px;height:28px;min-height:0;padding:0;margin:0;align-items:center;justify-content:center;pointer-events:auto;cursor:pointer;border:2px solid #fff;border-radius:14px 14px 14px 3px;background:${PIN};color:#1a0d08;font:700 13px/1 system-ui,sans-serif;box-shadow:0 2px 6px rgba(0,0,0,.35);`;
      node.addEventListener('click', (ev) => { ev.preventDefault(); ev.stopPropagation(); send('ds:pinClicked', { id: p.id }); });
      layer.appendChild(node);
      return { ...p, node };
    });
    drawPins();
  }

  window.addEventListener('message', (ev) => {
    if (ev.source !== window.parent || !ev.data || typeof ev.data !== 'object') return;
    const { type, payload } = ev.data;
    if (type === 'ds:pick') {
      picking = Boolean(payload);
      document.documentElement.style.cursor = picking ? 'crosshair' : '';
      if (!picking) drawBox(null);
    } else if (type === 'ds:pins') {
      setPins(payload);
    } else if (type === 'ds:scroll') {
      window.scrollTo({ top: Number(payload) || 0, behavior: 'instant' });
    }
  });

  document.addEventListener('mousemove', (ev) => {
    if (!picking) return;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    hovered = !el || isOurs(el) || el === document.body || el === document.documentElement ? null : el;
    drawBox(hovered);
  }, true);

  // Enquanto aponta, nenhum clique chega ao protótipo.
  for (const type of ['pointerdown', 'mousedown', 'mouseup', 'pointerup']) {
    document.addEventListener(type, (ev) => { if (picking && !isOurs(ev.target)) { ev.preventDefault(); ev.stopPropagation(); } }, true);
  }
  document.addEventListener('click', (ev) => {
    if (!picking || isOurs(ev.target)) return;
    ev.preventDefault();
    ev.stopPropagation();
    const el = ev.target instanceof Element ? ev.target : hovered;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const pct = (n, size) => Math.round(Math.min(Math.max(size ? (n / size) * 100 : 50, 0), 100) * 10) / 10;
    send('ds:picked', { ...describe(el), xPct: pct(ev.clientX - r.left, r.width), yPct: pct(ev.clientY - r.top, r.height) });
  }, true);

  document.addEventListener('keydown', (ev) => {
    const typing = ev.target instanceof Element && ev.target.closest('input, textarea, select, [contenteditable]');
    if (ev.key === 'Escape' && picking) { send('ds:key', 'Escape'); return; }
    if (!typing && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === 'c') send('ds:key', 'c');
  });

  window.addEventListener('scroll', () => { if (!embedded) send('ds:scrolled', window.scrollY); }, { passive: true });
  // O protótipo pode animar, abrir gavetas ou filtrar listas: o pino acompanha o elemento.
  const follow = () => { mount(); if (pins.length) drawPins(); if (picking && hovered && hovered.isConnected) drawBox(hovered); requestAnimationFrame(follow); };
  follow();
  send('ds:ready');
}

// Página do Mix: cada seção vive no próprio iframe; esta página só repassa mensagens e ajusta alturas.
function mixMain() {
  const frames = [...document.querySelectorAll('iframe')];
  window.addEventListener('message', (ev) => {
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.source === window.parent && window.parent !== window) {
      const { type, payload } = ev.data;
      if (type === 'ds:scroll') { window.scrollTo({ top: Number(payload) || 0, behavior: 'instant' }); return; }
      for (const f of frames) {
        f.contentWindow.postMessage(type === 'ds:pins' ? { type, payload: payload.filter((p) => p.section === f.dataset.mixSection) } : ev.data, '*');
      }
      return;
    }
    const frame = frames.find((f) => f.contentWindow === ev.source);
    if (!frame) return;
    if (ev.data.type === 'ds:height') { frame.style.height = `${Math.min(Math.max(Number(ev.data.payload) || 0, 1), 20000)}px`; return; }
    if (window.parent !== window) window.parent.postMessage(ev.data, '*');
  });
  window.addEventListener('scroll', () => window.parent.postMessage({ type: 'ds:scrolled', payload: window.scrollY }, '*'), { passive: true });
}

// Dentro de um iframe do Mix: deixa visível só a seção escolhida e informa a altura dela.
function isolateMain(sectionId) {
  const run = () => {
    const target = [...document.querySelectorAll('[data-section]')].find((el) => el.getAttribute('data-section') === sectionId);
    if (!target) return;
    for (let n = target; n && n !== document.body; n = n.parentElement) {
      for (const sib of n.parentElement.children) {
        if (sib !== n && !/^(SCRIPT|STYLE|LINK|TEMPLATE)$/.test(sib.tagName) && !sib.hasAttribute('data-ds-studio')) sib.style.setProperty('display', 'none', 'important');
      }
      if (n !== target) { n.style.setProperty('padding', '0', 'important'); n.style.setProperty('margin', '0', 'important'); n.style.setProperty('display', 'block', 'important'); n.style.setProperty('min-height', '0', 'important'); n.style.setProperty('height', 'auto', 'important'); n.style.setProperty('max-width', 'none', 'important'); }
    }
    document.documentElement.style.overflow = 'hidden';
    let last = 0;
    const report = () => {
      const h = Math.ceil(target.getBoundingClientRect().height);
      if (h && h !== last) { last = h; window.parent.postMessage({ type: 'ds:height', payload: h }, '*'); }
    };
    new ResizeObserver(report).observe(target);
    report();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
}
/* eslint-enable no-undef */

const inline = (fn, ...args) => `<script data-ds-studio>(${fn.toString()})(${args.map((a) => JSON.stringify(a).replace(/</g, '\\u003c')).join(',')});</script>`;

module.exports = {
  STORAGE_SHIM,
  bridgeScript: (embedded = false) => inline(bridgeMain, embedded),
  mixScript: () => inline(mixMain),
  isolateScript: (sectionId) => inline(isolateMain, sectionId)
};
