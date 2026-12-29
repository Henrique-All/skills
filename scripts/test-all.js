#!/usr/bin/env node
/**
 * scripts/test-all.js - Validador Universal do Monorepo (Enterprise AI Suite v2.8.2)
 * Executa testes de integridade das skills, do Plugin oficial, dos Subagentes e dos Hooks.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf-8'));

console.log('===============================================================');
console.log(`🧪 MONOREPO CI — VALIDANDO ENTERPRISE AI SUITE v${rootPkg.version}`);
console.log('   (11 Skills + Plugin Oficial + 12 Subagentes + Hooks Reativos)');
console.log('===============================================================\n');

let hasFailures = false;

// 1. VALIDAR COMPONENTES DO PLUGIN NATIVO
console.log('📦 [1/3] Validando Manifesto do Plugin e Configurações...');
try {
  // plugin.json
  const pluginJsonPath = path.join(rootDir, 'plugin.json');
  if (!fs.existsSync(pluginJsonPath)) throw new Error('plugin.json não encontrado na raiz!');
  const pluginJson = JSON.parse(fs.readFileSync(pluginJsonPath, 'utf-8'));
  if (!pluginJson.name || !pluginJson.displayName || !pluginJson.version) {
    throw new Error('plugin.json com campos obrigatórios ausentes!');
  }
  console.log(`   ✅ plugin.json válido: ${pluginJson.displayName} (v${pluginJson.version})`);

  // hooks.json
  const hooksJsonPath = path.join(rootDir, 'hooks.json');
  if (!fs.existsSync(hooksJsonPath)) throw new Error('hooks.json não encontrado na raiz!');
  const hooksJson = JSON.parse(fs.readFileSync(hooksJsonPath, 'utf-8'));
  if (!hooksJson['safety-firewall']) {
    throw new Error('hooks.json não contém safety-firewall!');
  }
  if (hooksJson['skill-router'] || hooksJson['ui-quality-gate']) {
    throw new Error('hooks.json não deve conter hooks intrusivos no chat (skill-router ou ui-quality-gate)!');
  }
  console.log('   ✅ hooks.json configurado de forma limpa (apenas safety-firewall no SO, zero intromissão no chat)');

  // scripts/hooks/
  const preGuardPath = path.join(rootDir, 'scripts', 'hooks', 'pre-command-guard.js');
  if (!fs.existsSync(preGuardPath)) throw new Error('scripts/hooks/pre-command-guard.js não encontrado!');
  const postCartPath = path.join(rootDir, 'scripts', 'hooks', 'post-edit-cartography.js');
  if (!fs.existsSync(postCartPath)) throw new Error('scripts/hooks/post-edit-cartography.js não encontrado!');
  const testPostCart = execSync(`node "${postCartPath}"`, { input: JSON.stringify({}), encoding: 'utf-8' });
  if (testPostCart.trim() !== '{}') throw new Error('post-edit-cartography.js deve retornar {} silencioso!');
  console.log('   ✅ Scripts de hooks (pre-command-guard.js & post-edit-cartography.js) verificados');

  // Testar funcionalidade do firewall pre-command-guard.js (suíte completa)
  execSync(`node "${path.join(rootDir, 'scripts', 'test-firewall.js')}"`, { stdio: 'inherit' });

  // Testar registro do firewall no Claude Code (~/.claude/settings.json com caminho absoluto)
  execSync(`node "${path.join(rootDir, 'scripts', 'test-claude-hooks.js')}"`, { stdio: 'inherit' });

  // Testar segurança do instalador e seletor de versão (install.js & switch-version.js)
  execSync(`node "${path.join(rootDir, 'scripts', 'test-install-security.js')}"`, { stdio: 'inherit' });

  // Validar paridade dos utilitários compartilhados entre frontend-craftsman e mobile-converter
  const craftBlocks = fs.readFileSync(path.join(rootDir, 'frontend-craftsman', 'scripts', 'lib', 'style-blocks.js'), 'utf-8');
  const mobileBlocks = fs.readFileSync(path.join(rootDir, 'mobile-converter', 'scripts', 'lib', 'style-blocks.js'), 'utf-8');
  if (craftBlocks !== mobileBlocks) {
    throw new Error('scripts/lib/style-blocks.js difere entre frontend-craftsman e mobile-converter!');
  }
  const craftVisual = fs.readFileSync(path.join(rootDir, 'frontend-craftsman', 'scripts', 'visual-check.js'), 'utf-8');
  const mobileVisual = fs.readFileSync(path.join(rootDir, 'mobile-converter', 'scripts', 'visual-check.js'), 'utf-8');
  if (craftVisual !== mobileVisual) {
    throw new Error('scripts/visual-check.js difere entre frontend-craftsman e mobile-converter!');
  }
  console.log('   ✅ Paridade de código verificada: style-blocks.js e visual-check.js idênticos');

} catch (err) {
  console.error(`   ❌ Falha na validação do Plugin: ${err.message}`);
  hasFailures = true;
}

// 1.1 CONSISTENCIA DE VERSOES E DO NUCLEO COMPARTILHADO (shared/)
try {
  execSync(`node "${path.join(rootDir, 'scripts', 'sync-versions.js')}" --check`, { stdio: 'inherit' });
  execSync(`node "${path.join(rootDir, 'scripts', 'sync-shared.js')}" --check`, { stdio: 'inherit' });
} catch (err) {
  console.error('   ❌ Versões ou núcleo compartilhado fora de sincronia (rode sync-versions.js / sync-shared.js).');
  hasFailures = true;
}

// 1.2 TESTES DIRETOS DO NUCLEO COMPARTILHADO (shared/suite-core.js)
try {
  execSync(`node "${path.join(rootDir, 'shared', 'test', 'suite-core.check.js')}"`, { stdio: 'inherit' });
} catch (err) {
  console.error('   ❌ Testes do núcleo compartilhado (shared/test/suite-core.check.js) falharam.');
  hasFailures = true;
}

// 2. VALIDAR SUBAGENTES DEDICADOS
console.log('\n🤖 [2/3] Validando 12 Subagentes Especialistas (agents/)...');
const expectedSubagents = [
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

const actualAgentFiles = fs.readdirSync(path.join(rootDir, 'agents')).filter(f => f.endsWith('.agent.md'));
if (actualAgentFiles.length !== expectedSubagents.length) {
  console.error(`   ❌ Contagem de subagentes divergente em agents/: ${actualAgentFiles.length} (esperado ${expectedSubagents.length})`);
  hasFailures = true;
}

for (const agentFile of expectedSubagents) {
  const agentPath = path.join(rootDir, 'agents', agentFile);
  if (!fs.existsSync(agentPath)) {
    console.error(`   ❌ Subagente ausente: ${agentFile}`);
    hasFailures = true;
  } else {
    const content = fs.readFileSync(agentPath, 'utf-8');
    if (!content.startsWith('---') || !content.includes('name:')) {
      console.error(`   ❌ Subagente ${agentFile} com frontmatter YAML inválido!`);
      hasFailures = true;
    } else {
      console.log(`   ✅ Subagente [${agentFile}] verificado`);
    }
  }
}

// 3. VALIDAR SKILLS INDIVIDUAIS
console.log('\n📚 [3/3] Validando Testes Unitários de Cada uma das 11 Skills...');
const entries = fs.readdirSync(rootDir, { withFileTypes: true });
const skillDirs = entries
  .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'scripts' && e.name !== 'agents' && e.name !== 'rules')
  .filter((e) => fs.existsSync(path.join(rootDir, e.name, 'SKILL.md')))
  .map((e) => e.name);

if (skillDirs.length !== 11) {
  console.error(`   ❌ Contagem de skills divergente: ${skillDirs.length} (esperado 11)`);
  hasFailures = true;
}

const readmeContent = fs.readFileSync(path.join(rootDir, 'README.md'), 'utf-8');
if (/7\s+subagentes/i.test(readmeContent) || /9\s+skills/i.test(readmeContent)) {
  console.error('   ❌ README.md ainda contém contagens desatualizadas ("7 subagentes" ou "9 skills")!');
  hasFailures = true;
}

console.log(`🔍 Skills detectadas (${skillDirs.length}): ${skillDirs.join(', ')}\n`);

for (const skillName of skillDirs) {
  const skillPath = path.join(rootDir, skillName);
  console.log(`▶️  Testando skill: [${skillName}]...`);

  // Validar frontmatter YAML (name, description) e arquivos referenciados em references/ no SKILL.md
  const skillMdContent = fs.readFileSync(path.join(skillPath, 'SKILL.md'), 'utf-8');
  const fmMatch = skillMdContent.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!fmMatch || !/^name:\s*\S+/m.test(fmMatch[1]) || !/^description:\s*\S+/m.test(fmMatch[1])) {
    console.error(`❌ [${skillName}/SKILL.md] Frontmatter YAML inválido (name e description obrigatórios)!`);
    hasFailures = true;
  }
  const refMatches = [...skillMdContent.matchAll(/references\/[A-Za-z0-9_./-]+\.md/g)].map(m => m[0]);
  for (const refRel of refMatches) {
    if (!fs.existsSync(path.join(skillPath, refRel))) {
      console.error(`❌ [${skillName}/SKILL.md] Referência quebrada: ${refRel} não existe!`);
      hasFailures = true;
    }
  }
  
  try {
    execSync('npm test', { cwd: skillPath, stdio: 'inherit' });
    console.log(`✅ [${skillName}] aprovado!\n`);
  } catch (err) {
    console.error(`❌ [${skillName}] falhou nos testes!\n`);
    hasFailures = true;
  }
}

// 4. VALIDAR HIGIENE DE LINKS, ÂNCORAS E AUSÊNCIA DE CAMINHOS LOCAIS HARDCODED
try {
  const headings = [...readmeContent.matchAll(/^#{1,6}\s+(.+)$/gm)].map(m =>
    m[1].trim().toLowerCase().replace(/[`*~]/g, '').replace(/[^\p{L}\p{N}\s-]/gu, '').replace(/\s/g, '-')
  );
  for (const m of readmeContent.matchAll(/\[([^\]]+)\]\(#([^)]+)\)/g)) {
    const anchor = decodeURIComponent(m[2]).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '');
    if (!headings.includes(anchor)) {
      throw new Error(`Âncora quebrada no README.md: #${m[2]}`);
    }
  }
  const tracked = execSync('git ls-files', { cwd: rootDir, encoding: 'utf-8' }).split('\n').filter(Boolean);
  for (const rel of tracked) {
    if (rel === 'AUDIT_REPORT.md' || rel === 'scripts/test-all.js') continue;
    const abs = path.join(rootDir, rel);
    if (!fs.existsSync(abs) || fs.statSync(abs).isDirectory()) continue;
    const txt = fs.readFileSync(abs, 'utf-8');
    if (/file:\/\/\/[a-zA-Z]:\/Users\//i.test(txt)) {
      throw new Error(`Caminho local hardcoded detectado em ${rel}`);
    }
  }
  console.log('✅ Higiene geral validada: âncoras do README, frontmatters SKILL.md, references/ e ausência de caminhos pessoais.');
} catch (err) {
  console.error(`❌ Falha de higiene geral: ${err.message}`);
  hasFailures = true;
}

if (hasFailures) {
  console.error('💥 Erros encontrados no pipeline de validação do monorepo.');
  process.exit(1);
} else {
  console.log('===============================================================');
  console.log('🎉 100% DOS COMPONENTES (PLUGIN + SUBAGENTES + SKILLS) APROVADOS!');
  console.log('===============================================================\n');
}
