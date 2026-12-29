#!/usr/bin/env node
/**
 * test/validate.js — testes da skill design-studio: arquivos, leitura/edição do HTML,
 * estado, servidor real em porta efêmera, CLI e exportação.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const assert = require('assert');
const { execFileSync, spawn, spawnSync } = require('child_process');

const skillDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(skillDir, '..');
const cli = path.join(skillDir, 'scripts', 'studio-cli.js');
const { createStudioServer } = require('../scripts/studio-server');
const core = require('../scripts/lib/studio-core');
const doc = require('../scripts/lib/html-doc');

const page = (name, { accent = '#7a1f3d', extra = '', sections = ['topo', 'fila'] } = {}) => `<!DOCTYPE html>
<html lang="pt-BR" class="app"><head><meta charset="UTF-8" /><title>${name}</title><meta name="description" content="Aposta de ${name}" />
<style id="ds-tokens">
  /* --accent: #000000; } */
  :root { --bg-canvas: #ffffff; --bg-surface: #f4f4f4; --text-primary: #111111; --text-secondary: #555555;
    --border-subtle: #dddddd; --accent: ${accent}; --on-accent: #ffffff; --radius: 6px;
    --font-heading: "Archivo", sans-serif; --font-body: "Minha Fonte; {x}", sans-serif${extra} }
  @media (max-width: 600px) { :root { --radius: 2px; } }
  html.dark { --bg-canvas: #101010; --bg-surface: #1a1a1a; --text-primary: #f0f0f0; --text-secondary: #b0b0b0; --accent: #ffb3c7; --on-accent: #111111 }
</style></head>
<body>${sections.map((s) => `<section data-section="${s}" data-label="Seção ${s}"><h2>${name} ${s}</h2><img src="data:,"><div data-section="aninhada">x</div></section>`).join('\n')}</body></html>`;

const tmpDirs = [];
function project(files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-studio-'));
  tmpDirs.push(dir);
  core.loadState(dir, 'Acme');
  for (const [id, html] of Object.entries(files)) core.writeFileAtomic(core.getDirectionFilePath(dir, id), html);
  return dir;
}

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('arquivos e instruções da skill', () => {
  for (const f of ['SKILL.md', 'install.js', 'design-studio.mdc', 'AGENTS.md', 'README.md', 'package.json', 'references/art-direction-playbook.md', 'scripts/studio-ui.html', 'scripts/visual-check.js']) {
    assert(fs.existsSync(path.join(skillDir, f)), `ausente: ${f}`);
  }
  assert.match(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf-8'), /^---\r?\nname: design-studio\r?\n/);
  if (fs.existsSync(path.join(repoRoot, 'plugin.json'))) assert(fs.existsSync(path.join(repoRoot, 'agents', 'design-director.agent.md')));
  // O playbook promete os tokens que a exportação exige.
  const playbook = fs.readFileSync(path.join(skillDir, 'references', 'art-direction-playbook.md'), 'utf-8');
  for (const t of doc.REQUIRED_TOKENS) assert(playbook.includes(t), `playbook não cita ${t}`);
});

test('UI: sem CSS "font ... inherit" inválido e sem emoji', () => {
  const ui = fs.readFileSync(path.join(skillDir, 'scripts', 'studio-ui.html'), 'utf-8');
  assert.doesNotMatch(ui, /font:\s*[^;]+\s+inherit/);
  assert.doesNotMatch(ui, /\p{Emoji_Presentation}/u);
});

test('lê tokens dos dois temas e ignora comentário, string e @media', () => {
  const t = doc.readTokens(page('A'));
  assert.strictEqual(t.light['--accent'], '#7a1f3d');
  assert.strictEqual(t.dark['--accent'], '#ffb3c7');
  assert.strictEqual(t.light['--radius'], '6px');
  assert.strictEqual(t.dark['--radius'], '6px', 'o escuro herda o que não redefine');
  assert.strictEqual(t.light['--font-body'], '"Minha Fonte; {x}", sans-serif');
  assert.deepStrictEqual(t.missing, []);
  assert.strictEqual(doc.readTokens('<html><style>.dark .card{--accent:#fff}</style></html>').hasDark, false);
});

test('grava token só no tema pedido e recusa valor perigoso', () => {
  const next = doc.writeToken(page('A'), 'dark', '--accent', '#00ff00');
  assert.strictEqual(doc.readTokens(next).dark['--accent'], '#00ff00');
  assert.strictEqual(doc.readTokens(next).light['--accent'], '#7a1f3d');
  assert.strictEqual(next.length, page('A').length);
  for (const bad of ['red;}', '</style><script>', 'url(http://x)', '', 'a\nb']) assert.strictEqual(doc.writeToken(page('A'), 'light', '--accent', bad), null, bad);
});

test('lista só seções de primeiro nível', () => {
  assert.deepStrictEqual(doc.listSections(page('A')).map((s) => s.id), ['topo', 'fila']);
  assert.deepStrictEqual(doc.listSections('<!-- <p data-section="x"> --><script>"<b data-section=y>"</script><p data-section=z>').map((s) => s.id), ['z']);
});

test('contraste', () => {
  assert.strictEqual(doc.contrastRatio('#000', '#ffffff'), 21);
  assert.strictEqual(doc.contrastRatio('oklch(0.5 0 0)', '#fff'), null);
  const low = doc.checkContrast(doc.readTokens(page('A', { accent: '#10b981' })));
  assert(low.some((c) => c.theme === 'light' && c.bg === '--accent' && c.ok === false));
});

test('exporta os valores do HTML aprovado, não um padrão', () => {
  const dir = project({ A: page('A') });
  fs.writeFileSync(path.join(dir, '.design', 'brief.md'), 'Operador de turno');
  const { files, warnings } = core.exportApprovedArtifacts(dir);
  const css = fs.readFileSync(files.tokensCss, 'utf-8');
  assert(css.includes('--accent: #7a1f3d') && css.includes('--accent: #ffb3c7'));
  assert(css.includes('--color-accent: var(--accent)') && css.includes('--color-canvas: var(--bg-canvas)') && css.includes('--font-display: var(--font-heading)'));
  assert.doesNotMatch(css, /(--[\w-]+): var\(\1\)/, 'variável não pode apontar para ela mesma');
  const md = fs.readFileSync(files.designSystemMd, 'utf-8');
  assert(md.includes('#7a1f3d') && md.includes('Operador de turno'));
  assert.strictEqual(JSON.parse(fs.readFileSync(files.tokensJson, 'utf-8')).light['--accent'], '#7a1f3d');
  const proto = fs.readFileSync(files.approvedHtml, 'utf-8');
  assert(proto.includes('A fila') && !proto.includes('data-ds-studio'));
  assert.deepStrictEqual(warnings, []);
});

test('exportação recusa direção vazia ou sem tokens', () => {
  assert.throws(() => core.exportApprovedArtifacts(project()), core.StudioError);
  const dir = project({ A: '<html><style>:root{--accent:#123456}</style><body></body></html>' });
  assert.throws(() => core.exportApprovedArtifacts(dir), (e) => e.details.missing.includes('--bg-canvas') && !e.details.missing.includes('--accent'));
});

test('Mix usa as seções dos arquivos reais e exporta a base', () => {
  const dir = project({ A: page('A'), B: page('B', { accent: '#114488', sections: ['fila', 'mapa'] }) });
  core.updateState(dir, (s) => { s.activeDirection = 'MIX'; s.mixBase = 'B'; s.mixMap = { fila: 'A', topo: 'NONE' }; });
  const mix = core.resolveMix(core.loadState(dir), core.describeDirections(dir));
  assert.deepStrictEqual(mix.sections.map((s) => [s.id, s.from]), [['fila', 'A'], ['mapa', 'B'], ['topo', 'NONE']]);
  const html = core.renderPreview(dir, { id: 'MIX' });
  assert.strictEqual((html.match(/<iframe /g) || []).length, 2);
  assert(html.includes('A fila') && html.includes('B mapa'));
  const { files } = core.exportApprovedArtifacts(dir);
  assert(fs.readFileSync(files.tokensCss, 'utf-8').includes('#114488'));
});

test('state.json ilegível é guardado e a conversa volta da cópia', () => {
  const dir = project();
  core.sendRound(dir, 'não perder isto');
  const file = path.join(dir, '.design', 'state.json');
  fs.writeFileSync(file, '{"messages":');
  assert.strictEqual(core.loadState(dir).messages[0].text, 'não perder isto');
  assert(fs.readdirSync(path.dirname(file)).some((f) => f.startsWith('state.corrompido-')));
});

test('estado da v1 migra conversa e HTML próprio, sem os modelos prontos', () => {
  const dir = project();
  fs.writeFileSync(path.join(dir, '.design', 'state.json'), JSON.stringify({
    schemaVersion: '1.0.0', projectName: 'Velho', activeDirection: 'B', round: 3, triggerSeq: 2, waitingForAi: true,
    directions: { A: { sections: { hero: '<h1>modelo</h1>' } }, B: { customHtml: page('B') } },
    messages: [{ id: 'm', role: 'user', text: 'oi' }], pins: [], versions: [{ id: 'v1', sections: {} }]
  }));
  const s = core.loadState(dir);
  assert.deepStrictEqual([s.projectName, s.round, s.messages.length, s.versions.length, core.hasUndelivered(s)], ['Velho', 3, 1, 0, true]);
  assert.strictEqual(core.readDirection(dir, 'A'), null);
  assert(core.readDirection(dir, 'B').includes('B fila'));
});

test('gravações simultâneas não se perdem', async () => {
  const dir = project();
  const script = `const c=require(${JSON.stringify(path.join(skillDir, 'scripts/lib/studio-core.js'))});for(let i=0;i<15;i++)c.updateState(${JSON.stringify(dir)},s=>{s.round++});`;
  await Promise.all([1, 2, 3].map(() => new Promise((ok, no) => spawn(process.execPath, ['-e', script], { stdio: 'inherit' }).on('exit', (c) => (c ? no(new Error(`exit ${c}`)) : ok())))));
  assert.strictEqual(core.loadState(dir).round, 46);
});

test('versões guardam os arquivos', () => {
  const dir = project({ A: page('Antes') });
  assert.strictEqual(core.createSnapshot(dir, 'x').id, 'v1');
  core.writeFileAtomic(core.getDirectionFilePath(dir, 'A'), page('Depois'));
  assert(core.renderPreview(dir, { id: 'A', version: 'v1' }).includes('Antes fila'));
  assert(core.renderPreview(dir, { id: 'A' }).includes('Depois fila'));
  assert(!core.renderPreview(dir, { id: 'A', version: '../../x' }).includes('Depois fila'));
});

test('servidor: API, segurança, preview isolado e avisos ao vivo', async () => {
  const dir = project();
  const server = createStudioServer(dir);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const call = (method, url, body, headers = {}) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: url, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let text = '';
      res.on('data', (d) => { text += d; });
      res.on('end', () => { let json = null; try { json = JSON.parse(text); } catch { /* html */ } resolve({ status: res.statusCode, headers: res.headers, text, json }); });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(typeof body === 'string' ? body : JSON.stringify(body));
    req.end();
  });
  try {
    assert.strictEqual((await call('GET', '/')).status, 200);
    const empty = await call('GET', '/api/preview/A');
    assert(empty.text.includes('ainda não foi desenhada'), 'sem modelo pronto antes de a IA desenhar');

    // Ataques: outro site, protótipo (origem "null"), formulário e DNS rebinding.
    assert.strictEqual((await call('POST', '/api/round', { text: 'x' }, { Origin: 'https://evil.example' })).status, 403);
    assert.strictEqual((await call('POST', '/api/round', { text: 'x' }, { Origin: 'null' })).status, 403);
    assert.strictEqual((await call('POST', '/api/round', { text: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
    assert.strictEqual((await call('GET', '/api/state', undefined, { Host: 'evil.example' })).status, 403);
    assert.strictEqual(core.loadState(dir).messages.length, 0);

    // SSE: salvar a direção avisa o navegador.
    const event = new Promise((resolve) => http.get({ host: '127.0.0.1', port, path: '/api/events' }, (res) => {
      let buf = '';
      res.on('data', (d) => { buf += d; const m = /event: design\ndata: (.*)\n/.exec(buf); if (m) { res.destroy(); resolve(JSON.parse(m[1])); } });
    }));
    await new Promise((r) => setTimeout(r, 100));
    core.writeFileAtomic(core.getDirectionFilePath(dir, 'A'), page('A'));
    assert((await event).files.includes('A'));

    const preview = await call('GET', '/api/preview/A?theme=dark&interactive=1');
    assert(preview.headers['content-security-policy'].startsWith('sandbox allow-scripts'));
    assert(!preview.headers['content-security-policy'].includes('allow-same-origin'));
    assert(preview.text.includes('class="app dark"') && preview.text.includes('data-theme="dark"') && preview.text.includes('family=Archivo'));

    assert.strictEqual((await call('POST', '/api/pins', { text: ' ' })).status, 400);
    assert.strictEqual((await call('POST', '/api/round', {})).status, 400);
    assert.strictEqual((await call('POST', '/api/round', '{')).status, 400);
    assert.strictEqual((await call('POST', '/api/round', { text: 'x'.repeat(300000) })).status, 413);
    const pin = await call('POST', '/api/pins', { text: 'menor', section: 'fila', selector: 'h2', xPct: 999, type: 'style' });
    assert.deepStrictEqual([pin.status, pin.json.pins[0].xPct], [201, 100]);

    const tok = await call('POST', '/api/tokens', { direction: 'A', theme: 'light', name: '--accent', value: '#224466' });
    assert.strictEqual(tok.json.directions.A.tokens.light['--accent'], '#224466');
    assert(core.readDirection(dir, 'A').includes('#224466'), 'o token é gravado no HTML');
    assert.strictEqual((await call('POST', '/api/tokens', { direction: 'A', theme: 'light', name: '--nada', value: '#224466' })).status, 409);
    assert.strictEqual((await call('POST', '/api/mix', { base: 'A', sections: { fila: 'C', topo: 'NONE' } })).json.mix.sections.find((s) => s.id === 'topo').from, 'NONE');
    assert.strictEqual((await call('GET', '/api/nada')).status, 404);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('rodada: espera, entrega e resolve só o que foi entregue', async () => {
  const dir = project({ A: page('A') });
  const pin = (text) => core.updateState(dir, (s) => { const id = core.makeId('pin'); s.pins.push({ id, text, status: 'open', type: 'idea', section: 's', elementLabel: 'e', direction: 'A' }); return id; });
  const child = spawn(process.execPath, [cli, 'wait-feedback', dir, '--timeout=20']);
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  for (let i = 0; i < 50 && !core.isListening(dir); i++) await new Promise((r) => setTimeout(r, 100));
  assert(core.isListening(dir), 'o Studio sabe que a IA está ouvindo');
  const first = pin('primeiro');
  core.sendRound(dir, 'mais respiro');
  await new Promise((r) => child.on('exit', r));
  const fb = JSON.parse(out);
  assert.deepStrictEqual([fb.openPins[0].id, fb.userMessages[0].text, fb.activeFile], [first, 'mais respiro', '.design/directions/A.html']);
  assert.strictEqual(core.isListening(dir), false);

  // O usuário continua comentando enquanto a IA trabalha.
  const second = pin('segundo');
  core.sendRound(dir, 'e mais uma coisa');
  execFileSync(process.execPath, [cli, 'resolve-pins', dir, '--reply=Feito']);
  const s = core.loadState(dir);
  assert.strictEqual(s.pins.find((p) => p.id === first).status, 'resolved');
  assert.strictEqual(s.pins.find((p) => p.id === second).status, 'open', 'comentário novo não some');
  assert.strictEqual(s.waitingForAi, true);
  assert(JSON.parse(execFileSync(process.execPath, [cli, 'wait-feedback', dir], { encoding: 'utf-8' })).openPins.some((p) => p.id === second));
  assert.strictEqual(spawnSync(process.execPath, [cli, 'resolve-pins', dir]).status, 1, 'exige --reply');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`✅ ${name}`);
    } catch (err) {
      failed++;
      console.error(`❌ ${name}\n`, err);
    }
  }
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
  console.log(failed ? `\n${failed} teste(s) falharam.` : `\n${tests.length} testes do design-studio passaram.`);
  process.exit(failed ? 1 : 0);
})();
