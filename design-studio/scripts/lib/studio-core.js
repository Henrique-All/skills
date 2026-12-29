/**
 * studio-core.js — estado, preview, versões e exportação do Design Studio (0 dependências).
 *
 * Em .design/:
 *   brief.md                      contexto e direção criativa, escrito pela IA
 *   directions/{A,B,C,current}.html  o design (fonte da verdade de layout e tokens)
 *   versions/vN/*.html            cópias dos arquivos acima
 *   state.json                    conversa, pinos, rodada e seleção atual — nunca o design
 *   feedback.json                 resumo da rodada para a IA
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const doc = require('./html-doc');
const { STORAGE_SHIM, bridgeScript, mixScript, isolateScript } = require('./bridge');

const { escapeHtml } = doc;
const DIRECTION_IDS = ['A', 'B', 'C'];
const FILE_IDS = ['CURRENT', ...DIRECTION_IDS];
const VIEW_IDS = [...FILE_IDS, 'MIX'];
const LISTENER_TTL_MS = 4000;

class StudioError extends Error {
  constructor(message, details = {}) {
    super(message);
    this.name = 'StudioError';
    this.details = details;
  }
}

const makeId = (prefix) => `${prefix}_${crypto.randomBytes(4).toString('hex')}`;
const getDesignDir = (projectDir) => path.join(path.resolve(projectDir || process.cwd()), '.design');
const getDirectionsDir = (projectDir) => path.join(getDesignDir(projectDir), 'directions');
const fileNameFor = (id) => (id === 'CURRENT' ? 'current.html' : `${id}.html`);

function getDirectionFilePath(projectDir, id, versionId = null) {
  if (!FILE_IDS.includes(id)) return null;
  if (versionId === null) return path.join(getDirectionsDir(projectDir), fileNameFor(id));
  if (!/^v\d+$/.test(versionId)) return null;
  return path.join(getDesignDir(projectDir), 'versions', versionId, fileNameFor(id));
}

function readDirection(projectDir, id, versionId = null) {
  const file = getDirectionFilePath(projectDir, id, versionId);
  if (!file) return null;
  try {
    const html = fs.readFileSync(file, 'utf-8');
    return html.trim() ? html : null;
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Grava num arquivo temporário e renomeia: quem lê nunca vê o arquivo pela metade. */
function writeFileAtomic(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, 'utf-8');
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, file);
      return;
    } catch (err) {
      // No Windows o rename falha enquanto outro processo lê o destino.
      if (attempt >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) {
        fs.rmSync(tmp, { force: true });
        throw err;
      }
      sleep(15);
    }
  }
}

// ---------------------------------------------------------------------------
// Estado
// ---------------------------------------------------------------------------

function createInitialState(projectName) {
  return {
    schemaVersion: '2.0.0',
    projectName: String(projectName || 'Meu projeto').trim().slice(0, 80) || 'Meu projeto',
    activeDirection: 'A',
    activeTheme: 'light',
    round: 1,
    triggerSeq: 0,
    deliveredSeq: 0,
    deliveredPinIds: [],
    waitingForAi: false,
    mixMap: {},
    mixBase: 'A',
    pins: [],
    messages: [],
    versions: []
  };
}

/** Estados da v1 guardavam o design dentro do JSON; o que for HTML próprio vira arquivo. */
function migrateState(projectDir, old, fallbackName) {
  if (old.schemaVersion === '2.0.0') return old;
  const next = createInitialState(old.projectName || fallbackName);
  for (const key of ['activeDirection', 'activeTheme', 'round', 'triggerSeq', 'waitingForAi']) {
    if (old[key] !== undefined) next[key] = old[key];
  }
  next.deliveredSeq = old.waitingForAi ? Math.max((old.triggerSeq || 1) - 1, 0) : (old.triggerSeq || 0);
  next.pins = Array.isArray(old.pins) ? old.pins : [];
  next.messages = Array.isArray(old.messages) ? old.messages : [];
  const isDocument = (h) => typeof h === 'string' && /<html\b/i.test(h);
  const saveIfMissing = (file, html) => { if (isDocument(html) && !fs.existsSync(file)) writeFileAtomic(file, html); };
  for (const id of DIRECTION_IDS) saveIfMissing(getDirectionFilePath(projectDir, id), old.directions?.[id]?.customHtml);
  saveIfMissing(getDirectionFilePath(projectDir, 'CURRENT'), old.currentReferenceHtml);
  for (const v of Array.isArray(old.versions) ? old.versions : []) {
    if (!isDocument(v.customHtml) || !/^v\d+$/.test(v.id)) continue;
    const id = DIRECTION_IDS.includes(v.activeDirection) ? v.activeDirection : 'A';
    saveIfMissing(getDirectionFilePath(projectDir, id, v.id), v.customHtml);
    next.versions.push({ id: v.id, label: v.label, createdAt: v.createdAt, round: next.round, directions: [id] });
  }
  return next;
}

