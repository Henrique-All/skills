#!/usr/bin/env node
/**
 * design-studio/scripts/lib/studio-core.js
 * Motor determinístico (0 dependências) do Design Studio Co-Pilot:
 *  - Gerenciamento de estado (.design/state.json) e feedback compacto (.design/feedback.json)
 *  - 3 direções visuais iniciais reais (A / B / C) com Dual-Theme (Light + Dark)
 *  - Mixer de seções A/B/C, histórico de versões (v1, v2, v3...) e pinos estilo Figma
 *  - Exportadores: DESIGN_SYSTEM.md, tokens.json, tokens.css (CSS Vars + Tailwind v4 @theme) e approved-prototype.html
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FONT_PAIRINGS = {
  'inter-jakarta': {
    id: 'inter-jakarta',
    label: 'Plus Jakarta Sans + Inter (SaaS Moderno)',
    heading: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
    body: '"Inter", system-ui, -apple-system, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
  },
  'geist-mono': {
    id: 'geist-mono',
    label: 'Geist + JetBrains Mono (Técnico / DevTools)',
    heading: '"Geist", "Inter", system-ui, sans-serif',
    body: '"Inter", system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, monospace'
  },
  'serif-inter': {
    id: 'serif-inter',
    label: 'Instrument Serif + Inter (Editorial Premium)',
    heading: '"Instrument Serif", Georgia, "Times New Roman", serif',
    body: '"Inter", system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, monospace'
  },
  'bricolage-dm': {
    id: 'bricolage-dm',
    label: 'Bricolage Grotesque + DM Sans (Craft / Criativo)',
    heading: '"Bricolage Grotesque", system-ui, sans-serif',
    body: '"DM Sans", system-ui, sans-serif',
    mono: '"JetBrains Mono", ui-monospace, monospace'
  }
};

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeId(prefix = 'id') {
  const safePrefix = String(prefix || 'id').replace(/[^a-zA-Z0-9_-]/g, '');
  return `${safePrefix}_${crypto.randomBytes(4).toString('hex')}`;
}

function getDesignDir(projectDir) {
  const base = typeof projectDir === 'string' && projectDir.trim() ? path.resolve(projectDir) : process.cwd();
  return path.join(base, '.design');
}

function getDirectionsDir(projectDir) {
  return path.join(getDesignDir(projectDir), 'directions');
}

function getDirectionFilePath(projectDir, dirId) {
  const safeId = String(dirId || 'A').toUpperCase();
  if (safeId === 'CURRENT') return path.join(getDirectionsDir(projectDir), 'current.html');
  if (['A', 'B', 'C'].includes(safeId)) return path.join(getDirectionsDir(projectDir), `${safeId}.html`);
  return null;
}

function buildInteractiveBridgeScript(theme, tokens) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  const safeAccent = tokens && typeof tokens.accent === 'string' ? tokens.accent : '#2563eb';
  const safeRadius = tokens && Number.isFinite(Number(tokens.radius)) ? Number(tokens.radius) : 10;
  return `
<script>
(function(){
  try {
    document.documentElement.setAttribute('data-theme', ${JSON.stringify(safeTheme)});
    document.documentElement.classList.toggle('dark', ${JSON.stringify(safeTheme === 'dark')});
    document.documentElement.style.setProperty('--accent', ${JSON.stringify(safeAccent)});
    document.documentElement.style.setProperty('--radius', ${JSON.stringify(`${safeRadius}px`)});
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  } catch {}
  let pickMode = false;
  let hoverEl = null;
  const box = document.createElement('div');
  box.id = '__ds_hover_box';
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:99999;border:2px solid #2563eb;background:rgba(37,99,235,0.10);border-radius:6px;display:none;transition:left 60ms ease,top 60ms ease,width 60ms ease,height 60ms ease;';
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;top:-24px;left:-2px;background:#2563eb;color:#fff;font:600 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:4px;white-space:nowrap;';
  box.appendChild(tag);
  const attachBox = () => {
    if (document.body && !document.getElementById('__ds_hover_box')) document.body.appendChild(box);
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      try { window.lucide.createIcons(); } catch {}
    }
  };
  document.addEventListener('DOMContentLoaded', attachBox);
  if (document.body) attachBox();

  function describeEl(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    const sec = el.closest('[data-section]');
    const sectionName = sec ? sec.getAttribute('data-section') : 'page';
    const label = el.getAttribute('data-label') || (sec && sec === el ? sec.getAttribute('data-label') : '') || (el.tagName.toLowerCase() + (el.textContent ? ': ' + el.textContent.trim().slice(0, 36) : ''));
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
    const selector = '[data-section="' + sectionName + '"] ' + el.tagName.toLowerCase() + cls;
    return { section: sectionName, label: label.trim(), selector };
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'ds:setPickMode') {
      pickMode = Boolean(ev.data.enabled);
      if (document.body) document.body.style.cursor = pickMode ? 'crosshair' : '';
      if (!pickMode) box.style.display = 'none';
    }
  });

  document.addEventListener('mousemove', (ev) => {
    if (!pickMode) return;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    if (!el || el.id === '__ds_hover_box' || el === document.body || el === document.documentElement) {
      box.style.display = 'none';
      return;
    }
    hoverEl = el;
    const rect = el.getBoundingClientRect();
    const info = describeEl(el);
    box.style.display = 'block';
    box.style.left = rect.left + 'px';
    box.style.top = rect.top + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
    tag.textContent = info ? (info.section + ' · ' + info.label.slice(0, 32)) : el.tagName.toLowerCase();
  }, true);

  document.addEventListener('click', (ev) => {
    if (!pickMode) return;
    ev.preventDefault();
    ev.stopPropagation();
    const el = hoverEl || ev.target;
    const info = describeEl(el) || { section: 'page', label: 'Elemento', selector: 'body' };
    const docH = Math.max(document.documentElement.scrollHeight, 1);
    const docW = Math.max(document.documentElement.scrollWidth, 1);
    window.parent.postMessage({
      type: 'ds:elementPicked',
      payload: {
        section: info.section,
        selector: info.selector,
        elementLabel: info.label,
        xPct: Number(((ev.pageX / docW) * 100).toFixed(2)),
        yPct: Number(((ev.pageY / docH) * 100).toFixed(2))
      }
    }, '*');
  }, true);
})();
</script>`;
}

function injectIntoHtmlDocument(rawHtml, { theme = 'dark', tokens = null, interactive = false } = {}) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  let html = String(rawHtml || '');
  const headAssets = `
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet" />`;

  if (!/fonts\.googleapis\.com/.test(html) && /<\/head>/i.test(html)) {
    html = html.replace(/<\/head>/i, `${headAssets}\n</head>`);
  }
  if (/<html\b/i.test(html)) {
    html = html.replace(/<html([^>]*)>/i, (_full, attrs) => {
      const cleaned = attrs
        .replace(/\sdata-theme=(['"])[^'"]*\1/i, '')
        .replace(/\sclass=(['"])([^'"]*)\1/i, (_m, q, cls) => {
          const filtered = cls.split(/\s+/).filter((c) => c && c !== 'dark' && c !== 'light');
          if (safeTheme === 'dark') filtered.push('dark');
          return filtered.length ? ` class=${q}${filtered.join(' ')}${q}` : '';
        });
      const hasClass = /\sclass=/i.test(cleaned);
      const classAttr = !hasClass && safeTheme === 'dark' ? ' class="dark"' : '';
      return `<html${cleaned}${classAttr} data-theme="${safeTheme}">`;
    });
  }
  if (interactive) {
    const bridge = buildInteractiveBridgeScript(safeTheme, tokens);
    html = /<\/body>/i.test(html) ? html.replace(/<\/body>/i, `${bridge}\n</body>`) : `${html}\n${bridge}`;
  }
  return html;
}

function buildSectionHtml(dirId, projectName, copy) {
  const safeName = escapeHtml(projectName || 'Meu Projeto');
  const c = copy && typeof copy === 'object' ? copy : {};

  if (dirId === 'A') {
    return {
      navbar: `<header data-section="navbar" data-label="Navbar — Direção A (Minimal)" class="ds-section ds-nav">
  <div class="ds-container ds-nav-inner">
    <div class="ds-brand"><span class="ds-dot"></span><span>${safeName}</span></div>
    <nav class="ds-links">
      <a href="#features">Produto</a>
      <a href="#workflow">Fluxo</a>
      <a href="#pricing">Planos</a>
    </nav>
    <div class="ds-nav-actions">
      <button type="button" class="ds-btn ds-btn-ghost">Entrar</button>
      <button type="button" class="ds-btn ds-btn-primary">Começar agora</button>
    </div>
  </div>
</header>`,
      hero: `<section data-section="hero" data-label="Hero — Direção A (Minimal Clean)" class="ds-section ds-hero">
  <div class="ds-container ds-hero-center">
    <span class="ds-badge">${escapeHtml(c.badge || 'Novo padrão de clareza operacional')}</span>
    <h1 class="ds-h1">${escapeHtml(c.headline || 'Construa páginas memoráveis sem ruído visual.')}</h1>
    <p class="ds-lead">${escapeHtml(c.subheadline || 'Hierarquia limpa, contraste impecável nos modos claro e escuro e foco total na ação principal do usuário.')}</p>
    <div class="ds-cta-row">
      <button type="button" class="ds-btn ds-btn-primary ds-btn-lg">Iniciar projeto</button>
      <button type="button" class="ds-btn ds-btn-secondary ds-btn-lg">Ver demonstração</button>
    </div>
    <div class="ds-metrics">
      <div class="ds-metric"><strong class="ds-num">99,98%</strong><span>Disponibilidade</span></div>
      <div class="ds-metric"><strong class="ds-num">&lt; 120ms</strong><span>Latência média</span></div>
      <div class="ds-metric"><strong class="ds-num">WCAG AA</strong><span>Contraste validado</span></div>
    </div>
  </div>
</section>`,
      features: `<section id="features" data-section="features" data-label="Features — Direção A (Grid 3 Colunas)" class="ds-section ds-pad">
  <div class="ds-container">
    <div class="ds-sec-head">
      <span class="ds-eyebrow">Capacidades</span>
      <h2 class="ds-h2">Estrutura pensada para conversão e leitura rápida</h2>
    </div>
    <div class="ds-grid-3">
      <article class="ds-card">
        <div class="ds-card-tag">01 · Arquitetura</div>
        <h3>Componentes coesos</h3>
        <p>Espaçamentos calibrados, bordas sutis e tokens semânticos que funcionam em qualquer tela.</p>
      </article>
      <article class="ds-card">
        <div class="ds-card-tag">02 · Dual-Theme</div>
        <h3>Claro e Escuro nativos</h3>
        <p>Nenhuma superfície fantasma ou texto invisível ao alternar o tema do sistema.</p>
      </article>
      <article class="ds-card">
        <div class="ds-card-tag">03 · Mobile First</div>
        <h3>Ergonomia tátil 44px+</h3>
        <p>Alvos clicáveis confortáveis e leitura vertical limpa sem empilhamento desajeitado.</p>
      </article>
    </div>
  </div>
</section>`,
      pricing: `<section id="pricing" data-section="pricing" data-label="Planos & Prova — Direção A (Split 2 Cards)" class="ds-section ds-pad">
  <div class="ds-container">
    <div class="ds-grid-2">
      <div class="ds-card">
        <span class="ds-eyebrow">Essencial</span>
        <div class="ds-price ds-num">R$ 0<span>/mês</span></div>
        <p>Ideal para validar sua primeira página com tokens consistentes.</p>
        <button type="button" class="ds-btn ds-btn-secondary ds-full">Criar conta grátis</button>
      </div>
      <div class="ds-card ds-card-featured">
        <span class="ds-eyebrow">Profissional</span>
        <div class="ds-price ds-num">R$ 89<span>/mês</span></div>
        <p>Para times que exigem velocidade, governança de design e deploy contínuo.</p>
        <button type="button" class="ds-btn ds-btn-primary ds-full">Escolher Profissional</button>
      </div>
    </div>
  </div>
</section>`,
      footer: `<footer data-section="footer" data-label="Footer — Direção A (Minimal)" class="ds-section ds-footer">
  <div class="ds-container ds-footer-inner">
    <span>© 2026 ${safeName}. Todos os direitos reservados.</span>
    <div class="ds-links"><a href="#features">Documentação</a><a href="#pricing">Privacidade</a><a href="#pricing">Contato</a></div>
  </div>
</footer>`
    };
  }

  if (dirId === 'B') {
    return {
      navbar: `<header data-section="navbar" data-label="Navbar — Direção B (Técnica Compacta)" class="ds-section ds-nav">
  <div class="ds-container ds-nav-inner">
    <div class="ds-brand"><span class="ds-mono-badge">SYS</span><span>${safeName}</span></div>
    <nav class="ds-links">
      <a href="#features">Arquitetura</a>
      <a href="#pricing">Benchmarks</a>
      <a href="#pricing">API</a>
    </nav>
    <div class="ds-nav-actions">
      <button type="button" class="ds-btn ds-btn-primary">Abrir Console ↗</button>
    </div>
  </div>
</header>`,
      hero: `<section data-section="hero" data-label="Hero — Direção B (Split Produto + Preview)" class="ds-section ds-hero">
  <div class="ds-container ds-hero-split">
    <div>
      <span class="ds-badge">${escapeHtml(c.badge || 'v2.0 · Engenharia de Produto')}</span>
      <h1 class="ds-h1">${escapeHtml(c.headline || 'Precisão técnica em cada pixel da interface.')}</h1>
      <p class="ds-lead">${escapeHtml(c.subheadline || 'Layout assimétrico com foco imediato no produto funcionando, ideal para SaaS B2B, plataformas e dashboards.')}</p>
      <div class="ds-cta-row">
        <button type="button" class="ds-btn ds-btn-primary ds-btn-lg">Testar agora</button>
        <button type="button" class="ds-btn ds-btn-ghost ds-btn-lg">Ler documentação →</button>
      </div>
    </div>
    <div class="ds-preview-box">
      <div class="ds-preview-bar"><span></span><span></span><span></span><small>live-metrics.ts</small></div>
      <div class="ds-preview-body">
        <div class="ds-kpi-row">
          <div class="ds-kpi"><small>Conversão</small><strong class="ds-num">+38,4%</strong></div>
          <div class="ds-kpi"><small>LCP Mobile</small><strong class="ds-num">0,8s</strong></div>
        </div>
        <div class="ds-log-line"><span class="ds-pill-ok">OK</span> Design tokens sincronizados com Tailwind v4</div>
        <div class="ds-log-line"><span class="ds-pill-ok">OK</span> Contraste Light/Dark aprovado (7.4:1)</div>
      </div>
    </div>
  </div>
</section>`,
      features: `<section id="features" data-section="features" data-label="Features — Direção B (Bento Assimétrico)" class="ds-section ds-pad">
  <div class="ds-container">
    <div class="ds-bento">
      <article class="ds-card ds-bento-wide">
        <div class="ds-card-tag">BENTO PRINCIPAL</div>
        <h3>Densidade calibrada para trabalho real</h3>
        <p>Sem cards inflados de landing page genérica: informação escaneável, números tabulares e ações sempre à mão.</p>
      </article>
      <article class="ds-card">
        <div class="ds-card-tag">PERFORMANCE</div>
        <h3>Zero layout shift</h3>
        <p>Animações restritas a transform e opacity a 120fps.</p>
      </article>
      <article class="ds-card">
        <div class="ds-card-tag">CONTRASTE</div>
        <h3>Leitura confortável</h3>
        <p>Superfícies elevadas com bordas de 1px nítidas em ambos os temas.</p>
      </article>
      <article class="ds-card ds-bento-wide">
        <div class="ds-card-tag">CONTRATO VISUAL</div>
        <h3>Tokens prontos para produção</h3>
        <p>Exporte variáveis CSS, Tailwind v4 @theme e documentação completa em um clique.</p>
      </article>
    </div>
  </div>
</section>`,
      pricing: `<section id="pricing" data-section="pricing" data-label="CTA Final — Direção B (Banner Compacto)" class="ds-section ds-pad">
  <div class="ds-container">
    <div class="ds-banner">
      <div>
        <h2 class="ds-h2">Pronto para transformar o visual do seu produto?</h2>
        <p>Comece com a arquitetura aprovada e evolua página por página sem perder consistência.</p>
      </div>
      <button type="button" class="ds-btn ds-btn-primary ds-btn-lg">Aprovar Direção</button>
    </div>
  </div>
</section>`,
      footer: `<footer data-section="footer" data-label="Footer — Direção B (Técnico)" class="ds-section ds-footer">
  <div class="ds-container ds-footer-inner">
    <span class="ds-num">${safeName} · Status: 100% Operacional</span>
    <div class="ds-links"><a href="#features">Changelog</a><a href="#pricing">Status</a><a href="#pricing">GitHub</a></div>
  </div>
</footer>`
    };
  }

  return {
    navbar: `<header data-section="navbar" data-label="Navbar — Direção C (Editorial)" class="ds-section ds-nav">
  <div class="ds-container ds-nav-inner">
    <div class="ds-brand ds-brand-serif">${safeName}</div>
    <nav class="ds-links">
      <a href="#features">Manifesto</a>
      <a href="#features">Estudos</a>
      <a href="#pricing">Contato</a>
    </nav>
    <button type="button" class="ds-btn ds-btn-primary">Agendar conversa</button>
  </div>
</header>`,
    hero: `<section data-section="hero" data-label="Hero — Direção C (Editorial Expressivo)" class="ds-section ds-hero">
  <div class="ds-container ds-hero-editorial">
    <span class="ds-eyebrow">${escapeHtml(c.badge || 'Design com personalidade e intenção')}</span>
    <h1 class="ds-h1 ds-h1-editorial">${escapeHtml(c.headline || 'Uma presença digital que parece feita sob medida, não gerada em série.')}</h1>
    <div class="ds-editorial-foot">
      <p class="ds-lead">${escapeHtml(c.subheadline || 'Tipografia marcante, respiro generoso e ritmo de leitura pensado para gerar confiança e autoridade imediata.')}</p>
      <div class="ds-cta-row">
        <button type="button" class="ds-btn ds-btn-primary ds-btn-lg">Explorar proposta</button>
      </div>
    </div>
  </div>
</section>`,
    features: `<section id="features" data-section="features" data-label="Features — Direção C (Lista Editorial Numerada)" class="ds-section ds-pad">
  <div class="ds-container">
    <div class="ds-editorial-list">
      <div class="ds-editorial-row">
        <span class="ds-num">01</span>
        <h3>Narrativa clara acima da dobra</h3>
        <p>Cada seção responde uma pergunta real do visitante antes de pedir o clique.</p>
      </div>
      <div class="ds-editorial-row">
        <span class="ds-num">02</span>
        <h3>Paleta quente e acolhedora</h3>
        <p>Superfícies neutras com acento único controlado para guiar o olhar naturalmente.</p>
      </div>
      <div class="ds-editorial-row">
        <span class="ds-num">03</span>
        <h3>Ritmo visual equilibrado</h3>
        <p>Alternância entre destaque tipográfico, prova social e respiro sem poluição.</p>
      </div>
    </div>
  </div>
</section>`,
    pricing: `<section id="pricing" data-section="pricing" data-label="Prova Social — Direção C (Citação + CTA)" class="ds-section ds-pad">
  <div class="ds-container">
    <blockquote class="ds-quote">
      “Quando alinhamos o design visual antes de escrever o código, entregamos a página final na primeira versão — sem retrabalho.”
      <footer>— Time de Produto · ${safeName}</footer>
    </blockquote>
  </div>
</section>`,
    footer: `<footer data-section="footer" data-label="Footer — Direção C (Editorial)" class="ds-section ds-footer">
  <div class="ds-container ds-footer-inner">
    <span>${safeName} — Design artesanal para web</span>
    <div class="ds-links"><a href="#features">Sobre</a><a href="#pricing">Contato</a></div>
  </div>
</footer>`
  };
}

function createDefaultDirections(projectName = 'Meu Site', brief = {}) {
  return {
    A: {
      id: 'A',
      label: 'Direção A · Clean SaaS',
      tagline: 'Minimalismo tipo Stripe/Vercel com foco em clareza e conversão',
      tokens: {
        accent: '#0055ff',
        fontPairing: 'inter-jakarta',
        radius: 10,
        density: 'balanced',
        light: {
          bgCanvas: '#f8fafc',
          bgSurface: '#ffffff',
          bgElevated: '#f1f5f9',
          textPrimary: '#0f172a',
          textSecondary: '#475569',
          border: '#e2e8f0'
        },
        dark: {
          bgCanvas: '#09090b',
          bgSurface: '#121215',
          bgElevated: '#18181b',
          textPrimary: '#f4f4f5',
          textSecondary: '#a1a1aa',
          border: 'rgba(255, 255, 255, 0.10)'
        }
      },
      sections: buildSectionHtml('A', projectName, brief)
    },
    B: {
      id: 'B',
      label: 'Direção B · Linear Precision',
      tagline: 'Alta densidade técnica com hero split e bento grid',
      tokens: {
        accent: '#10b981',
        fontPairing: 'geist-mono',
        radius: 8,
        density: 'compact',
        light: {
          bgCanvas: '#f4f5f7',
          bgSurface: '#ffffff',
          bgElevated: '#ebedf0',
          textPrimary: '#111827',
          textSecondary: '#4b5563',
          border: '#dce0e6'
        },
        dark: {
          bgCanvas: '#0b0d11',
          bgSurface: '#13161d',
          bgElevated: '#1b2029',
          textPrimary: '#f3f4f6',
          textSecondary: '#9ca3af',
          border: 'rgba(255, 255, 255, 0.09)'
        }
      },
      sections: buildSectionHtml('B', projectName, brief)
    },
    C: {
      id: 'C',
      label: 'Direção C · Editorial Craft',
      tagline: 'Tipografia marcante e paleta quente de estúdio autoral',
      tokens: {
        accent: '#d97706',
        fontPairing: 'serif-inter',
        radius: 14,
        density: 'editorial',
        light: {
          bgCanvas: '#faf8f5',
          bgSurface: '#ffffff',
          bgElevated: '#f3efe8',
          textPrimary: '#1c1917',
          textSecondary: '#57534e',
          border: '#e7e1d7'
        },
        dark: {
          bgCanvas: '#12100e',
          bgSurface: '#1b1815',
          bgElevated: '#24201c',
          textPrimary: '#f5f0e8',
          textSecondary: '#b6ada2',
          border: 'rgba(245, 240, 232, 0.12)'
        }
      },
      sections: buildSectionHtml('C', projectName, brief)
    }
  };
}

function createInitialState(projectName = 'Meu Site', brief = {}) {
  const safeName = typeof projectName === 'string' && projectName.trim() ? projectName.trim() : 'Meu Site';
  const directions = createDefaultDirections(safeName, brief);
  const now = new Date().toISOString();
  const state = {
    schemaVersion: '1.0.0',
    projectName: safeName,
    brief: {
      objective: brief.objective || 'Planejar uma página bonita, coerente e responsiva antes de implementar o código.',
      audience: brief.audience || 'Usuários finais e decisores',
      mood: brief.mood || 'Profissional, moderno e sem cara de template genérico de IA',
      antiReferences: brief.antiReferences || 'Gradientes roxos neon, excesso de blur e texto invisível no modo claro'
    },
    activeDirection: 'A',
    activeTheme: 'dark',
    round: 1,
    waitingForAi: false,
    triggerSeq: 0,
    currentReferenceHtml: '',
    currentReferenceCss: '',
    mixMap: {
      navbar: 'A',
      hero: 'A',
      features: 'B',
      pricing: 'A',
      footer: 'A'
    },
    directions,
    pins: [],
    messages: [
      {
        id: makeId('msg'),
        role: 'assistant',
        text: `Design Studio inicializado para "${safeName}" com 3 direções reais (A: Clean SaaS, B: Linear Precision, C: Editorial Craft). Alterne entre elas no topo, ligue "Apontar & Comentar" (tecla C) para marcar qualquer elemento que não gostou ou sugerir ideias, e clique em "Enviar Rodada para IA".`,
        createdAt: now,
        round: 1
      }
    ],
    versions: []
  };

  state.versions.push({
    id: 'v1',
    label: 'v1 · Propostas iniciais A/B/C',
    createdAt: now,
    activeDirection: 'A',
    tokens: JSON.parse(JSON.stringify(directions.A.tokens)),
    sections: JSON.parse(JSON.stringify(directions.A.sections)),
    summary: 'Versão inicial com 3 direções visuais comparáveis.'
  });

  return state;
}

function loadState(projectDir, defaultName) {
  const designDir = getDesignDir(projectDir);
  const statePath = path.join(designDir, 'state.json');
  if (fs.existsSync(statePath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
      if (parsed && typeof parsed === 'object' && parsed.directions) {
        return parsed;
      }
    } catch {
      // fallback to fresh state if corrupted
    }
  }
  const fallbackName = defaultName || path.basename(path.resolve(projectDir || process.cwd())) || 'Meu Site';
  const fresh = createInitialState(fallbackName);
  saveState(projectDir, fresh);
  return fresh;
}

function saveState(projectDir, state) {
  if (!state || typeof state !== 'object') return null;
  const designDir = getDesignDir(projectDir);
  fs.mkdirSync(designDir, { recursive: true });
  const statePath = path.join(designDir, 'state.json');
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf-8');
  writeCompactFeedback(projectDir, state);
  return statePath;
}

function writeCompactFeedback(projectDir, state) {
  if (!state || typeof state !== 'object') return null;
  const designDir = getDesignDir(projectDir);
  fs.mkdirSync(designDir, { recursive: true });
  const openPins = (Array.isArray(state.pins) ? state.pins : []).filter((p) => p && p.status !== 'resolved');
  const recentUserMessages = (Array.isArray(state.messages) ? state.messages : [])
    .filter((m) => m && m.role === 'user')
    .slice(-10);

  const activeDir = state.directions && state.directions[state.activeDirection]
    ? state.directions[state.activeDirection]
    : null;

  const feedback = {
    projectName: state.projectName,
    round: state.round || 1,
    activeDirection: state.activeDirection || 'A',
    activeTheme: state.activeTheme || 'dark',
    mixMap: state.mixMap || {},
    activeTokens: activeDir ? activeDir.tokens : null,
    openPinsCount: openPins.length,
    openPins: openPins.map((p) => ({
      id: p.id,
      direction: p.direction,
      type: p.type,
      section: p.section || '',
      selector: p.selector || '',
      elementLabel: p.elementLabel || '',
      comment: p.text || ''
    })),
    userMessages: recentUserMessages.map((m) => ({
      id: m.id,
      round: m.round,
      text: m.text,
      createdAt: m.createdAt
    })),
    updatedAt: new Date().toISOString()
  };

  const feedbackPath = path.join(designDir, 'feedback.json');
  fs.writeFileSync(feedbackPath, JSON.stringify(feedback, null, 2), 'utf-8');
  return feedbackPath;
}

function writeRoundTrigger(projectDir, state, latestMessage = '') {
  if (!state || typeof state !== 'object') return null;
  const designDir = getDesignDir(projectDir);
  fs.mkdirSync(designDir, { recursive: true });
  const triggerPath = path.join(designDir, 'round-trigger.json');
  const openPins = (Array.isArray(state.pins) ? state.pins : []).filter((p) => p && p.status !== 'resolved');
  const payload = {
    triggerSeq: state.triggerSeq || 1,
    round: state.round || 1,
    openPinsCount: openPins.length,
    latestMessage: String(latestMessage || '').slice(0, 1000),
    triggeredAt: new Date().toISOString()
  };
  fs.writeFileSync(triggerPath, JSON.stringify(payload, null, 2), 'utf-8');
  return triggerPath;
}

function getComposedSections(state, dirId) {
  if (!state || !state.directions) return {};
  if (dirId === 'MIX') {
    const order = ['navbar', 'hero', 'features', 'pricing', 'footer'];
    const mix = state.mixMap || {};
    const out = {};
    for (const sec of order) {
      const chosen = mix[sec] && state.directions[mix[sec]] ? mix[sec] : 'A';
      out[sec] = state.directions[chosen]?.sections?.[sec] || '';
    }
    return out;
  }
  const dir = state.directions[dirId] || state.directions.A;
  return (dir && dir.sections) ? dir.sections : {};
}

function renderCanvasHtml(state, options = {}) {
  const safeState = state && typeof state === 'object' ? state : createInitialState();
  const dirId = options.direction || safeState.activeDirection || 'A';
  const theme = options.theme === 'light' ? 'light' : 'dark';
  const interactive = Boolean(options.interactive);
  const versionId = options.version || null;
  const projectDir = options.projectDir || null;

  // 1. Prioridade máxima: arquivo HTML real em .design/directions/{A,B,C,current}.html (sem escape JSON!)
  if (!versionId && projectDir && dirId !== 'MIX') {
    const filePath = getDirectionFilePath(projectDir, dirId);
    if (filePath && fs.existsSync(filePath)) {
      const rawFileHtml = fs.readFileSync(filePath, 'utf-8');
      if (rawFileHtml.trim()) {
        const dirKey = ['A', 'B', 'C'].includes(dirId) ? dirId : 'A';
        const dirTokens = safeState.directions?.[dirKey]?.tokens || null;
        return injectIntoHtmlDocument(rawFileHtml, { theme, tokens: dirTokens, interactive });
      }
    }
  }

  let tokens;
  let sections;
  let customHtml = null;
  let customCss = '';

  if (dirId === 'CURRENT' && safeState.currentReferenceHtml) {
    const baseDir = safeState.directions.A || createDefaultDirections().A;
    tokens = baseDir.tokens;
    sections = {};
    customHtml = safeState.currentReferenceHtml;
    customCss = safeState.currentReferenceCss || '';
  } else if (versionId && Array.isArray(safeState.versions)) {
    const snap = safeState.versions.find((v) => v.id === versionId);
    if (snap) {
      tokens = snap.tokens;
      sections = snap.sections;
      customHtml = snap.customHtml || null;
      customCss = snap.customCss || '';
    }
  }

  if (!tokens) {
    const baseDir = safeState.directions[dirId === 'MIX' ? (safeState.activeDirection || 'A') : dirId] || safeState.directions.A;
    tokens = baseDir.tokens;
    sections = getComposedSections(safeState, dirId);
    customHtml = dirId !== 'MIX' && baseDir.customHtml ? baseDir.customHtml : null;
    customCss = dirId !== 'MIX' && baseDir.customCss ? baseDir.customCss : '';
  }

  const palette = theme === 'light' ? tokens.light : tokens.dark;
  const fonts = FONT_PAIRINGS[tokens.fontPairing] || FONT_PAIRINGS['inter-jakarta'];
  const radius = Number.isFinite(Number(tokens.radius)) ? Number(tokens.radius) : 10;
  const padScale = tokens.density === 'compact' ? '44px' : tokens.density === 'editorial' ? '84px' : '64px';

  if (versionId && Array.isArray(safeState.versions)) {
    const snap = safeState.versions.find((v) => v.id === versionId);
    if (snap && snap.customHtml && /<!DOCTYPE html|<html\b/i.test(snap.customHtml)) {
      return injectIntoHtmlDocument(snap.customHtml, { theme, tokens: snap.tokens, interactive: false });
    }
  }

  const bodyMarkup = customHtml
    ? customHtml
    : ['navbar', 'hero', 'features', 'pricing', 'footer']
        .map((k) => (sections && sections[k]) || '')
        .join('\n');

  const interactiveBridge = interactive ? `
<script>
(function(){
  let pickMode = false;
  let hoverEl = null;
  const box = document.createElement('div');
  box.id = '__ds_hover_box';
  box.style.cssText = 'position:fixed;pointer-events:none;z-index:99999;border:2px solid #2563eb;background:rgba(37,99,235,0.10);border-radius:6px;display:none;transition:all 80ms ease;';
  const tag = document.createElement('div');
  tag.style.cssText = 'position:absolute;top:-24px;left:-2px;background:#2563eb;color:#fff;font:600 11px/1 system-ui,sans-serif;padding:4px 8px;border-radius:4px;white-space:nowrap;';
  box.appendChild(tag);
  document.addEventListener('DOMContentLoaded', () => document.body.appendChild(box));
  if (document.body) document.body.appendChild(box);

  function describeEl(el) {
    if (!el || el === document.body || el === document.documentElement) return null;
    const sec = el.closest('[data-section]');
    const sectionName = sec ? sec.getAttribute('data-section') : 'page';
    const label = el.getAttribute('data-label') || (sec && sec === el ? sec.getAttribute('data-label') : '') || (el.tagName.toLowerCase() + (el.textContent ? ': ' + el.textContent.trim().slice(0, 36) : ''));
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\\s+/).slice(0, 2).join('.') : '';
    const selector = '[data-section="' + sectionName + '"] ' + el.tagName.toLowerCase() + cls;
    return { section: sectionName, label: label.trim(), selector };
  }

  window.addEventListener('message', (ev) => {
    if (!ev.data || typeof ev.data !== 'object') return;
    if (ev.data.type === 'ds:setPickMode') {
      pickMode = Boolean(ev.data.enabled);
      document.body.style.cursor = pickMode ? 'crosshair' : '';
      if (!pickMode) box.style.display = 'none';
    }
  });

  document.addEventListener('mousemove', (ev) => {
    if (!pickMode) return;
    const el = document.elementFromPoint(ev.clientX, ev.clientY);
    if (!el || el.id === '__ds_hover_box' || el === document.body || el === document.documentElement) {
      box.style.display = 'none';
      return;
    }
    hoverEl = el;
    const rect = el.getBoundingClientRect();
    const info = describeEl(el);
    box.style.display = 'block';
    box.style.left = rect.left + 'px';
    box.style.top = rect.top + 'px';
    box.style.width = rect.width + 'px';
    box.style.height = rect.height + 'px';
    tag.textContent = info ? (info.section + ' · ' + info.label.slice(0, 32)) : el.tagName.toLowerCase();
  }, true);

  document.addEventListener('click', (ev) => {
    if (!pickMode) return;
    ev.preventDefault();
    ev.stopPropagation();
    const el = hoverEl || ev.target;
    const info = describeEl(el) || { section: 'page', label: 'Elemento', selector: 'body' };
    const docH = Math.max(document.documentElement.scrollHeight, 1);
    const docW = Math.max(document.documentElement.scrollWidth, 1);
    window.parent.postMessage({
      type: 'ds:elementPicked',
      payload: {
        section: info.section,
        selector: info.selector,
        elementLabel: info.label,
        xPct: Number(((ev.pageX / docW) * 100).toFixed(2)),
        yPct: Number(((ev.pageY / docH) * 100).toFixed(2))
      }
    }, '*');
  }, true);
})();
</script>` : '';

  return `<!DOCTYPE html>
<html lang="pt-BR" data-theme="${theme}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${escapeHtml(safeState.projectName)} — Design Preview (${escapeHtml(dirId)})</title>
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:wght@500;600;700&family=DM+Sans:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600&family=Plus+Jakarta+Sans:wght@500;600;700;800&display=swap" rel="stylesheet" />
<style>
  :root {
    --bg-canvas: ${palette.bgCanvas};
    --bg-surface: ${palette.bgSurface};
    --bg-elevated: ${palette.bgElevated};
    --text-primary: ${palette.textPrimary};
    --text-secondary: ${palette.textSecondary};
    --border-subtle: ${palette.border};
    --accent: ${tokens.accent};
    --radius: ${radius}px;
    --section-pad: ${padScale};
    --font-heading: ${fonts.heading};
    --font-body: ${fonts.body};
    --font-mono: ${fonts.mono};
  }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    background: var(--bg-canvas);
    color: var(--text-primary);
    font-family: var(--font-body);
    line-height: 1.55;
    -webkit-font-smoothing: antialiased;
  }
  .ds-container { max-width: 1080px; margin: 0 auto; padding: 0 24px; }
  .ds-num { font-variant-numeric: tabular-nums; }
  .ds-nav { border-bottom: 1px solid var(--border-subtle); background: var(--bg-canvas); position: sticky; top: 0; z-index: 20; }
  .ds-nav-inner { height: 64px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
  .ds-brand { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 15px; font-family: var(--font-heading); letter-spacing: -0.02em; }
  .ds-brand-serif { font-size: 22px; font-weight: 500; }
  .ds-dot { width: 10px; height: 10px; border-radius: 999px; background: var(--accent); display: inline-block; }
  .ds-mono-badge { font-family: var(--font-mono); font-size: 11px; padding: 2px 6px; border-radius: 4px; background: var(--bg-elevated); border: 1px solid var(--border-subtle); color: var(--accent); }
  .ds-links { display: flex; align-items: center; gap: 20px; }
  .ds-links a { color: var(--text-secondary); text-decoration: none; font-size: 14px; font-weight: 500; transition: color 150ms; }
  .ds-links a:hover { color: var(--text-primary); }
  .ds-nav-actions { display: flex; align-items: center; gap: 10px; }
  .ds-btn { min-height: 40px; padding: 0 16px; border-radius: var(--radius); font: 600 14px/1 var(--font-body); border: 1px solid transparent; cursor: pointer; transition: transform 120ms, opacity 150ms, border-color 150ms; }
  .ds-btn:active { transform: scale(0.98); }
  .ds-btn-lg { min-height: 46px; padding: 0 22px; font-size: 15px; }
  .ds-btn-primary { background: var(--accent); color: #ffffff; }
  .ds-btn-secondary { background: var(--bg-surface); color: var(--text-primary); border-color: var(--border-subtle); }
  .ds-btn-ghost { background: transparent; color: var(--text-secondary); }
  .ds-full { width: 100%; margin-top: 18px; }
  .ds-hero { padding: var(--section-pad) 0; }
  .ds-hero-center { text-align: center; max-width: 760px; margin: 0 auto; }
  .ds-badge { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; font-size: 12px; font-weight: 600; background: var(--bg-surface); border: 1px solid var(--border-subtle); color: var(--text-secondary); margin-bottom: 20px; }
  .ds-eyebrow { display: inline-block; font-size: 12px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--accent); margin-bottom: 10px; }
  .ds-h1 { font-family: var(--font-heading); font-size: clamp(32px, 5vw, 54px); line-height: 1.08; letter-spacing: -0.03em; margin-bottom: 18px; text-wrap: balance; }
  .ds-h1-editorial { font-size: clamp(38px, 6vw, 64px); font-weight: 500; max-width: 900px; }
  .ds-h2 { font-family: var(--font-heading); font-size: clamp(24px, 3.2vw, 34px); line-height: 1.15; letter-spacing: -0.025em; margin-bottom: 12px; }
  .ds-lead { color: var(--text-secondary); font-size: 17px; max-width: 600px; margin: 0 auto 28px; }
  .ds-hero-split .ds-lead, .ds-hero-editorial .ds-lead { margin: 0 0 24px; }
  .ds-cta-row { display: flex; flex-wrap: wrap; gap: 12px; justify-content: center; }
  .ds-hero-split .ds-cta-row, .ds-hero-editorial .ds-cta-row { justify-content: flex-start; }
  .ds-metrics { margin-top: 40px; padding-top: 28px; border-top: 1px solid var(--border-subtle); display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .ds-metric strong { display: block; font-size: 22px; font-family: var(--font-heading); }
  .ds-metric span { font-size: 13px; color: var(--text-secondary); }
  .ds-hero-split { display: grid; grid-template-columns: 1.1fr 0.9fr; gap: 36px; align-items: center; }
  .ds-preview-box { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: calc(var(--radius) + 4px); overflow: hidden; }
  .ds-preview-bar { padding: 10px 14px; border-bottom: 1px solid var(--border-subtle); display: flex; align-items: center; gap: 6px; background: var(--bg-elevated); }
  .ds-preview-bar span { width: 9px; height: 9px; border-radius: 99px; background: var(--border-subtle); }
  .ds-preview-bar small { margin-left: auto; font-family: var(--font-mono); font-size: 11px; color: var(--text-secondary); }
  .ds-preview-body { padding: 18px; display: flex; flex-direction: column; gap: 12px; }
  .ds-kpi-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .ds-kpi { background: var(--bg-elevated); border: 1px solid var(--border-subtle); border-radius: var(--radius); padding: 12px; }
  .ds-kpi small { display: block; font-size: 12px; color: var(--text-secondary); }
  .ds-kpi strong { font-size: 22px; }
  .ds-log-line { font-family: var(--font-mono); font-size: 12px; color: var(--text-secondary); padding: 8px 10px; border-radius: 6px; background: var(--bg-canvas); border: 1px solid var(--border-subtle); display: flex; align-items: center; gap: 8px; }
  .ds-pill-ok { background: var(--accent); color: #fff; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; }
  .ds-pad { padding: var(--section-pad) 0; border-top: 1px solid var(--border-subtle); }
  .ds-sec-head { margin-bottom: 28px; max-width: 620px; }
  .ds-grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .ds-grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 18px; }
  .ds-bento { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; }
  .ds-bento-wide { grid-column: span 2; }
  .ds-card { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: var(--radius); padding: 22px; }
  .ds-card-featured { border-color: var(--accent); box-shadow: inset 0 1px 0 0 var(--accent); }
  .ds-card-tag { font-family: var(--font-mono); font-size: 11px; color: var(--accent); margin-bottom: 10px; font-weight: 600; }
  .ds-card h3 { font-family: var(--font-heading); font-size: 18px; margin-bottom: 8px; }
  .ds-card p { font-size: 14px; color: var(--text-secondary); }
  .ds-price { font-size: 34px; font-weight: 700; font-family: var(--font-heading); margin: 8px 0 10px; }
  .ds-price span { font-size: 14px; font-weight: 500; color: var(--text-secondary); }
  .ds-banner { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-radius: calc(var(--radius) + 4px); padding: 28px; display: flex; align-items: center; justify-content: space-between; gap: 24px; flex-wrap: wrap; }
  .ds-banner p { color: var(--text-secondary); font-size: 15px; }
  .ds-editorial-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; flex-wrap: wrap; padding-top: 20px; border-top: 1px solid var(--border-subtle); }
  .ds-editorial-list { display: flex; flex-direction: column; }
  .ds-editorial-row { display: grid; grid-template-columns: 56px 260px 1fr; gap: 20px; padding: 22px 0; border-bottom: 1px solid var(--border-subtle); align-items: baseline; }
  .ds-editorial-row span { font-family: var(--font-mono); color: var(--accent); font-size: 13px; }
  .ds-editorial-row h3 { font-family: var(--font-heading); font-size: 20px; }
  .ds-editorial-row p { color: var(--text-secondary); font-size: 15px; }
  .ds-quote { background: var(--bg-surface); border: 1px solid var(--border-subtle); border-left: 3px solid var(--accent); border-radius: var(--radius); padding: 28px; font-family: var(--font-heading); font-size: 24px; line-height: 1.35; }
  .ds-quote footer { margin-top: 14px; font-family: var(--font-body); font-size: 14px; color: var(--text-secondary); }
  .ds-footer { border-top: 1px solid var(--border-subtle); padding: 28px 0; font-size: 13px; color: var(--text-secondary); }
  .ds-footer-inner { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
  @media (max-width: 780px) {
    .ds-links { display: none; }
    .ds-hero-split, .ds-grid-3, .ds-grid-2, .ds-bento, .ds-metrics, .ds-editorial-row { grid-template-columns: 1fr; }
    .ds-bento-wide { grid-column: span 1; }
  }
${customCss ? `\n/* Custom CSS da Direção (${escapeHtml(dirId)}) */\n${customCss}\n` : ''}
</style>
</head>
<body>
${bodyMarkup}
${interactiveBridge}
</body>
</html>`;
}

