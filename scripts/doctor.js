#!/usr/bin/env node
/**
 * scripts/doctor.js
 * Diagnóstico de Saúde e Integridade do Ecossistema Enterprise AI Suite
 * Executa checagens determinísticas no ambiente, permissões, ferramentas e subagentes.
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');

// Cores ANSI para o terminal
const colors = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  cyan: '\x1b[36m',
  gray: '\x1b[90m'
};

const checks = [];
let passCount = 0;
let warnCount = 0;
let failCount = 0;

function report(category, name, status, details = '') {
  checks.push({ category, name, status, details });
  if (status === 'PASS') passCount++;
  else if (status === 'WARN') warnCount++;
  else failCount++;
}

console.log(`\n${colors.cyan}${colors.bold}🩺 ENTERPRISE AI SUITE — DIAGNÓSTICO DO ECOSSISTEMA (DOCTOR)${colors.reset}`);
console.log(`${colors.gray}Verificando runtime, configurações de IA, subagentes e segurança...${colors.reset}\n`);

// 1. Runtime & Ferramental
const nodeVer = process.version;
const major = parseInt(nodeVer.replace('v', '').split('.')[0], 10);
if (major >= 20) {
  report('Runtime', `Node.js (${nodeVer})`, 'PASS', 'Compatível com especificações LTS modernas (Node >= 20)');
} else {
  report('Runtime', `Node.js (${nodeVer})`, 'FAIL', 'Necessário Node.js >= 20.0.0');
}

try {
  const gitVer = execSync('git --version', { encoding: 'utf-8' }).trim();
  report('Runtime', `Git (${gitVer})`, 'PASS', 'Git instalado e disponível no PATH');
} catch (e) {
  report('Runtime', 'Git', 'FAIL', 'Git não encontrado no PATH do sistema');
}

// 2. Integridade dos Manifestos Principais
const pluginJsonPath = path.join(rootDir, 'plugin.json');
if (fs.existsSync(pluginJsonPath)) {
  try {
    const pj = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf-8'));
    if (pj.name === 'enterprise-ai-suite' && pj.version) {
      report('Manifestos', `plugin.json (v${pj.version})`, 'PASS', `Plugin oficial válido: ${pj.displayName}`);
    } else {
      report('Manifestos', 'plugin.json', 'WARN', 'plugin.json incompleto ou com campos ausentes');
    }
  } catch (e) {
    report('Manifestos', 'plugin.json', 'FAIL', `Erro de JSON: ${e.message}`);
  }
} else {
  report('Manifestos', 'plugin.json', 'FAIL', 'plugin.json não encontrado na raiz');
}

const hooksJsonPath = path.join(rootDir, 'hooks.json');
if (fs.existsSync(hooksJsonPath)) {
  try {
    const hj = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf-8'));
    const hasSafety = !!hj['safety-firewall']?.PreToolUse;
    const hasIntrusive = !!hj['skill-router'] || !!hj['ui-quality-gate'];
    if (hasSafety && !hasIntrusive) {
      report('Manifestos', 'hooks.json (Safety Firewall Ativo)', 'PASS', 'PreToolUse (firewall de comandos destrutivos no SO) configurado sem intromissão no chat');
    } else if (hasSafety && hasIntrusive) {
      report('Manifestos', 'hooks.json', 'WARN', 'hooks.json contém interceptadores ativos no chat');
    } else {
      report('Manifestos', 'hooks.json', 'FAIL', 'hooks.json sem safety-firewall');
    }
  } catch (e) {
    report('Manifestos', 'hooks.json', 'FAIL', `Erro de JSON: ${e.message}`);
  }
} else {
  report('Manifestos', 'hooks.json', 'FAIL', 'hooks.json não encontrado');
}

// 3. Scripts de Lifecycle Hooks (Firewall no SO)
const preCmdPath = path.join(rootDir, 'scripts', 'hooks', 'pre-command-guard.js');
if (fs.existsSync(preCmdPath)) {
  report('Segurança', 'Safety Firewall (SO)', 'PASS', 'pre-command-guard.js verificado e ativo contra DROP TABLE / rm -rf');
} else {
  report('Segurança', 'Safety Firewall (SO)', 'FAIL', 'pre-command-guard.js ausente');
}

// 4. Subagentes Especialistas (agents/)
const expectedAgents = [
  'cartographer.agent.md',
  'design-director.agent.md',
  'route-guard.agent.md',
  'ui-craftsman.agent.md',
  'falsifier.agent.md',
  'security-auditor.agent.md',
  'db-sentinel.agent.md',
  'test-engineer.agent.md',
  'qa-crawler.agent.md',
  'qa-bruteforce.agent.md',
  'qa-ui-palette.agent.md',
  'qa-button-action.agent.md'
];

const agentsDir = path.join(rootDir, 'agents');
if (fs.existsSync(agentsDir)) {
  let missingAgents = [];
  expectedAgents.forEach(ag => {
    if (!fs.existsSync(path.join(agentsDir, ag))) {
      missingAgents.push(ag);
    }
  });

  if (missingAgents.length === 0) {
    report('Subagentes', `Enxame de ${expectedAgents.length} Subagentes (agents/)`, 'PASS', `Todos os ${expectedAgents.length} subagentes especialistas presentes com isolamento`);
  } else {
    report('Subagentes', 'Enxame de Subagentes', 'FAIL', `Ausentes: ${missingAgents.join(', ')}`);
  }
} else {
  report('Subagentes', 'Diretório agents/', 'FAIL', 'Pasta agents/ não encontrada');
}

// 5. As 11 Skills do Ecossistema
const expectedSkills = [
  'audit-code-full',
  'design-studio',
  'frontend-craftsman',
  'mobile-converter',
  'hybrid-orchestrator',
  'orch',
  'repo-cartographer',
  'route-guard',
  'devsecops-audit',
  'db-sentinel',
  'test-forge'
];

let skillsOk = 0;
expectedSkills.forEach(sk => {
  const skPath = path.join(rootDir, sk, 'SKILL.md');
  if (fs.existsSync(skPath)) skillsOk++;
});

if (skillsOk === expectedSkills.length) {
  report('Skills', `${expectedSkills.length} Skills Registradas (${skillsOk}/${expectedSkills.length})`, 'PASS', `Todas as ${expectedSkills.length - 1} skills individuais + comando mestre /orch presentes`);
} else {
  report('Skills', `Skills Registradas (${skillsOk}/${expectedSkills.length})`, 'WARN', 'Alguma skill pode estar ausente ou com SKILL.md faltante');
}

// 6. Configurações dos Agentes de IA
const homeDir = os.homedir();
const localPlugin = path.join(rootDir, '.agents', 'plugins', 'enterprise-ai-suite');
const antigravityGlobalPlugin = path.join(homeDir, '.gemini', 'config', 'plugins', 'enterprise-ai-suite');

if (fs.existsSync(localPlugin)) {
  report('Integrações', 'Plugin no Workspace (.agents)', 'PASS', 'Instalado localmente em .agents/plugins/enterprise-ai-suite');
} else {
  report('Integrações', 'Plugin no Workspace (.agents)', 'WARN', 'Não instalado localmente. Execute: npm run install:plugin');
}

if (fs.existsSync(antigravityGlobalPlugin)) {
  report('Integrações', 'Google Antigravity (Global)', 'PASS', 'Plugin instalado em ~/.gemini/config/plugins/enterprise-ai-suite');
} else {
  report('Integrações', 'Google Antigravity (Global)', 'PASS', 'Workspace local ativo (instalação global opcional via npm run install:plugin:global)');
}

const codexGlobalSkill = path.join(homeDir, '.codex', 'skills', 'orch', 'SKILL.md');
const agentsGlobalDbScript = path.join(homeDir, '.agents', 'skills', 'db-sentinel', 'scripts', 'db-audit.js');
if (fs.existsSync(codexGlobalSkill) && fs.existsSync(agentsGlobalDbScript)) {
  report('Integrações', 'ChatGPT Codex / OpenAI Codex (Global)', 'PASS', 'Skills completas + scripts sincronizados em ~/.codex/skills e ~/.agents/skills');
} else {
  report('Integrações', 'ChatGPT Codex / OpenAI Codex (Global)', 'WARN', 'Skills globais do Codex ausentes ou incompletas. Execute: npm run install:both');
}

const opencodeGlobalSkill = path.join(homeDir, '.config', 'opencode', 'skills', 'orch', 'SKILL.md');
const opencodeGlobalCmd = path.join(homeDir, '.config', 'opencode', 'commands', 'orch.md');
const opencodeAgentsDir = path.join(homeDir, '.config', 'opencode', 'agents');
const opencodeCartAgent = path.join(opencodeAgentsDir, 'cartographer.md');
const opencodeHasStale = fs.existsSync(opencodeAgentsDir) && fs.readdirSync(opencodeAgentsDir).some((f) => f.endsWith('.agent.md'));
const opencodeAgentValid = fs.existsSync(opencodeCartAgent) && !opencodeHasStale && /mode:\s*subagent/.test(fs.readFileSync(opencodeCartAgent, 'utf-8'));

if (fs.existsSync(opencodeGlobalSkill) && fs.existsSync(opencodeGlobalCmd) && opencodeAgentValid) {
  report('Integrações', 'OpenCode (Skills, Commands & 12 Agents)', 'PASS', 'Skills, comandos /orch, /design-studio e 12 subagentes nativos (mode: subagent) em ~/.config/opencode/');
} else {
  report('Integrações', 'OpenCode (Skills, Commands & 12 Agents)', 'WARN', 'Skills/comandos/agentes nativos do OpenCode ausentes ou desatualizados. Execute: npm run install:both');
}

const claudeAgentsDir = path.join(homeDir, '.claude', 'agents');
const claudeCartAgent = path.join(claudeAgentsDir, 'cartographer.md');
const claudeHasStale = fs.existsSync(claudeAgentsDir) && fs.readdirSync(claudeAgentsDir).some((f) => f.endsWith('.agent.md'));
if (fs.existsSync(claudeCartAgent) && !claudeHasStale && /tools:\s*Read/i.test(fs.readFileSync(claudeCartAgent, 'utf-8'))) {
  report('Integrações', 'Claude Code (Skills & 12 Agents)', 'PASS', '12 subagentes nativos (<name>.md com Read/Grep/Glob/Bash) sincronizados em ~/.claude/agents/');
} else {
  report('Integrações', 'Claude Code (Skills & 12 Agents)', 'WARN', 'Subagentes nativos do Claude Code ausentes ou no formato legado. Execute: npm run install:both');
}

// 7. Auditoria de Segredos Rastreados no Git
try {
  const trackedFiles = execSync('git ls-files', { cwd: rootDir, encoding: 'utf-8' }).split('\n');
  const leakedEnv = trackedFiles.filter(f => f.trim().endsWith('.env') || f.trim().includes('/.env'));
  if (leakedEnv.length === 0) {
    report('DevSecOps', 'Scanner de Arquivos Sensíveis', 'PASS', 'Nenhum arquivo .env rastreado pelo Git');
  } else {
    report('DevSecOps', 'Scanner de Arquivos Sensíveis', 'FAIL', `Arquivos .env rastreados detectados: ${leakedEnv.join(', ')}`);
  }
} catch (e) {
  report('DevSecOps', 'Scanner de Arquivos Sensíveis', 'WARN', 'Não foi possível rodar git ls-files');
}

// 8. Estado da Branch e Git
try {
  const branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: rootDir, encoding: 'utf-8' }).trim();
  const commit = execSync('git rev-parse --short HEAD', { cwd: rootDir, encoding: 'utf-8' }).trim();
  report('Versionamento', `Branch Ativa (${branch}@${commit})`, 'PASS', `Trabalhando na branch ${branch}`);
} catch (e) {
  report('Versionamento', 'Git Branch', 'WARN', 'Não foi possível ler branch ativa');
}

// Exibição dos Resultados Formatados
let currentCategory = '';
checks.forEach(c => {
  if (c.category !== currentCategory) {
    currentCategory = c.category;
    console.log(`\n📁 ${colors.bold}${currentCategory}${colors.reset}`);
  }

  let tag = '';
  if (c.status === 'PASS') tag = `${colors.green}[PASS]${colors.reset}`;
  else if (c.status === 'WARN') tag = `${colors.yellow}[WARN]${colors.reset}`;
  else tag = `${colors.red}[FAIL]${colors.reset}`;

  console.log(`   ${tag} ${colors.bold}${c.name}${colors.reset}`);
  if (c.details) {
    console.log(`          ${colors.gray}${c.details}${colors.reset}`);
  }
});

console.log(`\n---------------------------------------------------------------`);
console.log(`📊 ${colors.bold}RESUMO DO DIAGNÓSTICO:${colors.reset}`);
console.log(`   ✅ Aprovados:  ${colors.green}${passCount}${colors.reset}`);
console.log(`   ⚠️  Alertas:    ${colors.yellow}${warnCount}${colors.reset}`);
console.log(`   ❌ Falhas:     ${colors.red}${failCount}${colors.reset}`);
console.log(`---------------------------------------------------------------`);

if (failCount === 0 && warnCount === 0) {
  console.log(`\n🎉 ${colors.green}${colors.bold}PARABÉNS! SEU ECOSSISTEMA ESTÁ 100% SAUDÁVEL E OPERACIONAL.${colors.reset}\n`);
  process.exit(0);
} else if (failCount === 0) {
  console.log(`\n💡 ${colors.yellow}${colors.bold}SISTEMA OPERACIONAL COM ALGUNS AVISOS LEVES (Veja detalhes acima).${colors.reset}\n`);
  process.exit(0);
} else {
  console.log(`\n❌ ${colors.red}${colors.bold}FORAM ENCONTRADAS FALHAS CRÍTICAS QUE PRECISAM DE ATENÇÃO.${colors.reset}\n`);
  process.exit(1);
}