function parseStateFile(file) {
  const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError('estado inválido');
  return parsed;
}

function loadState(projectDir, defaultName) {
  const designDir = getDesignDir(projectDir);
  const statePath = path.join(designDir, 'state.json');
  const backupPath = path.join(designDir, 'state.backup.json');
  const name = defaultName || path.basename(path.resolve(projectDir || process.cwd()));

  if (!fs.existsSync(statePath)) {
    const fresh = createInitialState(name);
    saveState(projectDir, fresh);
    return fresh;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const raw = parseStateFile(statePath);
      const state = migrateState(projectDir, raw, name);
      if (state !== raw) saveState(projectDir, state);
      return state;
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
      sleep(20); // outro programa pode estar no meio da gravação
    }
  }
  // Ilegível de verdade: guarda o original e volta para a última gravação boa.
  fs.copyFileSync(statePath, path.join(designDir, `state.corrompido-${Date.now()}.json`));
  let recovered;
  try {
    recovered = migrateState(projectDir, parseStateFile(backupPath), name);
  } catch {
    recovered = createInitialState(name);
  }
  saveState(projectDir, recovered);
  return recovered;
}

function saveState(projectDir, state) {
  const designDir = getDesignDir(projectDir);
  const json = JSON.stringify(state, null, 2);
  writeFileAtomic(path.join(designDir, 'state.json'), json);
  writeFileAtomic(path.join(designDir, 'state.backup.json'), json);
  writeFileAtomic(path.join(designDir, 'feedback.json'), JSON.stringify(buildFeedback(projectDir, state), null, 2));
}

/** Lê, altera e grava sob trava: o servidor e a CLI escrevem no mesmo arquivo. */
function updateState(projectDir, mutate) {
  const lock = path.join(getDesignDir(projectDir), '.lock');
  fs.mkdirSync(path.dirname(lock), { recursive: true });
  const deadline = Date.now() + 3000;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      break;
    } catch (err) {
      if (!['EEXIST', 'EPERM', 'EACCES'].includes(err.code)) throw err;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      if (age > 5000) { fs.rmSync(lock, { recursive: true, force: true }); continue; } // processo morreu com a trava
      if (Date.now() > deadline) throw new StudioError('O estado do Studio está ocupado. Tente de novo.');
      sleep(10);
    }
  }
  try {
    const state = loadState(projectDir);
    const result = mutate(state);
    saveState(projectDir, state);
    return result === undefined ? state : result;
  } finally {
    fs.rmSync(lock, { recursive: true, force: true });
  }
}

// ---------------------------------------------------------------------------
// Rodadas: entrega do feedback para a IA
// ---------------------------------------------------------------------------

const openPinsOf = (state) => state.pins.filter((p) => p.status !== 'resolved');

function buildFeedback(projectDir, state) {
  return {
    projectName: state.projectName,
    round: state.round,
    activeDirection: state.activeDirection,
    activeTheme: state.activeTheme,
    activeFile: FILE_IDS.includes(state.activeDirection)
      ? path.relative(path.resolve(projectDir || process.cwd()), getDirectionFilePath(projectDir, state.activeDirection)).split(path.sep).join('/')
      : null,
    mix: { base: state.mixBase, sections: state.mixMap },
    openPinsCount: openPinsOf(state).length,
    openPins: openPinsOf(state).map((p) => ({
      id: p.id,
      direction: p.direction,
      type: p.type,
      section: p.section,
      selector: p.selector,
      elementLabel: p.elementLabel,
      comment: p.text
    })),
    userMessages: state.messages.filter((m) => m.role === 'user').slice(-10)
      .map((m) => ({ id: m.id, round: m.round, text: m.text, createdAt: m.createdAt })),
    updatedAt: new Date().toISOString()
  };
}