function generateTokensCss(tokens) {
  const safeTokens = tokens && typeof tokens === 'object' ? tokens : createDefaultDirections().A.tokens;
  const fonts = FONT_PAIRINGS[safeTokens.fontPairing] || FONT_PAIRINGS['inter-jakarta'];
  const radius = Number.isFinite(Number(safeTokens.radius)) ? Number(safeTokens.radius) : 10;

  return `/* Design Studio — Tokens Prontos (CSS Custom Properties + Tailwind CSS v4 @theme) */
@theme {
  --color-accent: ${safeTokens.accent};
  --color-canvas-light: ${safeTokens.light.bgCanvas};
  --color-surface-light: ${safeTokens.light.bgSurface};
  --color-canvas-dark: ${safeTokens.dark.bgCanvas};
  --color-surface-dark: ${safeTokens.dark.bgSurface};
  --font-heading: ${fonts.heading};
  --font-body: ${fonts.body};
  --font-mono: ${fonts.mono};
  --radius-control: ${radius}px;
}

:root {
  --bg-canvas: ${safeTokens.light.bgCanvas};
  --bg-surface: ${safeTokens.light.bgSurface};
  --bg-elevated: ${safeTokens.light.bgElevated};
  --text-primary: ${safeTokens.light.textPrimary};
  --text-secondary: ${safeTokens.light.textSecondary};
  --border-subtle: ${safeTokens.light.border};
  --accent: ${safeTokens.accent};
  --radius-base: ${radius}px;
  --font-heading: ${fonts.heading};
  --font-body: ${fonts.body};
  --font-mono: ${fonts.mono};
}

.dark,
[data-theme="dark"] {
  --bg-canvas: ${safeTokens.dark.bgCanvas};
  --bg-surface: ${safeTokens.dark.bgSurface};
  --bg-elevated: ${safeTokens.dark.bgElevated};
  --text-primary: ${safeTokens.dark.textPrimary};
  --text-secondary: ${safeTokens.dark.textSecondary};
  --border-subtle: ${safeTokens.dark.border};
}
`;
}

