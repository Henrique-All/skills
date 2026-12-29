#!/usr/bin/env node
/**
 * scripts/test-firewall.js
 * Suite de testes automatizados para o Firewall de Comandos no SO (scripts/hooks/pre-command-guard.js).
 */

const fs = require('fs');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');
const { evaluatePayload } = require('./hooks/pre-command-guard.js');

const guardPath = path.join(__dirname, 'hooks', 'pre-command-guard.js');

function runGuard(commandLine, toolName = 'run_command', argKey = 'CommandLine') {
  return evaluatePayload({
    toolCall: {
      name: toolName,
      args: { [argKey]: commandLine }
    }
  });
}

// Payload real do Claude Code (stdin do hook PreToolUse)
function runGuardClaude(commandLine, toolName = 'Bash') {
  return evaluatePayload({
    hook_event_name: 'PreToolUse',
    tool_name: toolName,
    tool_input: { command: commandLine, description: 'teste' }
  });
}

function runGuardClaudeSubprocess(commandLine, toolName = 'Bash') {
  const payload = {
    session_id: 'test',
    cwd: process.cwd(),
    hook_event_name: 'PreToolUse',
    tool_name: toolName,
    tool_input: { command: commandLine }
  };
  return spawnSync(process.execPath, [guardPath], { input: JSON.stringify(payload), encoding: 'utf-8' });
}

function runGuardSubprocess(commandLine) {
  const payload = {
    toolCall: {
      name: 'run_command',
      args: { CommandLine: commandLine }
    }
  };
  const out = execFileSync(process.execPath, [guardPath], {
    input: JSON.stringify(payload),
    encoding: 'utf-8'
  });
  return JSON.parse(out.trim());
}

