/**
 * html-doc.js — leitura e edição dos arquivos .design/directions/*.html (0 dependências).
 *
 * O HTML da direção é a única fonte da verdade: seções ([data-section]) e tokens
 * (<style id="ds-tokens">) são lidos dele, e a edição de um token grava nele.
 */

'use strict';

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);

// Famílias oferecidas na aba Tokens. O valor é o eixo aceito pela API css2 do Google Fonts.
const FONT_CATALOG = {
  'Archivo': 'wght@400;500;600;700;800',
  'Bricolage Grotesque': 'wght@400;500;600;700;800',
  'DM Sans': 'wght@400;500;600;700',
  'Figtree': 'wght@400;500;600;700',
  'Fraunces': 'wght@400;500;600;700',
  'Geist': 'wght@400;500;600;700',
  'Hanken Grotesk': 'wght@400;500;600;700',
  'IBM Plex Mono': 'wght@400;500;600',
  'IBM Plex Sans': 'wght@400;500;600;700',
  'IBM Plex Serif': 'wght@400;500;600',
  'Instrument Serif': 'ital@0;1',
  'Inter': 'wght@400;500;600;700',
  'JetBrains Mono': 'wght@400;500;600',
  'Manrope': 'wght@400;500;600;700;800',
  'Newsreader': 'wght@400;500;600',
  'Outfit': 'wght@400;500;600;700',
  'Plus Jakarta Sans': 'wght@400;500;600;700;800',
  'Sora': 'wght@400;500;600;700',
  'Source Serif 4': 'wght@400;500;600;700',
  'Work Sans': 'wght@400;500;600;700'
};

const REQUIRED_TOKENS = [
  '--bg-canvas', '--bg-surface', '--text-primary', '--text-secondary', '--border-subtle',
  '--accent', '--on-accent', '--radius', '--font-heading', '--font-body'
];

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function decodeEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
}

function getAttr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attrs);
  return m ? decodeEntities(m[1] ?? m[2] ?? m[3] ?? '') : null;
}

/** Percorre as tags do documento, ignorando comentários e o conteúdo de script/style. */
function* walkTags(html) {
  const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>/g;
  let m;
  while ((m = re.exec(html))) {
    if (!m[2]) continue;
    const tag = m[2].toLowerCase();
    yield { tag, closing: m[1] === '/', attrs: m[3] || '', start: m.index, end: re.lastIndex };
    if (m[1] !== '/' && /^(script|style|textarea|title)$/.test(tag)) {
      const close = new RegExp(`</${tag}\\s*>`, 'ig');
      close.lastIndex = re.lastIndex;
      const c = close.exec(html);
      re.lastIndex = c ? c.index : html.length;
    }
  }
}

/** Seções de primeiro nível, na ordem do documento: [{ id, label }]. */
function listSections(html) {
  const out = [];
  const seen = new Set();
  const stack = [];
  let insideDepth = -1;
  for (const t of walkTags(String(html || ''))) {
    if (t.closing) {
      const at = stack.lastIndexOf(t.tag);
      if (at === -1) continue;
      stack.length = at;
      if (insideDepth >= stack.length) insideDepth = -1;
      continue;
    }
    const id = insideDepth === -1 ? getAttr(t.attrs, 'data-section') : null;
    const selfClosed = VOID_TAGS.has(t.tag) || /\/\s*$/.test(t.attrs);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push({ id, label: getAttr(t.attrs, 'data-label') || id });
    }
    if (!selfClosed) {
      if (id) insideDepth = stack.length;
      stack.push(t.tag);
    }
  }
  return out;
}

function readTitle(html) {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(String(html || ''));
  return m ? decodeEntities(m[1]).replace(/\s+/g, ' ').trim().slice(0, 80) : '';
}

function readDescription(html) {
  for (const t of walkTags(String(html || ''))) {
    if (t.tag === 'meta' && (getAttr(t.attrs, 'name') || '').toLowerCase() === 'description') {
      return (getAttr(t.attrs, 'content') || '').slice(0, 200);
    }
    if (t.tag === 'body') break;
  }
  return '';
}

// ---------------------------------------------------------------------------
// Tokens
// ---------------------------------------------------------------------------