function generateDesignSystemMd(state) {
  const safe = state && typeof state === 'object' ? state : createInitialState();
  const dirKey = safe.activeDirection === 'MIX' ? 'A' : (safe.activeDirection || 'A');
  const dir = (safe.directions && safe.directions[dirKey]) || createDefaultDirections().A;
  const t = dir.tokens;
  const fonts = FONT_PAIRINGS[t.fontPairing] || FONT_PAIRINGS['inter-jakarta'];
  const resolvedPins = (Array.isArray(safe.pins) ? safe.pins : []).filter((p) => p && p.status === 'resolved');
  const openPins = (Array.isArray(safe.pins) ? safe.pins : []).filter((p) => p && p.status !== 'resolved');

  return `# 🎨 Contrato Visual Aprovado — ${safe.projectName}

> Gerado pelo **Design Studio Co-Pilot (Enterprise AI Suite)** em ${new Date().toISOString()}  
> **Direção Aprovada:** ${safe.activeDirection === 'MIX' ? `Composição Híbrida (Mix A/B/C)` : dir.label}  
> **Versões Iteradas:** ${(safe.versions || []).length} | **Rodada Atual:** #${safe.round || 1}

---

## 1. Contexto & Direção Criativa
- **Objetivo:** ${safe.brief?.objective || '-'}
- **Público-alvo:** ${safe.brief?.audience || '-'}
- **Tom Visual:** ${safe.brief?.mood || '-'}
- **Anti-referências (Proibido):** ${safe.brief?.antiReferences || '-'}

---

## 2. Tokens Oficiais Dual-Theme (Light & Dark)

| Token | ☀️ Modo Claro | 🌙 Modo Escuro |
| :--- | :--- | :--- |
| \`--bg-canvas\` | \`${t.light.bgCanvas}\` | \`${t.dark.bgCanvas}\` |
| \`--bg-surface\` | \`${t.light.bgSurface}\` | \`${t.dark.bgSurface}\` |
| \`--bg-elevated\` | \`${t.light.bgElevated}\` | \`${t.dark.bgElevated}\` |
| \`--text-primary\` | \`${t.light.textPrimary}\` | \`${t.dark.textPrimary}\` |
| \`--text-secondary\` | \`${t.light.textSecondary}\` | \`${t.dark.textSecondary}\` |
| \`--border-subtle\` | \`${t.light.border}\` | \`${t.dark.border}\` |
| \`--accent\` | \`${t.accent}\` | \`${t.accent}\` |

- **Tipografia Títulos:** \`${fonts.heading}\`
- **Tipografia Corpo:** \`${fonts.body}\`
- **Tipografia Monoespaçada:** \`${fonts.mono}\`
- **Raio Base:** \`${t.radius}px\` | **Densidade:** \`${t.density}\`

---

## 3. Mapa de Seções Aprovado
${safe.activeDirection === 'MIX'
  ? Object.entries(safe.mixMap || {}).map(([sec, d]) => `- **${sec}:** Direção \`${d}\``).join('\n')
  : `- Todas as seções seguem a **${dir.label}** (\`navbar\` → \`hero\` → \`features\` → \`pricing\` → \`footer\`).`}