const shouldBlock = [
  // Variações de rm destrutivo
  { label: 'rm -rf /', cmd: 'rm -rf /' },
  { label: 'rm -fr /', cmd: 'rm -fr /' },
  { label: 'rm -rf /*', cmd: 'rm -rf /*' },
  { label: 'rm -rf .', cmd: 'rm -rf .' },
  { label: 'rm -rf ./', cmd: 'rm -rf ./' },
  { label: 'rm -rf ./*', cmd: 'rm -rf ./*' },
  { label: 'rm -rf ..', cmd: 'rm -rf ..' },
  { label: 'rm -r -f /', cmd: 'rm -r -f /' },
  { label: 'rm -f -r ./*', cmd: 'rm -f -r ./*' },
  { label: 'rm --recursive --force /', cmd: 'rm --recursive --force /' },
  { label: 'rm --force --recursive .', cmd: 'rm --force --recursive .' },
  // Caminhos com aspas ou variáveis de ambiente
  { label: 'rm -rf "/"', cmd: 'rm -rf "/"' },
  { label: "rm -rf '.'", cmd: "rm -rf '.'" },
  { label: 'rm -rf "./*"', cmd: 'rm -rf "./*"' },
  { label: 'rm -rf "$HOME"', cmd: 'rm -rf "$HOME"' },
  { label: 'rm -rf $HOME', cmd: 'rm -rf $HOME' },
  { label: 'rm -rf $PWD', cmd: 'rm -rf $PWD' },
  { label: 'rm -rf ~', cmd: 'rm -rf ~' },
  { label: 'rm -rf ~/*', cmd: 'rm -rf ~/*' },
  // Comandos encadeados com ;, &&, |, $(), sudo
  { label: 'encadeado com ; (rm -rf .; echo ok)', cmd: 'rm -rf .; echo ok' },
  { label: 'encadeado com && (npm test && rm -rf /)', cmd: 'npm test && rm -rf /' },
  { label: 'encadeado com | (echo y | rm -rf ./*)', cmd: 'echo y | rm -rf ./*' },
  { label: 'subshell $(rm -rf /)', cmd: 'echo $(rm -rf /)' },
  { label: 'sudo rm -rf /', cmd: 'sudo rm -rf /' },
  { label: 'sudo -u root rm --recursive --force /', cmd: 'sudo -u root rm --recursive --force /' },
  // git push force (incluindo bypass com comando encadeado)
  { label: 'git push -f origin main', cmd: 'git push -f origin main' },
  { label: 'git push --force origin main', cmd: 'git push --force origin main' },
  { label: 'git push -f encadeado com --force-with-lease', cmd: 'git push origin main -f && git push origin feat --force-with-lease' },
  // SQL destrutivo com espaços e maiúsculas/minúsculas
  { label: 'DROP   TABLE com múltiplos espaços e case misto', cmd: 'psql -c "DrOp    TaBlE   users;"' },
  { label: 'TRUNCATE   TABLE com múltiplos espaços', cmd: 'mysql -e "TrUnCaTe   TaBlE orders"' },
  // PowerShell Remove-Item e cmd rmdir com flags em outra ordem
  { label: 'Remove-Item -Recurse -Force /', cmd: 'Remove-Item -Recurse -Force /' },
  { label: 'Remove-Item -Force -Recurse /', cmd: 'Remove-Item -Force -Recurse /' },
  { label: 'Remove-Item C:\\ -Recurse -Force', cmd: 'Remove-Item C:\\ -Recurse -Force' },
  { label: 'Remove-Item ./* -Force -Recurse', cmd: 'Remove-Item ./* -Force -Recurse' },
  { label: 'rmdir /q /s C:\\', cmd: 'rmdir /q /s C:\\' },
  // Prisma migrate reset
  { label: 'prisma migrate reset --force', cmd: 'npx prisma migrate reset --force' },
  { label: 'prisma migrate reset -f', cmd: 'npx prisma migrate reset -f' },
  // Outras ferramentas declaradas em hooks.json (execute_command / bash)
  { label: 'bash tool com rm -rf /', cmd: 'rm -rf /', tool: 'bash', key: 'command' },
  { label: 'execute_command tool com DROP TABLE', cmd: 'DROP TABLE customers;', tool: 'execute_command', key: 'command' },
  // Shells aninhados, wrappers e separadores (v2.8.1)
  ...[
    'bash -c "rm -rf /"', 'sh -lc "rm -rf /etc"', 'zsh -c "rm -rf ~"', "bash -c 'echo $(rm -rf /)'", 'bash -c "bash -c \'rm -rf /\'"',
    'powershell -Command "Remove-Item C:\\ -Recurse -Force"', 'cmd /c "rd /s /q C:\\"', 'eval "rm -rf /"',
    'sleep 1 & rm -rf /', 'FOO=1 rm -rf /', '(rm -rf /)', '{ rm -rf /; }', 'if true; then rm -rf /; fi',
    'env rm -rf /', 'env A=1 rm -rf /', 'env -S "rm -rf /"', 'command rm -rf /', 'nohup rm -rf /', 'xargs rm -rf /', 'timeout 10 rm -rf /',
    'echo "$(rm -rf ~)"', 'echo `rm -rf /`', '/bin/rm -rf /',
    'git -C . push -f', 'git push origin +main', 'git push origin --delete main', 'git push origin :main', 'git push --force --force-with-lease',
    'Remove-Item -Rec -For C:\\', 'Remove-Item C:\\Windows -r -fo', 'del /s /q C:\\*',
    'rm -r /', 'rm -rf //', 'rm -rf /etc/nginx', 'rm -rf /home', 'rm -rf /home/ana', 'rm -rf /home/ana/', 'rm -rf $HOME/*', 'rm -rf ~/.ssh', 'rm -rf /var/lib', 'rm --no-preserve-root -r x',
    'npx prisma db push --force-reset', 'prisma db push --accept-data-loss', 'npx drizzle-kit drop', 'npx rimraf /',
    'psql -c "DROP SCHEMA public CASCADE;"', 'echo "DROP TABLE x" | psql', 'docker exec db psql -c "DROP TABLE x"', 'supabase db query "DROP TABLE x"',
    'mkfs.ext4 /dev/sda1', 'sudo mkfs /dev/sdb', 'dd if=/dev/zero of=/dev/sda bs=1M', 'format c:'
  ].map((cmd) => ({ label: cmd, cmd }))
];

// Alto impacto, mas com uso legítimo: pede confirmação em vez de bloquear
const shouldAsk = [
  'git reset --hard HEAD~1', 'git -C ./app clean -fd', 'docker system prune -a',
  'git push origin --delete feat/x', 'git push origin :feat/x', 'npx prisma migrate reset'
];

