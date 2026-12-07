const fs = require('fs');
const path = require('path');

console.log('🧪 Validando arquivos da skill orch...\n');

const rootDir = path.resolve(__dirname, '..');
const filesToCheck = [
  'SKILL.md',
  'install.js',
  'orch.mdc',
  'AGENTS.md',
  'README.md',
  'package.json'
];

let errors = 0;

filesToCheck.forEach((file) => {
  const filePath = path.join(rootDir, file);
  if (!fs.existsSync(filePath)) {
    console.error(`❌ Arquivo ausente: ${file}`);
    errors++;
  } else {
    const stats = fs.statSync(filePath);
    console.log(`✅ ${file} (${stats.size} bytes)`);
  }
});

// Checar frontmatter do SKILL.md
const skillContent = fs.readFileSync(path.join(rootDir, 'SKILL.md'), 'utf8');
if (!skillContent.startsWith('---')) {
  console.error('❌ SKILL.md não possui YAML frontmatter de abertura (---)');
  errors++;
} else if (!skillContent.includes('name: orch')) {
  console.error('❌ SKILL.md não possui "name: orch" no frontmatter');
  errors++;
} else {
  console.log('✅ SKILL.md: Frontmatter válido e nome correspondente.');
}

// Regressão v2.8.1: garantir que /orch exige leitura cirúrgica dos arquivos da demanda e preenchimento do Plano Técnico Real no PLAN.md
if (skillContent.includes('ZERO TOKENS DE LEITURA')) {
  console.error('❌ SKILL.md não pode proibir a leitura dos arquivos da demanda no Turno 1 ("ZERO TOKENS DE LEITURA")');
  errors++;
} else if (!skillContent.includes('Plano de Ação Técnico Real') || !skillContent.includes('LEITURA CIRÚRGICA DA DEMANDA')) {
  console.error('❌ SKILL.md deve instruir leitura cirúrgica da demanda e escrita do Plano de Ação Técnico Real no .plan/PLAN.md');
  errors++;
} else {
  console.log('✅ SKILL.md: Protocolo híbrido (Pipeline 0 tokens + Leitura Cirúrgica + Plano Técnico Real no PLAN.md) verificado.');
}

if (errors > 0) {
  console.error(`\n❌ Falha na validação: ${errors} erro(s) encontrado(s).`);
  process.exit(1);
} else {
  console.log('\n🎉 Todos os componentes da skill orch validados com 100% de integridade!');
}
