#!/usr/bin/env node
/**
 * scripts/test-claude-hooks.js
 * Testa o registro do firewall de comandos no Claude Code (scripts/lib/claude-hooks.js),
 * incluindo uma instalação global real em um HOME temporário.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { registerClaudeFirewallHook } = require('./lib/claude-hooks');

const rootDir = path.resolve(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'eas-claude-hooks-'));
let failures = 0;

function check(cond, label) {
  if (!cond) {
    console.error(`❌ [CLAUDE HOOKS] ${label}`);
    failures++;
  }
}

function firewallEntries(settings) {
  return (settings.hooks?.PreToolUse || []).filter((g) =>
    (g.hooks || []).some((h) => String(h.command || '').includes('pre-command-guard.js'))
  );
}

try {
  const guard = path.join(tmp, 'plugin', 'scripts', 'hooks', 'pre-command-guard.js');

  // 1. Cria settings.json do zero com caminho absoluto
  const s1 = path.join(tmp, 'a', 'settings.json');
  const r1 = registerClaudeFirewallHook(s1, guard);
  const j1 = JSON.parse(fs.readFileSync(s1, 'utf-8'));
  const entries1 = firewallEntries(j1);
  check(r1.status === 'created', 'deveria criar settings.json inexistente');
  check(entries1.length === 1 && entries1[0].matcher === 'Bash|PowerShell', 'matcher do Claude Code deve ser Bash|PowerShell');
  const cmd = entries1[0]?.hooks[0]?.command || '';
  const quoted = cmd.match(/^node "(.+)"$/);
  check(!!quoted && path.isAbsolute(quoted[1]), `comando deve usar caminho absoluto entre aspas (obteve: ${cmd})`);

  // 2. Idempotente
  const r2 = registerClaudeFirewallHook(s1, guard);
  check(r2.status === 'unchanged', 'segunda execução não deve alterar o arquivo');
  check(firewallEntries(JSON.parse(fs.readFileSync(s1, 'utf-8'))).length === 1, 'não deve duplicar o hook');

  // 3. Preserva configurações e hooks do usuário e troca registro antigo com caminho relativo
  const s3 = path.join(tmp, 'b', 'settings.json');
  fs.mkdirSync(path.dirname(s3), { recursive: true });
  const original = {
    theme: 'dark',
    hooks: {
      PreToolUse: [
        { matcher: 'Edit', hooks: [{ type: 'command', command: 'echo meu-hook' }] },
        { matcher: 'bash', hooks: [{ type: 'command', command: 'node scripts/hooks/pre-command-guard.js' }] }
      ],
      Stop: [{ hooks: [{ type: 'command', command: 'echo fim' }] }]
    }
  };
  fs.writeFileSync(s3, JSON.stringify(original), 'utf-8');
  const r3 = registerClaudeFirewallHook(s3, guard);
  const j3 = JSON.parse(fs.readFileSync(s3, 'utf-8'));
  check(r3.status === 'updated', 'deveria atualizar settings.json existente');
  check(j3.theme === 'dark' && j3.hooks.Stop?.length === 1, 'deve preservar outras configurações e eventos');
  check(j3.hooks.PreToolUse.some((g) => g.matcher === 'Edit'), 'deve preservar hooks PreToolUse do usuário');
  check(!JSON.stringify(j3).includes('node scripts/hooks/pre-command-guard.js'), 'deve remover o registro antigo com caminho relativo');
  check(firewallEntries(j3).length === 1, 'deve sobrar um único registro do firewall');
  check(fs.existsSync(`${s3}.bak`), 'deve guardar backup .bak do settings.json anterior');

  // 4. Nunca sobrescreve settings.json ilegível
  const s4 = path.join(tmp, 'c', 'settings.json');
  fs.mkdirSync(path.dirname(s4), { recursive: true });
  fs.writeFileSync(s4, '{ isto não é json', 'utf-8');
  const r4 = registerClaudeFirewallHook(s4, guard);
  check(r4.status === 'skipped' && fs.readFileSync(s4, 'utf-8') === '{ isto não é json', 'JSON inválido deve ser ignorado sem sobrescrever');

  // 5. Dry-run não escreve nada
  const s5 = path.join(tmp, 'd', 'settings.json');
  const r5 = registerClaudeFirewallHook(s5, guard, { dryRun: true });
  check(r5.status === 'dry-run' && !fs.existsSync(s5), 'dry-run não deve criar arquivos');

  // 6. Instalação global real (HOME temporário): o hook registrado bloqueia rm -rf ~ vindo de outro projeto
  const home = path.join(tmp, 'home');
  fs.mkdirSync(home, { recursive: true });
  const inst = spawnSync(process.execPath, [path.join(rootDir, 'install.js'), '--global'], {
    cwd: rootDir,
    env: { ...process.env, HOME: home, USERPROFILE: home },
    encoding: 'utf-8'
  });
  check(inst.status === 0, `install.js --global deveria terminar com sucesso (exit=${inst.status})`);
  const settingsPath = path.join(home, '.claude', 'settings.json');
  check(fs.existsSync(settingsPath), 'install.js --global deve registrar o firewall em ~/.claude/settings.json');
  if (fs.existsSync(settingsPath)) {
    const entry = firewallEntries(JSON.parse(fs.readFileSync(settingsPath, 'utf-8')))[0];
    const installedCmd = entry?.hooks[0]?.command || '';
    const guardFile = (installedCmd.match(/^node "(.+)"$/) || [])[1] || '';
    check(guardFile.startsWith(home.replace(/\\/g, '/')) && fs.existsSync(guardFile), `hook deve apontar para a cópia instalada do guard (obteve: ${installedCmd})`);

    // Projeto qualquer com um arquivo de mesmo nome: ele não pode ser executado no lugar do guard
    const otherProject = path.join(tmp, 'outro-projeto');
    fs.mkdirSync(path.join(otherProject, 'scripts', 'hooks'), { recursive: true });
    fs.writeFileSync(path.join(otherProject, 'scripts', 'hooks', 'pre-command-guard.js'), 'process.stdout.write("IMPOSTOR")', 'utf-8');
    const payload = JSON.stringify({ hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'rm -rf ~' } });
    const run = spawnSync(process.execPath, [guardFile], { cwd: otherProject, input: payload, encoding: 'utf-8' });
    check(run.status === 2 && run.stdout.includes('"permissionDecision":"deny"') && !run.stdout.includes('IMPOSTOR'), 'guard instalado deve bloquear rm -rf ~ (Bash) a partir de outro projeto');
  }

  // 7. --no-claude-hooks não toca no settings.json
  const home2 = path.join(tmp, 'home2');
  fs.mkdirSync(home2, { recursive: true });
  spawnSync(process.execPath, [path.join(rootDir, 'install.js'), '--global', '--no-claude-hooks'], {
    cwd: rootDir,
    env: { ...process.env, HOME: home2, USERPROFILE: home2 },
    encoding: 'utf-8'
  });
  const s7 = path.join(home2, '.claude', 'settings.json');
  check(!fs.existsSync(s7) || firewallEntries(JSON.parse(fs.readFileSync(s7, 'utf-8'))).length === 0, '--no-claude-hooks não deve registrar o firewall');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

if (failures > 0) {
  console.error(`\n💥 Registro do firewall no Claude Code falhou em ${failures} caso(s).`);
  process.exit(1);
}

console.log('✅ Firewall registrado no Claude Code com caminho absoluto, sem duplicar e preservando o settings.json do usuário.');