---

## 4. Decisões de Revisão (Pinos & Feedback)
- **Pinos Resolvidos (${resolvedPins.length}):**
${resolvedPins.length ? resolvedPins.map((p) => `  - [${p.type}] \`${p.section}\` (${p.elementLabel}): ${p.text}${p.aiReply ? ` → *Resolução:* ${p.aiReply}` : ''}`).join('\n') : '  - Nenhum ajuste registrado ainda.'}
- **Pinos Abertos (${openPins.length}):**
${openPins.length ? openPins.map((p) => `  - [${p.type}] \`${p.section}\` (${p.elementLabel}): ${p.text}`).join('\n') : '  - Zero pendências abertas.'}

---

## 5. Artefatos Prontos para Implementação
- Tokens JSON: \`.design/tokens.json\`
- CSS Variables + Tailwind v4 \`@theme\`: \`.design/tokens.css\`
- Protótipo HTML Aprovado: \`.design/approved-prototype.html\`
`;
}

function createSnapshot(projectDir, label) {
  const state = loadState(projectDir);
  const nextNum = (Array.isArray(state.versions) ? state.versions.length : 0) + 1;
  const dirKey = state.activeDirection === 'MIX' ? 'A' : (state.activeDirection || 'A');
  const dir = state.directions[dirKey] || state.directions.A;
  const dirFile = getDirectionFilePath(projectDir, state.activeDirection || 'A');
  const fileHtml = dirFile && fs.existsSync(dirFile) ? fs.readFileSync(dirFile, 'utf-8') : null;
  const snap = {
    id: `v${nextNum}`,
    label: label || `v${nextNum} · Rodada #${state.round || 1}`,
    createdAt: new Date().toISOString(),
    activeDirection: state.activeDirection || 'A',
    tokens: JSON.parse(JSON.stringify(dir.tokens)),
    sections: JSON.parse(JSON.stringify(getComposedSections(state, state.activeDirection || 'A'))),
    customHtml: fileHtml || dir.customHtml || null,
    customCss: dir.customCss || '',
    summary: label || `Snapshot automático da direção ${state.activeDirection}`
  };
  if (!Array.isArray(state.versions)) state.versions = [];
  state.versions.push(snap);
  saveState(projectDir, state);
  return snap;
}

