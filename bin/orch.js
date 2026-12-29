#!/usr/bin/env node
/**
 * bin/orch.js
 * CLI Master do Enterprise AI Suite
 * Permite acionar diagnósticos, inicialização de projetos, testes, QA brute-force e trocas de versão.
 */

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
let suiteVersion = '2.8.1';
for (const manifest of ['package.json', 'plugin.json']) {
  const manifestPath = path.join(rootDir, manifest);
  if (fs.existsSync(manifestPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
      if (parsed.version) { suiteVersion = parsed.version; break; }
    } catch {}
  }
}
const args = process.argv.slice(2);
const command = args[0] || 'help';

// Scripts de skill: monorepo (<raiz>/<skill>), plugin (<raiz>/skills/<skill>) ou diretório irmão (<raiz>/../<skill>)
const auditCandidates = [
  path.join(rootDir, 'devsecops-audit', 'scripts', 'audit.js'),
  path.join(rootDir, 'skills', 'devsecops-audit', 'scripts', 'audit.js'),
  path.join(rootDir, '..', 'devsecops-audit', 'scripts', 'audit.js')
];

const qaCandidates = [
  path.join(rootDir, 'audit-code-full', 'scripts', 'audit-full.js'),
  path.join(rootDir, 'skills', 'audit-code-full', 'scripts', 'audit-full.js'),
  path.join(rootDir, '..', 'audit-code-full', 'scripts', 'audit-full.js')
];

const studioCandidates = [
  path.join(rootDir, 'design-studio', 'scripts', 'studio-server.js'),
  path.join(rootDir, 'skills', 'design-studio', 'scripts', 'studio-server.js'),
  path.join(rootDir, '..', 'design-studio', 'scripts', 'studio-server.js')
];

const commands = {
  run: path.join(rootDir, 'scripts', 'orch-pipeline.js'),
  doctor: path.join(rootDir, 'scripts', 'doctor.js'),
  init: path.join(rootDir, 'scripts', 'init.js'),
  switch: path.join(rootDir, 'scripts', 'switch-version.js'),
  test: path.join(rootDir, 'scripts', 'test-all.js'),
  audit: auditCandidates.find((c) => fs.existsSync(c)) || null,
  qa: qaCandidates.find((c) => fs.existsSync(c)) || null,
  studio: studioCandidates.find((c) => fs.existsSync(c)) || null
};
const searchedPaths = {
  audit: auditCandidates,
  qa: qaCandidates,
  studio: studioCandidates
};

function printHelp() {
  console.log(`
⚡ ENTERPRISE AI SUITE — CLI MASTER (v${suiteVersion})

Uso:
  orch <comando> [opções]
  node bin/orch.js <comando> [opções]

Comandos Disponíveis:
  🚀 run [dir] "[meta]" Executa o pipeline unificado de todas as skills (0 tokens)
  🩺 doctor            Executa diagnóstico completo de ambiente e subagentes
  ⚙️  init              Inicializa e calibra o projeto detectando a stack
  🔄 switch [versao]   Troca a versão da suite sem precisar clonar via git
  🧪 test              Roda a bateria de testes automatizados do ecossistema
  🔒 audit             Executa a auditoria DevSecOps dos 18 pilares OWASP
  🕵️‍♂️ qa [dir]          Executa a auditoria QA Brute-Force (4 Agentes + Code-Map)
  🎨 studio [dir]      Abre o Design Studio Co-Pilot ao vivo no navegador (A/B/C + Pinos)

Exemplos:
  orch doctor
  orch qa .
  orch run . --qa
  orch init --force
`);
}

if (command === 'help' || command === '--help' || command === '-h') {
  printHelp();
  process.exit(0);
}

if (!Object.prototype.hasOwnProperty.call(commands, command)) {
  console.error(`❌ Comando desconhecido: "${command}"\n`);
  printHelp();
  process.exit(1);
}

const targetScript = commands[command];

if (!targetScript) {
  console.error(`❌ Script do comando "${command}" não encontrado nesta instalação. Caminhos procurados:`);
  (searchedPaths[command] || []).forEach((p) => console.error(`   - ${p}`));
  process.exit(2);
}

const subArgs = args.slice(1);
const child = spawn(process.execPath, [targetScript, ...subArgs], {
  stdio: 'inherit',
  cwd: process.cwd()
});

// Repassa o código de saída do script; se ele terminou por sinal (code === null), sai com 1
child.on('exit', (code) => {
  process.exit(code === null ? 1 : code);
});