const hasUndelivered = (state) => state.triggerSeq > state.deliveredSeq;

/** Entrega a rodada e registra o que a IA viu: só isso poderá ser resolvido depois. */
function deliverFeedback(projectDir) {
  return updateState(projectDir, (state) => {
    state.deliveredSeq = state.triggerSeq;
    state.deliveredPinIds = openPinsOf(state).map((p) => p.id);
    return buildFeedback(projectDir, state);
  });
}

function sendRound(projectDir, text) {
  return updateState(projectDir, (state) => {
    if (text) {
      state.messages.push({ id: makeId('msg'), role: 'user', text: text.slice(0, 4000), createdAt: new Date().toISOString(), round: state.round });
    }
    state.triggerSeq += 1;
    state.waitingForAi = true;
  });
}

function resolvePins(projectDir, { reply, ids = null }) {
  return updateState(projectDir, (state) => {
    const target = new Set(ids || state.deliveredPinIds);
    const resolved = openPinsOf(state).filter((p) => target.has(p.id));
    for (const pin of resolved) {
      pin.status = 'resolved';
      pin.aiReply = reply;
    }
    state.messages.push({ id: makeId('msg'), role: 'assistant', text: reply, createdAt: new Date().toISOString(), round: state.round });
    state.round += 1;
    state.waitingForAi = hasUndelivered(state);
    state.deliveredPinIds = state.deliveredPinIds.filter((id) => !target.has(id));
    return { resolved: resolved.length, stillOpen: openPinsOf(state).length, round: state.round, pending: state.waitingForAi };
  });
}

const listenerPath = (projectDir) => path.join(getDesignDir(projectDir), '.listening');

function setListening(projectDir, on) {
  if (on) {
    fs.mkdirSync(getDesignDir(projectDir), { recursive: true });
    fs.writeFileSync(listenerPath(projectDir), String(process.pid));
  } else {
    fs.rmSync(listenerPath(projectDir), { force: true });
  }
}