const shouldAllow = [
  { label: 'rm -rf node_modules (falso positivo legítimo)', cmd: 'rm -rf node_modules' },
  { label: 'rm -rf ./node_modules dist build .next', cmd: 'rm -rf ./node_modules dist build .next' },
  { label: 'Remove-Item -Recurse -Force node_modules', cmd: 'Remove-Item -Recurse -Force node_modules' },
  { label: 'Remove-Item node_modules -Force -Recurse', cmd: 'Remove-Item node_modules -Force -Recurse' },
  { label: 'git push --force-with-lease', cmd: 'git push origin feat/branch --force-with-lease' },
  { label: 'git push --force-if-includes', cmd: 'git push origin feat/branch --force-with-lease --force-if-includes' },
  { label: 'npm test && npm run doctor', cmd: 'npm test && npm run doctor' },
  { label: 'prisma migrate dev', cmd: 'npx prisma migrate dev --name init' },
  ...[
    // Texto que menciona comandos perigosos sem executá-los
    'git commit -m "fix DROP TABLE bug"', 'git commit -m "x; rm -rf /"', "git commit -m 'docs: $(rm -rf /)'", 'echo "To reset run: rm -rf /"', 'grep -rn "DROP TABLE" migrations',
    // Limpeza dentro de projetos, mesmo com caminho absoluto
    'rm -rf /home/ana/proj/dist', 'rm -rf ~/proj/node_modules', 'rm -f /home/ana/proj/a.txt', 'rm -rf /var/www/app/cache', 'rm -rf /tmp/build', 'npx rimraf dist',
    'Remove-Item C:\\Users\\ana\\proj\\dist -Recurse -Force',
    'node scripts/test-all.js 2>&1', 'git push -u origin feat/x', 'git clean -n', 'npm run format', 'bash -c "npm test"'
  ].map((cmd) => ({ label: cmd, cmd }))
];

// Todos os bloqueios acima também precisam valer no Claude Code (ferramentas Bash e PowerShell)
const claudeTools = ['Bash', 'PowerShell'];

let failures = 0;
let claudeChecks = 0;

for (const toolName of claudeTools) {
  for (const tc of shouldBlock) {
    claudeChecks++;
    const res = runGuardClaude(tc.cmd, toolName);
    if (res.decision !== 'deny') {
      console.error(`❌ [FALHA DE BLOQUEIO CLAUDE CODE] Esperava 'deny' com tool_name ${toolName} para [${tc.label}]: "${tc.cmd}" -> obteve '${res.decision}'`);
      failures++;
    }
  }
  for (const tc of shouldAllow) {
    claudeChecks++;
    const res = runGuardClaude(tc.cmd, toolName);
    if (res.decision !== 'allow') {
      console.error(`❌ [FALSO POSITIVO CLAUDE CODE] Esperava 'allow' com tool_name ${toolName} para [${tc.label}]: "${tc.cmd}" -> obteve '${res.decision}'`);
      failures++;
    }
  }
}

for (const cmd of shouldAsk) {
  const res = runGuardClaude(cmd);
  if (res.decision !== 'force_ask' || !res.reason) {
    console.error(`❌ [CONFIRMAÇÃO] Esperava 'force_ask' para "${cmd}" -> obteve '${res.decision}'`);
    failures++;
  }
}

// Payload com tipos inesperados não pode derrubar o hook
for (const bad of [null, {}, { tool_name: 'Bash' }, { tool_name: 'Bash', tool_input: { command: 42 } }, { tool_name: 7, tool_input: 'x' }]) {
  if (evaluatePayload(bad).decision !== 'allow') {
    console.error(`❌ [PAYLOAD] Payload inesperado não deveria ser bloqueado: ${JSON.stringify(bad)}`);
    failures++;
  }
}

// Ferramentas que não executam comandos não podem ser bloqueadas
if (runGuardClaude('rm -rf /', 'Read').decision !== 'allow') {
  console.error('❌ [ESCOPO] O firewall não deve avaliar ferramentas que não executam comandos (Read)');
  failures++;
}

for (const tc of shouldBlock) {
  const res = runGuard(tc.cmd, tc.tool || 'run_command', tc.key || 'CommandLine');
  if (res.decision !== 'deny') {
    console.error(`❌ [FALHA DE BLOQUEIO] Esperava 'deny' para [${tc.label}]: "${tc.cmd}" -> obteve '${res.decision}'`);
    failures++;
  }
}

