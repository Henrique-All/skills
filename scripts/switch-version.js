#!/usr/bin/env node
/**
 * scripts/switch-version.js
 * Seletor e Instalador Seguro de Versões Remotas via GitHub Releases (Zero-Git-Clone).
 *
 * Uso:
 *   node scripts/switch-version.js                                    -> Menu interativo de versões
 *   node scripts/switch-version.js --version=v2.2.0-beta.1 --yes      -> Instala direto a tag validada
 *   node scripts/switch-version.js v2.1.0 --dry-run                   -> Simula validação e download sem executar
 *   node scripts/switch-version.js --version=v2.1.0 --sha256=<hex>    -> Verifica integridade SHA-256 do pacote
 */

const https = require('https');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');
const readline = require('readline');

const ALLOWED_GITHUB_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'codeload.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
]);

const MAX_REDIRECTS = 5;
const REQUEST_TIMEOUT_MS = 30000;
const MAX_JSON_BYTES = 5 * 1024 * 1024;
const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;

// Variáveis repassadas ao instalador baixado: só as necessárias, para não expor tokens do ambiente
const SAFE_ENV_KEYS = new Set([
  'path', 'pathext', 'home', 'userprofile', 'homedrive', 'homepath', 'appdata', 'localappdata', 'temp', 'tmp', 'tmpdir',
  'systemroot', 'systemdrive', 'comspec', 'windir', 'lang', 'lc_all', 'term'
]);

const ALLOWED_FORWARD_FLAGS = new Set([
  '--global',
  '-g',
  '--both',
  '-b',
  '--plugin-only',
  '--dry-run',
  '--no-backup',
  '--keep-duplicates',
  '--target=all',
  '--target=gemini',
  '--target=claude',
  '--target=codex',
  '--target=opencode',
  '--target=cursor'
]);

function isValidVersionTag(tag) {
  if (typeof tag !== 'string' || !tag.trim()) return false;
  return /^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tag.trim());
}

function validateUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`URL bloqueada por formato inválido: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Error(`URL bloqueada (apenas HTTPS permitido): ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '169.254.169.254' ||
    !ALLOWED_GITHUB_HOSTS.has(host)
  ) {
    throw new Error(`Host não autorizado na allowlist GitHub: ${host}`);
  }
  return parsed.toString();
}

const validateGitHubUrl = validateUrl;

/** Lê --sha256=<hex>. Retorna null se a flag não foi usada e falha se o valor não tiver 64 dígitos hexadecimais. */
function parseSha256Arg(rawArgs) {
  const flag = rawArgs.find((a) => a === '--sha256' || a.startsWith('--sha256='));
  if (!flag) return null;
  const value = flag.slice('--sha256='.length).trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(value)) {
    throw new Error('--sha256 inválido: use --sha256=<64 caracteres hexadecimais>.');
  }
  return value;
}

function buildSafeEnv(callerDir) {
  const env = { TARGET_WORKSPACE: callerDir };
  for (const [key, value] of Object.entries(process.env)) {
    if (SAFE_ENV_KEYS.has(key.toLowerCase())) env[key] = value;
  }
  return env;
}

