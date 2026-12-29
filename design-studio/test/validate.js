#!/usr/bin/env node
/**
 * design-studio/test/validate.js
 * Validação completa da skill design-studio:
 *  - Integridade de arquivos, frontmatter e subagente design-director.agent.md
 *  - Motor studio-core (init A/B/C, mix, snapshots, exportação Tailwind v4 @theme + DESIGN_SYSTEM.md)
 *  - Servidor HTTP ao vivo real em porta efêmera (127.0.0.1:0): UI, preview, pinos, chat, tokens, mix, snapshot, export e validação de payload
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const assert = require('assert');
const { execFileSync } = require('child_process');

const skillDir = path.resolve(__dirname, '..');
const monorepoRoot = path.resolve(skillDir, '..');
const { createStudioServer } = require(path.join(skillDir, 'scripts', 'studio-server.js'));

const requiredFiles = [
  'SKILL.md',
  'install.js',
  'design-studio.mdc',
  'AGENTS.md',
  'README.md',
  'package.json',
  'scripts/lib/studio-core.js',
  'scripts/studio-server.js',
  'scripts/studio-cli.js',
  'scripts/studio-ui.html',
  'references/art-direction-playbook.md'
];

console.log('🧪 Validando arquivos da skill design-studio...\n');

for (const file of requiredFiles) {
  const full = path.join(skillDir, file);
  assert(fs.existsSync(full), `Arquivo obrigatório ausente: ${file}`);
  console.log(`✅ ${file} (${fs.statSync(full).size} bytes)`);
}

const skillMd = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf-8');
assert(skillMd.startsWith('---') && skillMd.includes('name: design-studio'), 'Frontmatter YAML inválido no SKILL.md');
console.log('✅ SKILL.md: Frontmatter válido e nome correspondente.');

const directorAgent = path.join(monorepoRoot, 'agents', 'design-director.agent.md');
if (fs.existsSync(path.join(monorepoRoot, 'plugin.json'))) {
  assert(fs.existsSync(directorAgent), 'Subagente agents/design-director.agent.md ausente no monorepo');
  console.log('✅ Subagente verificado: agents/design-director.agent.md');
}

function httpRequest(port, method, reqPath, body) {
  return new Promise((resolve, reject) => {
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: '127.0.0.1',
      port,
      path: reqPath,
      method,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf-8');
        let json = null;
        try { json = JSON.parse(text); } catch {}
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function runLiveServerTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'design-studio-test-'));
  const server = createStudioServer(tmpDir, { projectName: 'Acme SaaS' });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();

  try {
    // 1. UI HTML e headers de segurança
    const home = await httpRequest(port, 'GET', '/');
    assert.strictEqual(home.status, 200);
    assert(home.text.includes('Design Studio Co-Pilot'), 'UI HTML deve carregar corretamente');
    assert.strictEqual(home.headers['x-content-type-options'], 'nosniff');

    // 2. Estado inicial A/B/C
    const st = await httpRequest(port, 'GET', '/api/state');
    assert.strictEqual(st.status, 200);
    assert(st.json.directions.A && st.json.directions.B && st.json.directions.C, 'Deve conter 3 direções A/B/C');

    // 3. Criar pino estilo Figma e rejeitar pino vazio (400)
    const badPin = await httpRequest(port, 'POST', '/api/pins', { text: '   ' });
    assert.strictEqual(badPin.status, 400);

    const pinRes = await httpRequest(port, 'POST', '/api/pins', {
      direction: 'A',
      type: 'dislike',
      section: 'hero',
      selector: '[data-section="hero"] h1',
      elementLabel: 'Hero Headline',
      text: 'Título muito grande, deixe mais conciso.'
    });
    assert.strictEqual(pinRes.status, 201);
    assert.strictEqual(pinRes.json.pins.length, 1);

    // 4. Chat + Tokens ao vivo + Mix A/B/C + Snapshot v2
    const chatRes = await httpRequest(port, 'POST', '/api/chat', { role: 'user', text: 'Quero um toque de verde esmeralda.' });
    assert.strictEqual(chatRes.status, 201);

    const tokRes = await httpRequest(port, 'POST', '/api/tokens', { direction: 'A', patch: { accent: '#10b981', radius: 12, density: 'compact' } });
    assert.strictEqual(tokRes.status, 200);
    assert.strictEqual(tokRes.json.directions.A.tokens.accent, '#10b981');

    const mixRes = await httpRequest(port, 'POST', '/api/mix', { mixMap: { hero: 'B', features: 'C' }, activate: true });
    assert.strictEqual(mixRes.status, 200);
    assert.strictEqual(mixRes.json.activeDirection, 'MIX');

    const mixPreview = await httpRequest(port, 'GET', '/api/preview/MIX?theme=light&interactive=1');
    assert.strictEqual(mixPreview.status, 200);
    assert(mixPreview.text.includes('data-section="hero"') && mixPreview.text.includes('ds:elementPicked'), 'Preview MIX interativo deve conter bridge de pinos');

    const snapRes = await httpRequest(port, 'POST', '/api/snapshot', { label: 'v2 · Após rodada 1' });
    assert.strictEqual(snapRes.status, 201);
    assert.strictEqual(snapRes.json.snapshot.id, 'v2');

    // 5. CLI read-feedback, wait-feedback (acorda ao vivo quando usuário manda mensagem) e resolve-pins
    const cliPath = path.join(skillDir, 'scripts', 'studio-cli.js');
    const fbRaw = execFileSync(process.execPath, [cliPath, 'read-feedback', tmpDir], { encoding: 'utf-8' });
    const fb = JSON.parse(fbRaw);
    assert.strictEqual(fb.openPinsCount, 1, 'feedback.json deve listar 1 pino aberto');

    // Como chatRes marcou waitingForAi=true, wait-feedback deve retornar imediatamente com a mensagem do usuário
    const waitRaw = execFileSync(process.execPath, [cliPath, 'wait-feedback', tmpDir, '--timeout=5'], { encoding: 'utf-8' });
    const waitJson = JSON.parse(waitRaw);
    assert(waitJson.userMessages.some((m) => m.text.includes('verde esmeralda')), 'wait-feedback deve retornar imediatamente o feedback do chat ao vivo');

    // Testar customCss + arquivos HTML reais em .design/directions/{A,current}.html (sem JSON escapado)
    const statePath = path.join(tmpDir, '.design', 'state.json');
    const curState = JSON.parse(fs.readFileSync(statePath, 'utf-8'));
    curState.directions.A.customCss = '.custom-craft-rule { letter-spacing: -0.02em; }';
    fs.writeFileSync(statePath, JSON.stringify(curState, null, 2), 'utf-8');

    const customCssPreview = await httpRequest(port, 'GET', '/api/preview/A?theme=dark');
    assert(customCssPreview.text.includes('.custom-craft-rule') && customCssPreview.text.includes('fonts.googleapis.com'), 'Preview deve incluir customCss da direção e Google Fonts');

    const directionsDir = path.join(tmpDir, '.design', 'directions');
    fs.mkdirSync(directionsDir, { recursive: true });
    fs.writeFileSync(
      path.join(directionsDir, 'A.html'),
      '<!DOCTYPE html><html><head><title>Proposta A Produção</title></head><body><main data-section="hero"><h1>Dashboard Produção A</h1></main></body></html>',
      'utf-8'
    );
    fs.writeFileSync(
      path.join(directionsDir, 'current.html'),
      '<!DOCTYPE html><html><head><title>Atual</title></head><body><main data-section="hero"><h1>Tela Atual Real</h1></main></body></html>',
      'utf-8'
    );

    const filePreviewA = await httpRequest(port, 'GET', '/api/preview/A?theme=dark&interactive=1');
    assert(
      filePreviewA.status === 200 &&
      filePreviewA.text.includes('Dashboard Produção A') &&
      filePreviewA.text.includes('data-theme="dark"') &&
      filePreviewA.text.includes('ds:elementPicked'),
      'Preview A deve carregar .design/directions/A.html injetando data-theme, fontes e bridge de pinos'
    );

    const stateWithCurrent = await httpRequest(port, 'GET', '/api/state');
    assert(Boolean(stateWithCurrent.json.currentReferenceHtml), 'GET /api/state deve sinalizar current.html automaticamente');

    const currentPreview = await httpRequest(port, 'GET', '/api/preview/CURRENT?theme=light');
    assert(currentPreview.status === 200 && currentPreview.text.includes('Tela Atual Real'), 'Preview CURRENT deve renderizar .design/directions/current.html');

    execFileSync(process.execPath, [cliPath, 'resolve-pins', tmpDir, '--reply=Ajustado hero e contraste'], { encoding: 'utf-8' });
    const afterResolve = await httpRequest(port, 'GET', '/api/state');
    assert.strictEqual(afterResolve.json.pins[0].status, 'resolved');
    assert.strictEqual(afterResolve.json.waitingForAi, false, 'resolve-pins deve limpar waitingForAi');

    // 6. Exportação completa (DESIGN_SYSTEM.md, tokens.json, tokens.css @theme, approved-prototype.html)
    const expRes = await httpRequest(port, 'POST', '/api/export', {});
    assert.strictEqual(expRes.status, 200);
    const { designSystemMd, tokensJson, tokensCss, approvedHtml } = expRes.json.files;
    assert(fs.existsSync(designSystemMd) && fs.readFileSync(designSystemMd, 'utf-8').includes('Contrato Visual Aprovado'));
    assert(fs.existsSync(tokensJson) && JSON.parse(fs.readFileSync(tokensJson, 'utf-8')).projectName === 'Acme SaaS');
    assert(fs.existsSync(tokensCss) && fs.readFileSync(tokensCss, 'utf-8').includes('@theme'));
    assert(fs.existsSync(approvedHtml) && fs.readFileSync(approvedHtml, 'utf-8').includes('<!DOCTYPE html>'));

    console.log('✅ Servidor Live Studio (HTTP + Preview A/B/C + Pinos + Tokens + Mix + Snapshots + Export Tailwind v4) validado!');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runLiveServerTests()
  .then(() => {
    console.log('\n🎉 Todos os componentes da skill design-studio validados com 100% de integridade!');
  })
  .catch((err) => {
    console.error('❌ Falha nos testes da skill design-studio:', err);
    process.exit(1);
  });
