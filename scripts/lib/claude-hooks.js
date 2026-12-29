/**
 * scripts/lib/claude-hooks.js
 * Registra o firewall de comandos (pre-command-guard.js) como hook PreToolUse no Claude Code.
 *
 * O Claude Code não lê o hooks.json da raiz (formato do Antigravity). Ele lê hooks em
 * ~/.claude/settings.json (global) ou <projeto>/.claude/settings.local.json (local), no formato:
 *   { "hooks": { "PreToolUse": [ { "matcher": "Bash", "hooks": [ { "type": "command", "command": "..." } ] } ] } }
 *
 * O comando aponta para o caminho ABSOLUTO da cópia instalada do guard, para que nunca rode
 * um arquivo com o mesmo nome dentro do projeto aberto.
 */

const fs = require('fs');
const path = require('path');

const CLAUDE_FIREWALL_MATCHER = 'Bash|PowerShell';
const GUARD_MARKER = 'pre-command-guard.js';

function buildGuardCommand(guardPath) {
  // Barras normais funcionam no Node em todos os sistemas e evitam escapes no Git Bash do Windows.
  const abs = path.resolve(guardPath).replace(/\\/g, '/');
  if (/["`$]/.test(abs)) {
    throw new Error(`Caminho do guard contém caracteres de shell (", \`, $) e não pode ser registrado com segurança: ${abs}`);
  }
  return `node "${abs}"`;
}

function isFirewallHandler(handler) {
  return !!handler && typeof handler.command === 'string' && handler.command.includes(GUARD_MARKER);
}

/**
 * Lê o settings.json, remove registros antigos do firewall e adiciona o novo.
 * Preserva qualquer outra configuração e outros hooks do usuário.
 *
 * @returns {{ status: 'created'|'updated'|'unchanged'|'dry-run'|'skipped', settingsPath: string, command: string, reason?: string }}
 */
function registerClaudeFirewallHook(settingsPath, guardPath, { dryRun = false } = {}) {
  const command = buildGuardCommand(guardPath);
  let settings = {};
  let raw = null;

  if (fs.existsSync(settingsPath)) {
    raw = fs.readFileSync(settingsPath, 'utf-8');
    if (raw.trim()) {
      try {
        settings = JSON.parse(raw);
      } catch (err) {
        // Nunca sobrescreve um settings.json que não conseguimos ler: o usuário perderia configurações.
        return { status: 'skipped', settingsPath, command, reason: `JSON inválido (${err.message})` };
      }
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) {
      return { status: 'skipped', settingsPath, command, reason: 'conteúdo não é um objeto JSON' };
    }
  }

  if (settings.hooks !== undefined && (typeof settings.hooks !== 'object' || Array.isArray(settings.hooks))) {
    return { status: 'skipped', settingsPath, command, reason: '"hooks" não é um objeto' };
  }

  const hooks = { ...(settings.hooks || {}) };
  const pre = Array.isArray(hooks.PreToolUse) ? hooks.PreToolUse : [];

  // Remove handlers antigos do firewall (idempotente) e grupos que ficaram vazios.
  const cleaned = [];
  for (const group of pre) {
    if (!group || !Array.isArray(group.hooks)) {
      cleaned.push(group);
      continue;
    }
    const kept = group.hooks.filter((h) => !isFirewallHandler(h));
    if (kept.length > 0) cleaned.push({ ...group, hooks: kept });
  }
  cleaned.push({
    matcher: CLAUDE_FIREWALL_MATCHER,
    hooks: [{ type: 'command', command }]
  });

  hooks.PreToolUse = cleaned;
  const next = { ...settings, hooks };
  const output = `${JSON.stringify(next, null, 2)}\n`;

  if (raw !== null && output === raw) {
    return { status: 'unchanged', settingsPath, command };
  }
  if (dryRun) {
    return { status: 'dry-run', settingsPath, command };
  }

  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  if (raw !== null) {
    fs.writeFileSync(`${settingsPath}.bak`, raw, 'utf-8');
  }
  fs.writeFileSync(settingsPath, output, 'utf-8');
  return { status: raw === null ? 'created' : 'updated', settingsPath, command };
}

module.exports = { registerClaudeFirewallHook, buildGuardCommand, CLAUDE_FIREWALL_MATCHER };