function isListening(projectDir) {
  try {
    return Date.now() - fs.statSync(listenerPath(projectDir)).mtimeMs < LISTENER_TTL_MS;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Direções, Mix e preview
// ---------------------------------------------------------------------------

function describeDirections(projectDir) {
  const out = {};
  for (const id of FILE_IDS) {
    const html = readDirection(projectDir, id);
    if (!html) {
      out[id] = { id, ready: false };
      continue;
    }
    const tokens = doc.readTokens(html);
    out[id] = {
      id,
      ready: true,
      title: doc.readTitle(html),
      description: doc.readDescription(html),
      sections: doc.listSections(html),
      tokens,
      contrast: doc.checkContrast(tokens)
    };
  }
  return out;
}

/** Seções do Mix: ordem da direção base, seguida das que só existem nas outras. */
function resolveMix(state, directions) {
  const ready = DIRECTION_IDS.filter((id) => directions[id].ready && directions[id].sections.length);
  if (!ready.length) return { base: null, sections: [] };
  const base = ready.includes(state.mixBase) ? state.mixBase : ready[0];
  const sections = [];
  for (const id of [base, ...ready.filter((d) => d !== base)]) {
    for (const s of directions[id].sections) {
      if (sections.some((x) => x.id === s.id)) continue;
      const options = ready.filter((d) => directions[d].sections.some((x) => x.id === s.id));
      const wanted = state.mixMap[s.id];
      const from = wanted === 'NONE' || options.includes(wanted) ? wanted : (options.includes(base) ? base : 'NONE');
      sections.push({ id: s.id, label: s.label, options, from });
    }
  }
  return { base, sections };
}

function waitingPage(state, id, theme) {
  const dark = theme !== 'light';
  const what = id === 'MIX'
    ? 'O Mix aparece quando houver direções prontas com seções marcadas.'
    : id === 'CURRENT' ? 'A tela atual do projeto ainda não foi reproduzida.' : `A direção ${id} ainda não foi desenhada.`;
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>Aguardando</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-content:center;padding:32px;font:400 22px/1.5 system-ui,sans-serif;background:${dark ? '#161716' : '#f3f3f1'};color:${dark ? '#b4b6b1' : '#565852'}}
  main{max-width:30em}h1{margin:0 0 8px;font-size:32px;line-height:1.2;font-weight:600;color:${dark ? '#f1f2ef' : '#1b1c1a'}}p{margin:0}
</style></head>
<body data-studio-empty><main><h1>${escapeHtml(what)}</h1><p>Esta área atualiza sozinha assim que a IA salvar o arquivo de ${escapeHtml(state.projectName)}.</p></main></body></html>`;
}

function renderMix(projectDir, state, { theme, interactive }) {
  const { sections } = resolveMix(state, describeDirections(projectDir));
  const chosen = sections.filter((s) => s.from !== 'NONE');
  if (!chosen.length) return null;
  // Cada seção roda no próprio documento: CSS e scripts de uma direção não vazam para a outra.
  const frames = chosen.map((s) => {
    const inner = doc.prepareDocument(readDirection(projectDir, s.from), {
      theme,
      headStart: STORAGE_SHIM,
      bodyEnd: isolateScript(s.id) + (interactive ? bridgeScript(true) : '')
    });
    return `<iframe data-mix-section="${escapeHtml(s.id)}" title="${escapeHtml(`${s.label} — direção ${s.from}`)}" srcdoc="${escapeHtml(inner)}"></iframe>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="pt-BR"${theme === 'light' ? ' data-theme="light"' : ' class="dark" data-theme="dark"'}>
<head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" /><title>${escapeHtml(state.projectName)} — Mix</title>
<style>html,body{margin:0}iframe{display:block;width:100%;height:600px;border:0}</style></head>
<body>
${frames}
${mixScript()}
</body></html>`;
}

function renderPreview(projectDir, { id = 'A', theme = 'light', version = null, interactive = false } = {}) {
  const state = loadState(projectDir);
  if (id === 'MIX') return renderMix(projectDir, state, { theme, interactive }) || waitingPage(state, id, theme);
  const html = readDirection(projectDir, id, version);
  if (!html) return waitingPage(state, id, theme);
  return doc.prepareDocument(html, { theme, headStart: STORAGE_SHIM, bodyEnd: interactive ? bridgeScript() : '' });
}

function setToken(projectDir, { direction, theme, name, value }) {
  const html = DIRECTION_IDS.includes(direction) ? readDirection(projectDir, direction) : null;
  if (!html) throw new StudioError('Essa direção ainda não foi desenhada.');
  if (!doc.isSafeTokenValue(value)) throw new StudioError('Valor inválido para o token.');
  const next = doc.writeToken(html, theme, name, value);
  if (next === null) throw new StudioError(`O token ${name} não existe na direção ${direction}.`);
  writeFileAtomic(getDirectionFilePath(projectDir, direction), next);
}

// ---------------------------------------------------------------------------
// Versões
// ---------------------------------------------------------------------------

function createSnapshot(projectDir, label) {
  const files = FILE_IDS.map((id) => [id, readDirection(projectDir, id)]).filter(([, html]) => html);
  if (!files.some(([id]) => id !== 'CURRENT')) throw new StudioError('Ainda não há direção desenhada para guardar.');
  return updateState(projectDir, (state) => {
    const num = state.versions.reduce((max, v) => Math.max(max, Number(v.id.slice(1)) || 0), 0) + 1;
    const snap = {
      id: `v${num}`,
      label: (label || `Rodada ${state.round}`).slice(0, 80),
      createdAt: new Date().toISOString(),
      round: state.round,
      directions: files.map(([id]) => id)
    };
    for (const [id, html] of files) writeFileAtomic(getDirectionFilePath(projectDir, id, snap.id), html);
    state.versions.push(snap);
    return snap;
  });
}

// ---------------------------------------------------------------------------
// Exportação
// ---------------------------------------------------------------------------

const isColor = (v) => /^(#[0-9a-f]{3,8}$|(rgb|hsl|oklch|oklab|lab|lch|color|color-mix)\()/i.test(v);

/** Nome do token no Tailwind v4, ou null quando ele não gera utilitário. */
function themeName(name, value) {
  const base = name.slice(2);
  if (/^(color|text|font|radius|shadow)-/.test(base) && !isColor(value) && !base.startsWith('font-') && !base.startsWith('shadow-')) return null;
  if (base.startsWith('font-')) return { 'font-heading': '--font-display', 'font-body': '--font-sans', 'font-mono': '--font-code' }[base] || `--font-ds-${base.slice(5)}`;
  if (base === 'radius') return '--radius-base';
  if (base.startsWith('shadow-')) return `--shadow-ds-${base.slice(7)}`;
  return isColor(value) ? `--color-${base.replace(/^color-/, '').replace(/^bg-/, '')}` : null;
}

function generateTokensCss(tokens) {
  const block = (sel, entries) => `${sel} {\n${entries.map(([k, v]) => `  ${k}: ${v};`).join('\n')}\n}`;
  const used = new Set(Object.keys(tokens.light));
  const mapped = [];
  for (const [name, value] of Object.entries(tokens.light)) {
    const target = themeName(name, value);
    if (!target || used.has(target)) continue;
    used.add(target);
    mapped.push([target, `var(${name})`]);
  }
  const darkOnly = Object.entries(tokens.dark).filter(([k, v]) => tokens.light[k] !== v);
  return [
    '/* Gerado pelo Design Studio a partir da direção aprovada. */',
    '@custom-variant dark (&:where(.dark, .dark *, [data-theme="dark"], [data-theme="dark"] *));',
    block(':root', Object.entries(tokens.light)),
    darkOnly.length ? block('.dark,\n[data-theme="dark"]', darkOnly) : '',
    '/* "inline" faz os utilitários lerem as variáveis acima e acompanharem o tema. */',
    block('@theme inline', mapped)
  ].filter(Boolean).join('\n\n') + '\n';
}

const cell = (v) => (v === undefined ? '—' : `\`${String(v).replace(/\|/g, '\\|')}\``);

function generateDesignSystemMd(projectDir, state, { source, info, mix }) {
  const { tokens, contrast } = info;
  let brief = '';
  try { brief = fs.readFileSync(path.join(getDesignDir(projectDir), 'brief.md'), 'utf-8').trim(); } catch { /* opcional */ }
  const pin = (p) => `- **${p.section}** (${p.elementLabel}): ${p.text}${p.aiReply ? ` — ${p.aiReply}` : ''}`;
  const resolved = state.pins.filter((p) => p.status === 'resolved');
  const open = openPinsOf(state).filter((p) => p.type !== 'approve');
  const names = [...new Set([...Object.keys(tokens.light), ...Object.keys(tokens.dark)])];
  const sections = mix
    ? mix.sections.filter((s) => s.from !== 'NONE').map((s) => `- \`${s.id}\` (${s.label}): direção ${s.from}`)
    : info.sections.map((s) => `- \`${s.id}\` (${s.label})`);

  return `# Contrato visual — ${state.projectName}

- **Direção aprovada:** ${mix ? `Mix, com tokens da direção ${source}` : `${source}${info.title ? ` — ${info.title}` : ''}`}
- **Exportado em:** ${new Date().toISOString()}
- **Rodadas:** ${state.round} · **Versões guardadas:** ${state.versions.length}

## Contexto
${brief || '_Sem `.design/brief.md`._'}

## Tokens
Lidos do HTML aprovado (\`directions/${source}.html\`).

| Token | Claro | Escuro |
| :--- | :--- | :--- |
${names.map((n) => `| \`${n}\` | ${cell(tokens.light[n])} | ${cell(tokens.dark[n])} |`).join('\n')}