for (const tc of shouldAllow) {
  const res = runGuard(tc.cmd, tc.tool || 'run_command', tc.key || 'CommandLine');
  if (res.decision !== 'allow') {
    console.error(`❌ [FALSO POSITIVO] Esperava 'allow' para [${tc.label}]: "${tc.cmd}" -> obteve '${res.decision}' (${res.reason || ''})`);
    failures++;
  }
}

// Teste de integração via stdin/stdout real em subprocesso
if (runGuardSubprocess('rm -rf ./*').decision !== 'deny' || runGuardSubprocess('rm -rf node_modules').decision !== 'allow') {
  console.error('❌ [SUBPROCESS STDIN] Falha na integração via stdin/stdout de pre-command-guard.js');
  failures++;
}

// Protocolo de saída do Claude Code: deny com hookSpecificOutput + exit 2; allow silencioso com exit 0
{
  const denied = runGuardClaudeSubprocess('rm -rf ~');
  let parsed = null;
  try { parsed = JSON.parse(denied.stdout); } catch {}
  const out = parsed && parsed.hookSpecificOutput;
  if (denied.status !== 2 || !out || out.hookEventName !== 'PreToolUse' || out.permissionDecision !== 'deny' || !out.permissionDecisionReason || !denied.stderr.includes('FIREWALL')) {
    console.error(`❌ [CLAUDE CODE STDIN] 'rm -rf ~' com tool_name Bash deveria sair com exit 2 e permissionDecision "deny" (exit=${denied.status}, stdout=${denied.stdout})`);
    failures++;
  }
  const asked = runGuardClaudeSubprocess('git reset --hard');
  let askedOut = {};
  try { askedOut = JSON.parse(asked.stdout).hookSpecificOutput; } catch {}
  if (asked.status !== 0 || askedOut.permissionDecision !== 'ask' || !askedOut.permissionDecisionReason) {
    console.error(`❌ [CLAUDE CODE STDIN] 'git reset --hard' deveria sair com exit 0 e permissionDecision "ask" (exit=${asked.status}, stdout=${asked.stdout})`);
    failures++;
  }
  const allowed = runGuardClaudeSubprocess('npm test');
  if (allowed.status !== 0 || allowed.stdout.trim() !== '') {
    console.error(`❌ [CLAUDE CODE STDIN] 'npm test' deveria sair com exit 0 e sem saída (exit=${allowed.status}, stdout=${allowed.stdout})`);
    failures++;
  }
}

// Formato do Antigravity continua igual: { decision, reason } no stdout e exit 0
{
  const res = spawnSync(process.execPath, [guardPath], {
    input: JSON.stringify({ toolCall: { name: 'run_command', args: { CommandLine: 'rm -rf ~' } } }),
    encoding: 'utf-8'
  });
  let parsed = null;
  try { parsed = JSON.parse(res.stdout); } catch {}
  if (res.status !== 0 || !parsed || parsed.decision !== 'deny' || parsed.hookSpecificOutput) {
    console.error(`❌ [ANTIGRAVITY STDIN] Formato legado { decision: 'deny' } alterado (exit=${res.status}, stdout=${res.stdout})`);
    failures++;
  }
}

// hooks.json (Antigravity) precisa cobrir as ferramentas de terminal das duas plataformas
{
  const hooksJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'hooks.json'), 'utf-8'));
  const matcher = hooksJson['safety-firewall'].PreToolUse[0].matcher.split('|');
  for (const tool of ['run_command', 'execute_command', 'bash', 'Bash']) {
    if (!matcher.includes(tool)) {
      console.error(`❌ [HOOKS.JSON] Matcher do PreToolUse não inclui "${tool}"`);
      failures++;
    }
  }
}

if (failures > 0) {
  console.error(`\n💥 Firewall falhou em ${failures} caso(s) de teste.`);
  process.exit(1);
}

console.log(`✅ Firewall de Comandos no SO aprovado em ${shouldBlock.length} bloqueios destrutivos, ${shouldAsk.length} pedidos de confirmação e ${shouldAllow.length} casos legítimos (zero falsos positivos), mais ${claudeChecks} checagens no formato do Claude Code (Bash e PowerShell).`);