/** GET com allowlist de hosts em cada salto, limite de redirecionamentos, tempo e tamanho. */
function safeGet(rawUrl, { maxBytes, onResponse }, redirects = 0) {
  return new Promise((resolve, reject) => {
    const safeUrl = validateUrl(rawUrl);
    if (redirects > MAX_REDIRECTS) throw new Error('Limite de redirecionamentos excedido.');
    const req = https.get(safeUrl, { headers: { 'User-Agent': 'NodeJS-Version-Switcher' }, timeout: REQUEST_TIMEOUT_MS }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        const nextUrl = new URL(res.headers.location, safeUrl).toString();
        safeGet(nextUrl, { maxBytes, onResponse }, redirects + 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode} ao consultar ${new URL(safeUrl).hostname}`));
        return;
      }
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxBytes) res.destroy(new Error(`Resposta maior que o limite de ${maxBytes / 1024 / 1024} MB.`));
      });
      res.on('error', reject);
      onResponse(res, resolve, reject);
    });
    req.on('timeout', () => req.destroy(new Error('Tempo esgotado na conexão com o GitHub.')));
    req.on('error', reject);
  });
}

function fetchJson(rawUrl) {
  return safeGet(rawUrl, {
    maxBytes: MAX_JSON_BYTES,
    onResponse: (res, resolve, reject) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')));
        } catch {
          reject(new Error('Resposta JSON inválida do GitHub'));
        }
      });
    }
  });
}

function downloadFileWithHash(rawUrl, dest) {
  return safeGet(rawUrl, {
    maxBytes: MAX_ARCHIVE_BYTES,
    onResponse: (res, resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const fileStream = fs.createWriteStream(dest);
      res.on('data', (chunk) => hash.update(chunk));
      res.on('error', () => fileStream.destroy());
      fileStream.on('error', reject);
      fileStream.on('finish', () => fileStream.close(() => resolve(hash.digest('hex'))));
      res.pipe(fileStream);
    }
  });
}

/** Recusa links simbólicos: um link no pacote poderia apontar para fora da pasta temporária. */
function assertNoSymlinks(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Link simbólico não permitido no pacote: ${entry.name}`);
    if (entry.isDirectory()) assertNoSymlinks(full);
  }
}

/**
 * Extrai um .tar.gz com o `tar` do sistema (Linux, macOS e Windows 10+). O GNU tar não lê .zip.
 * Usa nome relativo com cwd: o tar do Git Bash interpreta "C:" em caminho absoluto como host remoto.
 */
function extractArchiveSafe(archivePath, destDir) {
  try {
    execFileSync('tar', ['-xzf', path.basename(archivePath)], { cwd: destDir, stdio: ['ignore', 'ignore', 'pipe'] });
  } catch (err) {
    const detail = err.code === 'ENOENT' ? 'o comando "tar" não foi encontrado' : String(err.stderr || err.message).trim();
    throw new Error(`Não foi possível extrair o pacote: ${detail}`);
  }
  assertNoSymlinks(destDir);
}

async function run() {
  console.log('===============================================================');
  console.log('🔄 SELETOR DE VERSÃO REMOTA — ENTERPRISE AI SUITE');
  console.log('   (Instalação e troca de versão com verificação de integridade)');
  console.log('===============================================================\n');

  const rawArgs = process.argv.slice(2);
  const versionFlag = rawArgs.find(a => a.startsWith('--version='));
  let expectedSha256 = null;
  try {
    expectedSha256 = parseSha256Arg(rawArgs);
  } catch (err) {
    console.error(`❌ ${err.message}`);
    process.exit(1);
  }
  const isDryRun = rawArgs.includes('--dry-run');
  const isYes = rawArgs.includes('--yes') || rawArgs.includes('-y');

  // Suporta tanto --version=<tag> quanto argumento posicional <tag>
  const positionalTag = rawArgs.find(a => !a.startsWith('-'));
  let targetTag = versionFlag ? versionFlag.split('=')[1] : positionalTag || null;

  const safeForwardFlags = rawArgs.filter(a => ALLOWED_FORWARD_FLAGS.has(a));
  if (isDryRun && !safeForwardFlags.includes('--dry-run')) {
    safeForwardFlags.push('--dry-run');
  }

  if (!targetTag) {
    console.log('📡 Buscando releases disponíveis no GitHub (Henrique-All/skills)...\n');
    let releases = [];
    try {
      releases = await fetchJson('https://api.github.com/repos/Henrique-All/skills/releases');
    } catch (err) {
      console.error(`❌ Não foi possível carregar as releases: ${err.message}`);
      process.exit(1);
    }

    if (!releases || releases.length === 0) {
      console.error('❌ Nenhuma release encontrada no repositório.');
      process.exit(1);
    }

    console.log('📦 Versões disponíveis para instalação:');
    releases.forEach((rel, index) => {
      const badge = rel.prerelease ? '🚀 [PREVIEW / BETA]' : (index === 0 ? '⭐ [ESTÁVEL]' : '📦 [RELEASE]');
      console.log(`  ${index + 1}) ${String(rel.tag_name).padEnd(16)} ${badge} - ${rel.name}`);
    });

    console.log('\n  0) Cancelar e sair\n');

    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await new Promise((resolve) => {
      rl.question('👉 Digite o número da versão que deseja instalar (1-' + releases.length + '): ', (ans) => {
        rl.close();
        resolve(ans.trim());
      });
    });

    const chosenIndex = parseInt(answer, 10);
    if (isNaN(chosenIndex) || chosenIndex === 0) {
      console.log('Operação cancelada.');
      process.exit(0);
    }

    if (chosenIndex < 1 || chosenIndex > releases.length) {
      console.error('❌ Opção inválida.');
      process.exit(1);
    }

    targetTag = releases[chosenIndex - 1].tag_name;
  }

  if (!isValidVersionTag(targetTag)) {
    console.error(`❌ Formato de versão inválido ou inseguro: "${targetTag}". Use semver (ex: v2.8.0 ou v2.2.0-beta.1).`);
    process.exit(1);
  }

  const normalizedTag = targetTag.startsWith('v') ? targetTag : `v${targetTag}`;
  const downloadUrl = validateUrl(`https://github.com/Henrique-All/skills/archive/refs/tags/${normalizedTag}.tar.gz`);

  if (isDryRun) {
    console.log(`🔍 [DRY-RUN] Tag validada: ${normalizedTag}`);
    console.log(`🔍 [DRY-RUN] URL verificada na allowlist: ${downloadUrl}`);
    console.log(`🔍 [DRY-RUN] Flags encaminhadas ao instalador: ${safeForwardFlags.join(' ') || '(padrão local)'}`);
    return;
  }

  // Confirmação explícita antes de baixar e executar código remoto quando sem --yes
  if (!isYes && process.stdin.isTTY) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const confirm = await new Promise((resolve) => {
      rl.question(`⚠️  Deseja baixar e executar o instalador da versão [${normalizedTag}] do GitHub? (s/N): `, (ans) => {
        rl.close();
        resolve(ans.trim().toLowerCase());
      });
    });
    if (confirm !== 's' && confirm !== 'sim' && confirm !== 'y' && confirm !== 'yes') {
      console.log('Operação cancelada pelo usuário.');
      process.exit(0);
    }
  } else if (!isYes && !process.stdin.isTTY) {
    console.error('❌ Execução não-interativa requer confirmação explícita via flag --yes (ou --dry-run para simular).');
    process.exit(1);
  }

  console.log(`\n===============================================================`);
  console.log(`⬇️  Baixando e verificando a versão: [${normalizedTag}]...`);
  console.log(`===============================================================\n`);

  // Verifica integridade da referência de tag na API do GitHub
  try {
    const refData = await fetchJson(`https://api.github.com/repos/Henrique-All/skills/git/ref/tags/${normalizedTag}`);
    const refSha = refData?.object?.sha;
    if (refSha) {
      console.log(`🔐 Tag verificada no GitHub (${normalizedTag} -> SHA ${refSha.slice(0, 12)})`);
    }
  } catch (err) {
    console.warn(`⚠️  Aviso: Não foi possível consultar metadados da tag via API (${err.message}). Prosseguindo com download HTTPS.`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-release-'));
  const archivePath = path.join(tmpDir, `${normalizedTag}.tar.gz`);

  try {
    console.log(`📡 Baixando release de: ${downloadUrl}`);
    const actualSha256 = await downloadFileWithHash(downloadUrl, archivePath);
    console.log(`   ✅ Download concluído (${fs.statSync(archivePath).size} bytes)`);
    console.log(`   🔒 SHA-256 do pacote: ${actualSha256}`);

    if (expectedSha256 && actualSha256 !== expectedSha256) {
      throw new Error(`Falha de integridade SHA-256! Esperado: ${expectedSha256}, obtido: ${actualSha256}`);
    }

    console.log('📦 Extraindo pacote...');
    extractArchiveSafe(archivePath, tmpDir);

    const subEntries = fs.readdirSync(tmpDir, { withFileTypes: true });
    const extractedFolder = subEntries.find(e => e.isDirectory());
    if (!extractedFolder) {
      throw new Error('Falha ao localizar pasta descompactada.');
    }

    const packageDir = path.join(tmpDir, extractedFolder.name);
    const installerScript = path.join(packageDir, 'install.js');
    if (!fs.existsSync(installerScript)) {
      throw new Error('install.js não encontrado dentro do pacote baixado.');
    }

    console.log(`📁 Pacote extraído em: ${packageDir}`);
    console.log('\n⚙️  Executando instalador da versão...');

    const callerDir = process.cwd();
    execFileSync(process.execPath, [installerScript, ...safeForwardFlags], {
      cwd: packageDir,
      env: buildSafeEnv(callerDir),
      stdio: 'inherit'
    });

    console.log(`\n===============================================================`);
    console.log(`🎉 VERSÃO [${normalizedTag}] INSTALADA COM SUCESSO!`);
    console.log(`===============================================================\n`);
  } catch (err) {
    console.error(`\n❌ Falha durante a troca de versão: ${err.message}`);
    process.exitCode = 1;
  } finally {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // Ignorar erros de limpeza temporária
    }
  }
}

if (require.main === module) {
  run();
}

module.exports = { run, isValidVersionTag, validateUrl, validateGitHubUrl, parseSha256Arg, buildSafeEnv, extractArchiveSafe };
