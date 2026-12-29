#!/usr/bin/env node
/**
 * scripts/test-install-security.js
 * Testes automatizados de segurança para install.js, scripts/switch-version.js e bin/orch.js (Parte 2B).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const switchPath = path.join(rootDir, 'scripts', 'switch-version.js');
const installPath = path.join(rootDir, 'install.js');

// 1. Verificar ausência de exec/execSync com interpolação de strings em install.js e switch-version.js
const switchSrc = fs.readFileSync(switchPath, 'utf-8');
const installSrc = fs.readFileSync(installPath, 'utf-8');

assert(!/\bexecSync\s*\(/.test(switchSrc), 'switch-version.js não deve usar execSync com strings de shell');
assert(!/\bexecSync\s*\(/.test(installSrc), 'install.js não deve usar execSync com strings de shell');

// 2. Testar validação de formato de tag e URL allowlist exportados por switch-version.js
const { isValidVersionTag, validateGitHubUrl } = require(switchPath);
assert(typeof isValidVersionTag === 'function', 'switch-version.js deve exportar isValidVersionTag');
assert(typeof validateGitHubUrl === 'function', 'switch-version.js deve exportar validateGitHubUrl');

// Tags legítimas
assert.strictEqual(isValidVersionTag('v2.1.0'), true);
assert.strictEqual(isValidVersionTag('v2.2.0-beta.1'), true);
assert.strictEqual(isValidVersionTag('2.8.0'), true);

// Tentativas de path traversal e injeção de argumento/comando
assert.strictEqual(isValidVersionTag('../etc/passwd'), false);
assert.strictEqual(isValidVersionTag('v2.1.0; echo pwn'), false);
assert.strictEqual(isValidVersionTag('v2.1.0 && calc'), false);
assert.strictEqual(isValidVersionTag('--upload-pack=evil'), false);
assert.strictEqual(isValidVersionTag('$(whoami)'), false);

// Validação de URLs contra SSRF / redirecionamento malicioso
assert.doesNotThrow(() => validateGitHubUrl('https://api.github.com/repos/Henrique-All/skills/releases'));
assert.doesNotThrow(() => validateGitHubUrl('https://codeload.github.com/Henrique-All/skills/zip/refs/tags/v2.1.0'));
assert.throws(() => validateGitHubUrl('http://169.254.169.254/latest/meta-data'), /URL bloqueada/);
assert.throws(() => validateGitHubUrl('https://evil.example.com/archive.zip'), /Host não autorizado/);

// 3. Testar CLI switch-version.js com tag posicional em modo --dry-run
const drySwitchOut = execFileSync(process.execPath, [switchPath, 'v2.1.0', '--dry-run'], { encoding: 'utf-8' });
assert(drySwitchOut.includes('[DRY-RUN]'), 'switch-version.js deve suportar --dry-run e tag posicional');

// 4. Testar rejeição de tag maliciosa via CLI
let rejectedMalicious = false;
try {
  execFileSync(process.execPath, [switchPath, '--version=../evil', '--dry-run'], { stdio: 'pipe' });
} catch (err) {
  rejectedMalicious = err.status !== 0;
}
assert(rejectedMalicious, 'switch-version.js deve falhar com código != 0 para tags inválidas');

// 4b. Integridade, ambiente e extração do pacote
const { parseSha256Arg, buildSafeEnv, extractArchiveSafe } = require(switchPath);
assert.strictEqual(parseSha256Arg(['--yes']), null);
assert.strictEqual(parseSha256Arg([`--sha256=${'A'.repeat(64)}`]), 'a'.repeat(64));
for (const bad of ['--sha256', '--sha256=', '--sha256=12345', `--sha256=${'z'.repeat(64)}`]) {
  assert.throws(() => parseSha256Arg([bad]), /--sha256 inválido/, `deve recusar ${bad}`);
}
process.env.SUITE_TEST_API_TOKEN = 'valor-secreto';
const safeEnv = buildSafeEnv('/tmp/projeto');
delete process.env.SUITE_TEST_API_TOKEN;
assert.strictEqual(safeEnv.SUITE_TEST_API_TOKEN, undefined, 'instalador baixado não deve receber tokens do ambiente');
assert.strictEqual(safeEnv.TARGET_WORKSPACE, '/tmp/projeto');
assert(Object.keys(safeEnv).some((k) => k.toLowerCase() === 'path'), 'instalador precisa do PATH');

const tmpArchive = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-archive-test-'));
try {
  const pkgDir = path.join(tmpArchive, 'src', 'skills-1.0.0');
  const outDir = path.join(tmpArchive, 'out');
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.mkdirSync(outDir);
  fs.writeFileSync(path.join(pkgDir, 'install.js'), '// ok');
  const pack = (name) => execFileSync('tar', ['-czf', `../out/${name}`, 'skills-1.0.0'], { cwd: path.join(tmpArchive, 'src') });
  pack('ok.tar.gz');
  extractArchiveSafe(path.join(outDir, 'ok.tar.gz'), outDir);
  assert(fs.existsSync(path.join(outDir, 'skills-1.0.0', 'install.js')), 'deve extrair o .tar.gz da release');

  fs.writeFileSync(path.join(outDir, 'bad.tar.gz'), 'não é um pacote');
  assert.throws(() => extractArchiveSafe(path.join(outDir, 'bad.tar.gz'), outDir), /Não foi possível extrair/);

  if (process.platform !== 'win32') {
    // Alvo relativo: alguns tar já convertem links absolutos em arquivo comum
    fs.symlinkSync('install.js', path.join(pkgDir, 'link'));
    pack('link.tar.gz');
    assert.throws(() => extractArchiveSafe(path.join(outDir, 'link.tar.gz'), outDir), /Link simbólico/);
  }
} finally {
  fs.rmSync(tmpArchive, { recursive: true, force: true });
}

// 4c. install.js --version=<tag> precisa chegar ao seletor (antes saía com sucesso sem fazer nada)
const viaInstall = execFileSync(process.execPath, [installPath, '--version=v2.9.0', '--dry-run'], { encoding: 'utf-8' });
assert(viaInstall.includes('[DRY-RUN]') && viaInstall.includes('v2.9.0.tar.gz'), 'install.js --version deve delegar ao switch-version.js');

// 5. Testar install.js --dry-run e criação de backup (.bak) ao sobrescrever instalação existente
const tmpWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), 'suite-install-test-'));
try {
  // 5a. --dry-run não deve criar diretório .agents
  execFileSync(process.execPath, [installPath, '--plugin-only', '--dry-run'], {
    env: { ...process.env, TARGET_WORKSPACE: tmpWorkspace },
    stdio: 'pipe'
  });
  assert(!fs.existsSync(path.join(tmpWorkspace, '.agents')), 'install.js --dry-run não deve modificar o disco');

  // 5b. Primeira instalação cria .agents/plugins/enterprise-ai-suite
  execFileSync(process.execPath, [installPath, '--plugin-only'], {
    env: { ...process.env, TARGET_WORKSPACE: tmpWorkspace },
    stdio: 'pipe'
  });
  const pluginDir = path.join(tmpWorkspace, '.agents', 'plugins', 'enterprise-ai-suite');
  assert(fs.existsSync(path.join(pluginDir, 'plugin.json')), 'install.js deve instalar plugin.json');

  // Marca arquivo customizado para verificar se o backup o preserva na segunda instalação
  const markerPath = path.join(pluginDir, 'custom-marker.txt');
  fs.writeFileSync(markerPath, 'preserve-me-in-backup', 'utf-8');

  // 5c. Segunda instalação sobrescreve criando backup .bak
  execFileSync(process.execPath, [installPath, '--plugin-only'], {
    env: { ...process.env, TARGET_WORKSPACE: tmpWorkspace },
    stdio: 'pipe'
  });
  const backupDir = `${pluginDir}.bak`;
  assert(fs.existsSync(path.join(backupDir, 'custom-marker.txt')), 'install.js deve criar backup .bak ao sobrescrever instalação existente');

  // 6. Testar adaptadores nativos dos 11 subagentes (OpenCode & Claude Code)
  const { syncAgentsToTarget } = require(path.join(rootDir, 'scripts', 'lib', 'agent-adapters.js'));
  const srcAgentsDir = path.join(rootDir, 'agents');
  const tmpOpenCodeAgents = path.join(tmpWorkspace, 'opencode-agents');
  const tmpClaudeAgents = path.join(tmpWorkspace, 'claude-agents');
  const tmpUniversalAgents = path.join(tmpWorkspace, 'universal-agents');

  // Semeia sobras legadas para provar limpeza automatica
  fs.mkdirSync(tmpOpenCodeAgents, { recursive: true });
  fs.writeFileSync(path.join(tmpOpenCodeAgents, 'cartographer.agent.md'), 'stale', 'utf-8');
  fs.mkdirSync(tmpClaudeAgents, { recursive: true });
  fs.writeFileSync(path.join(tmpClaudeAgents, 'cartographer.agent.md'), 'stale', 'utf-8');
  fs.mkdirSync(tmpUniversalAgents, { recursive: true });
  fs.writeFileSync(path.join(tmpUniversalAgents, 'maestro.agent.md'), 'legacy', 'utf-8');

  const ocCount = syncAgentsToTarget(srcAgentsDir, tmpOpenCodeAgents, 'opencode');
  const clCount = syncAgentsToTarget(srcAgentsDir, tmpClaudeAgents, 'claude');
  const unCount = syncAgentsToTarget(srcAgentsDir, tmpUniversalAgents, 'antigravity');

  assert.strictEqual(ocCount, 12, 'OpenCode deve receber todos os 12 subagentes convertidos');
  assert.strictEqual(clCount, 12, 'Claude Code deve receber todos os 12 subagentes convertidos');
  assert.strictEqual(unCount, 12, 'Universal deve receber todos os 12 subagentes');
  assert(!fs.existsSync(path.join(tmpOpenCodeAgents, 'cartographer.agent.md')), 'OpenCode nao deve manter sobra .agent.md');
  assert(!fs.existsSync(path.join(tmpClaudeAgents, 'cartographer.agent.md')), 'Claude Code nao deve manter sobra .agent.md');
  assert(!fs.existsSync(path.join(tmpUniversalAgents, 'maestro.agent.md')), 'Universal deve limpar sobra legada maestro.agent.md');

  const ocCart = fs.readFileSync(path.join(tmpOpenCodeAgents, 'cartographer.md'), 'utf-8');
  assert(/mode:\s*subagent/.test(ocCart), 'OpenCode cartographer.md deve usar mode: subagent');
  assert(/write:\s*false/.test(ocCart) && /edit:\s*false/.test(ocCart), 'OpenCode cartographer.md (read-only) deve bloquear write e edit');

  const ocUi = fs.readFileSync(path.join(tmpOpenCodeAgents, 'ui-craftsman.md'), 'utf-8');
  assert(/write:\s*true/.test(ocUi) && /edit:\s*true/.test(ocUi), 'OpenCode ui-craftsman.md deve habilitar write e edit');

  const clUi = fs.readFileSync(path.join(tmpClaudeAgents, 'ui-craftsman.md'), 'utf-8');
  assert(/name:\s*ui-craftsman/.test(clUi) && /tools:.*Read.*Bash.*Write.*Edit/.test(clUi), 'Claude Code ui-craftsman.md deve mapear tools nativos');
} finally {
  fs.rmSync(tmpWorkspace, { recursive: true, force: true });
}

console.log('✅ Segurança de install.js, switch-version.js e adaptadores de 11 subagentes (Antigravity/OpenCode/Claude) verificada.');