### Contraste dos pares principais
${contrast.map((c) => `- ${c.theme === 'light' ? 'Claro' : 'Escuro'}: \`${c.fg}\` sobre \`${c.bg}\` — ${c.ratio === null ? 'não medido (formato de cor)' : `${c.ratio}:1 ${c.ok ? '(passa em AA)' : '(abaixo de 4,5:1)'}`}`).join('\n')}

## Seções
${sections.join('\n') || '- Nenhuma seção marcada com `data-section`.'}

## Decisões da revisão
${resolved.map(pin).join('\n') || '- Nenhum comentário resolvido.'}

## Pendências
${open.map(pin).join('\n') || '- Nenhuma.'}

## Arquivos
- \`tokens.json\` e \`tokens.css\` (variáveis CSS + Tailwind v4 \`@theme\`)
- \`approved-prototype.html\`: referência visual${mix ? '. No Mix, cada seção está num iframe; reescreva como uma página só ao implementar' : ''}
`;
}

function exportApprovedArtifacts(projectDir) {
  const state = loadState(projectDir);
  const directions = describeDirections(projectDir);
  const id = state.activeDirection;
  if (id === 'CURRENT') throw new StudioError('“Atual” é só a referência. Escolha A, B, C ou o Mix para aprovar.');
  const mix = id === 'MIX' ? resolveMix(state, directions) : null;
  const source = mix ? mix.base : id;
  const info = source && directions[source];
  if (!info || !info.ready || (mix && !mix.sections.some((s) => s.from !== 'NONE'))) {
    throw new StudioError(`A direção ${id === 'MIX' ? 'Mix' : id} ainda não foi desenhada.`);
  }
  // Sem os tokens no HTML não há o que exportar: inventar um padrão geraria um contrato falso.
  if (info.tokens.missing.length) {
    throw new StudioError(`A direção ${source} não declara todos os tokens em <style id="ds-tokens">.`, { missing: info.tokens.missing, direction: source });
  }

  const dir = getDesignDir(projectDir);
  const files = {
    designSystemMd: path.join(dir, 'DESIGN_SYSTEM.md'),
    tokensJson: path.join(dir, 'tokens.json'),
    tokensCss: path.join(dir, 'tokens.css'),
    approvedHtml: path.join(dir, 'approved-prototype.html')
  };
  const prototype = mix
    ? renderMix(projectDir, state, { theme: state.activeTheme, interactive: false })
    : doc.prepareDocument(readDirection(projectDir, id), { theme: state.activeTheme });
  writeFileAtomic(files.designSystemMd, generateDesignSystemMd(projectDir, state, { source, info, mix }));
  writeFileAtomic(files.tokensJson, JSON.stringify({
    projectName: state.projectName,
    approvedDirection: id,
    tokensFrom: source,
    mix: mix ? Object.fromEntries(mix.sections.map((s) => [s.id, s.from])) : null,
    light: info.tokens.light,
    dark: info.tokens.dark,
    exportedAt: new Date().toISOString()
  }, null, 2));
  writeFileAtomic(files.tokensCss, generateTokensCss(info.tokens));
  writeFileAtomic(files.approvedHtml, prototype);

  const warnings = info.contrast.filter((c) => c.ok === false)
    .map((c) => `Contraste ${c.ratio}:1 no tema ${c.theme === 'light' ? 'claro' : 'escuro'} (${c.fg} sobre ${c.bg}); o mínimo é 4,5:1.`);
  if (!info.tokens.hasDark) warnings.push('A direção não define tema escuro.');
  const pending = openPinsOf(state).filter((p) => p.type !== 'approve').length;
  if (pending) warnings.push(`${pending} comentário(s) ainda em aberto.`);
  return { files, warnings };
}

module.exports = {
  DIRECTION_IDS,
  VIEW_IDS,
  StudioError,
  makeId,
  getDesignDir,
  getDirectionsDir,
  getDirectionFilePath,
  readDirection,
  writeFileAtomic,
  loadState,
  updateState,
  hasUndelivered,
  deliverFeedback,
  sendRound,
  resolvePins,
  setListening,
  isListening,
  describeDirections,
  resolveMix,
  renderPreview,
  setToken,
  createSnapshot,
  generateTokensCss,
  exportApprovedArtifacts
};