/** Blocos <style> onde os tokens vivem: #ds-tokens quando existe; senão, todos. */
function styleRanges(html) {
  const all = [];
  let open = null;
  for (const t of walkTags(html)) {
    if (t.tag !== 'style') continue;
    if (!t.closing) open = t;
    else if (open) {
      all.push({ id: getAttr(open.attrs, 'id'), start: open.end, end: t.start });
      open = null;
    }
  }
  const dedicated = all.filter((s) => s.id === 'ds-tokens');
  return dedicated.length ? dedicated : all;
}

function selectorTheme(selectorList) {
  let theme = null;
  for (const raw of selectorList.split(',')) {
    const s = raw.trim().replace(/["']/g, '').toLowerCase();
    if (/^(:root|html)?(\.dark|\[data-theme=dark\])$/.test(s)) return 'dark';
    if (/^(:root|html)$/.test(s) || /^(:root|html)?(\.light|\[data-theme=light\])$/.test(s)) theme = 'light';
  }
  return theme;
}

/** Declarações `--token: valor` dos seletores raiz, com a posição exata do valor no HTML. */
function tokenDeclarations(html) {
  const decls = [];
  for (const range of styleRanges(html)) {
    // Comentários e strings viram espaços do mesmo tamanho: preserva posições e evita chaves falsas.
    const css = html.slice(range.start, range.end);
    const blank = (s) => s.replace(/[^\n]/g, ' ');
    const noComments = css.replace(/\/\*[\s\S]*?\*\//g, blank);
    const scan = noComments.replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, blank);
    const stack = [];
    let segStart = 0;
    for (let i = 0; i < scan.length; i++) {
      const ch = scan[i];
      if (ch === '{') {
        stack.push({ prelude: noComments.slice(segStart, i).trim(), bodyStart: i + 1 });
        segStart = i + 1;
      } else if (ch === ';') {
        segStart = i + 1;
      } else if (ch === '}') {
        const block = stack.pop();
        segStart = i + 1;
        if (!block) continue;
        // Dentro de @media/@supports o valor é condicional: não é o token do tema.
        if (stack.some((b) => !/^@layer\b/i.test(b.prelude))) continue;
        const theme = selectorTheme(block.prelude);
        if (!theme) continue;
        const re = /(--[\w-]+)\s*:([^;]*)/g;
        const body = scan.slice(block.bodyStart, i);
        let m;
        while ((m = re.exec(body))) {
          const valueStart = block.bodyStart + m.index + m[0].length - m[2].length;
          const rawValue = noComments.slice(valueStart, valueStart + m[2].length);
          const value = rawValue.trim();
          if (!value) continue;
          const start = range.start + valueStart + rawValue.indexOf(value);
          decls.push({ theme, name: m[1], value, start, end: start + value.length });
        }
      }
    }
  }
  return decls;
}

/** { light: {...}, dark: {...}, hasDark, missing: [...] } — o escuro herda o que não redefine. */
function readTokens(html) {
  const light = {};
  const darkOwn = {};
  for (const d of tokenDeclarations(String(html || ''))) {
    (d.theme === 'dark' ? darkOwn : light)[d.name] = d.value;
  }
  const dark = { ...light, ...darkOwn };
  return {
    light,
    dark,
    hasDark: Object.keys(darkOwn).length > 0,
    missing: REQUIRED_TOKENS.filter((n) => !light[n])
  };
}

function isSafeTokenValue(value) {
  return typeof value === 'string'
    && value.trim().length > 0
    && value.length <= 200
    && !/[;{}<>\\\n\r]|\/\*|url\s*\(|@import/i.test(value);
}

/** Grava o valor de um token no HTML. Retorna null se o token não existir ou o valor for inválido. */
function writeToken(html, theme, name, value) {
  if (!isSafeTokenValue(value)) return null;
  const same = tokenDeclarations(html).filter((d) => d.name === name);
  const own = same.filter((d) => d.theme === (theme === 'dark' ? 'dark' : 'light'));
  const target = (own.length ? own : same).pop();
  if (!target) return null;
  return html.slice(0, target.start) + value.trim() + html.slice(target.end);
}

// ---------------------------------------------------------------------------
// Contraste
// ---------------------------------------------------------------------------

function parseColor(value) {
  const v = String(value || '').trim();
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (m) {
    const h = m[1].length === 3 ? m[1].replace(/./g, '$&$&') : m[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  }
  m = /^rgb\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)\s*\)$/i.exec(v);
  return m ? m.slice(1, 4).map(Number) : null;
}

function contrastRatio(a, b) {
  const x = parseColor(a);
  const y = parseColor(b);
  if (!x || !y) return null;
  const lum = (c) => {
    const [r, g, bl] = c.map((n) => {
      const s = n / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return Math.floor(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

const CONTRAST_PAIRS = [
  ['--text-primary', '--bg-canvas'],
  ['--text-primary', '--bg-surface'],
  ['--text-secondary', '--bg-canvas'],
  ['--text-secondary', '--bg-surface'],
  ['--on-accent', '--accent']
];

/** Mede os pares de tokens nos dois temas. ratio null = cor que não dá para medir aqui (oklch, alpha). */
function checkContrast(tokens) {
  const out = [];
  for (const theme of ['light', 'dark']) {
    if (theme === 'dark' && !tokens.hasDark) continue;
    for (const [fg, bg] of CONTRAST_PAIRS) {
      const a = tokens[theme][fg];
      const b = tokens[theme][bg];
      if (!a || !b) continue;
      const ratio = contrastRatio(a, b);
      out.push({ theme, fg, bg, ratio, ok: ratio === null ? null : ratio >= 4.5 });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Preparação do documento para preview/exportação
// ---------------------------------------------------------------------------

function firstFamily(stack) {
  return String(stack || '').split(',')[0].trim().replace(/^["']|["']$/g, '');
}

/** Carrega as fontes do catálogo que os tokens usam e o documento ainda não pede. */
function fontLinks(html) {
  const { light } = readTokens(html);
  const families = new Set(Object.keys(light).filter((n) => n.startsWith('--font')).map((n) => firstFamily(light[n])));
  return [...families]
    .filter((f) => FONT_CATALOG[f] && !new RegExp(`family=${f.replace(/ /g, '(?:\\+|%20)')}(?:[:&"'])`, 'i').test(html))
    .map((f) => `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=${f.replace(/ /g, '+')}:${FONT_CATALOG[f]}&display=swap" />`)
    .join('\n');
}

function applyTheme(html, theme) {
  const dark = theme !== 'light';
  return html.replace(/<html\b((?:"[^"]*"|'[^']*'|[^'">])*)>/i, (_all, attrs) => {
    const classes = (getAttr(attrs, 'class') || '').split(/\s+/).filter((c) => c && c !== 'dark' && c !== 'light');
    if (dark) classes.push('dark');
    const rest = attrs.replace(/\s(?:class|data-theme)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+)/gi, '');
    const cls = classes.length ? ` class="${escapeHtml(classes.join(' '))}"` : '';
    return `<html${rest}${cls} data-theme="${dark ? 'dark' : 'light'}">`;
  });
}

function insertBefore(html, closeTag, snippet) {
  const at = html.toLowerCase().lastIndexOf(closeTag);
  return at === -1 ? html + snippet : html.slice(0, at) + snippet + '\n' + html.slice(at);
}

function insertHeadStart(html, snippet) {
  return /<head\b[^>]*>/i.test(html) ? html.replace(/<head\b[^>]*>/i, (m) => `${m}\n${snippet}`) : `${snippet}\n${html}`;
}

function prepareDocument(rawHtml, { theme = 'dark', headStart = '', bodyEnd = '' } = {}) {
  let html = applyTheme(String(rawHtml || ''), theme);
  const links = fontLinks(html);
  if (links) html = /<\/head>/i.test(html) ? html.replace(/<\/head>/i, () => `${links}\n</head>`) : `${links}\n${html}`;
  if (headStart) html = insertHeadStart(html, headStart);
  if (bodyEnd) html = insertBefore(html, '</body>', bodyEnd);
  return html;
}

module.exports = {
  FONT_CATALOG,
  REQUIRED_TOKENS,
  escapeHtml,
  listSections,
  readTitle,
  readDescription,
  readTokens,
  writeToken,
  isSafeTokenValue,
  parseColor,
  contrastRatio,
  checkContrast,
  prepareDocument
};