function exportApprovedArtifacts(projectDir) {
  const state = loadState(projectDir);
  const designDir = getDesignDir(projectDir);
  fs.mkdirSync(designDir, { recursive: true });

  const dirKey = state.activeDirection === 'MIX' ? 'A' : (state.activeDirection || 'A');
  const dir = state.directions[dirKey] || state.directions.A;

  const mdPath = path.join(designDir, 'DESIGN_SYSTEM.md');
  const jsonPath = path.join(designDir, 'tokens.json');
  const cssPath = path.join(designDir, 'tokens.css');
  const htmlPath = path.join(designDir, 'approved-prototype.html');

  const tokensPayload = {
    $schema: 'https://tr.designtokens.org/format/',
    projectName: state.projectName,
    approvedDirection: state.activeDirection,
    mixMap: state.mixMap,
    tokens: dir.tokens,
    fonts: FONT_PAIRINGS[dir.tokens.fontPairing] || FONT_PAIRINGS['inter-jakarta'],
    exportedAt: new Date().toISOString()
  };

  fs.writeFileSync(mdPath, generateDesignSystemMd(state), 'utf-8');
  fs.writeFileSync(jsonPath, JSON.stringify(tokensPayload, null, 2), 'utf-8');
  fs.writeFileSync(cssPath, generateTokensCss(dir.tokens), 'utf-8');
  fs.writeFileSync(htmlPath, renderCanvasHtml(state, { projectDir, direction: state.activeDirection, theme: state.activeTheme || 'dark', interactive: false }), 'utf-8');

  return {
    designSystemMd: mdPath,
    tokensJson: jsonPath,
    tokensCss: cssPath,
    approvedHtml: htmlPath
  };
}

module.exports = {
  FONT_PAIRINGS,
  escapeHtml,
  makeId,
  getDesignDir,
  getDirectionsDir,
  getDirectionFilePath,
  injectIntoHtmlDocument,
  createDefaultDirections,
  createInitialState,
  loadState,
  saveState,
  writeCompactFeedback,
  writeRoundTrigger,
  getComposedSections,
  renderCanvasHtml,
  generateTokensCss,
  generateDesignSystemMd,
  createSnapshot,
  exportApprovedArtifacts
};
