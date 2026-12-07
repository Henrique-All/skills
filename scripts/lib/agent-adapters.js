#!/usr/bin/env node
/**
 * scripts/lib/agent-adapters.js
 * Adaptadores nativos de frontmatter dos 11 subagentes para:
 *  - Google Antigravity (*.agent.md)
 *  - OpenCode (<name>.md com mode: subagent e tools booleano)
 *  - Claude Code (<name>.md com tools nativos Read/Grep/Glob/Bash/Write/Edit)
 */

'use strict';

const fs = require('fs');
const path = require('path');

const LEGACY_AGENT_FILES = ['maestro.agent.md', 'mobile-converter.agent.md'];

function escapeYamlString(value) {
  const normalized = String(value == null ? '' : value).replace(/\r?\n/g, ' ').trim();
  return JSON.stringify(normalized);
}

function parseAgentMarkdown(rawContent, fallbackName = 'agent') {
  const safeRaw = typeof rawContent === 'string' ? rawContent : '';
  const safeFallback = typeof fallbackName === 'string' && fallbackName.trim()
    ? fallbackName.trim().replace(/\.agent\.md$|\.md$/i, '')
    : 'agent';

  const match = safeRaw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      name: safeFallback,
      displayName: safeFallback,
      description: `Subagente especialista ${safeFallback}`,
      mode: 'subagent',
      tools: ['read_file'],
      body: safeRaw.trim()
    };
  }

  const frontmatter = match[1];
  const body = match[2].trim();
  const lines = frontmatter.split(/\r?\n/);

  let name = safeFallback;
  let displayName = safeFallback;
  let description = `Subagente especialista ${safeFallback}`;
  let mode = 'subagent';
  const tools = [];
  let inTools = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (inTools) {
      if (line.startsWith('- ')) {
        const toolName = line.slice(2).trim().replace(/^['"]|['"]$/g, '');
        if (toolName) tools.push(toolName);
        continue;
      }
      inTools = false;
    }

    const kv = line.match(/^([A-Za-z0-9_-]+)\s*:\s*(.*)$/);
    if (!kv) continue;
    const key = kv[1];
    const val = kv[2].trim().replace(/^['"]|['"]$/g, '');

    if (key === 'name' && val) name = val;
    else if (key === 'displayName' && val) displayName = val;
    else if (key === 'description' && val) description = val;
    else if (key === 'mode' && val) mode = val;
    else if (key === 'tools') {
      if (val.startsWith('[') && val.endsWith(']')) {
        const inline = val.slice(1, -1).split(',').map((t) => t.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
        tools.push(...inline);
      } else {
        inTools = true;
      }
    }
  }

  return {
    name,
    displayName,
    description,
    mode,
    tools: tools.length > 0 ? tools : ['read_file'],
    body
  };
}

function getToolFlags(tools) {
  const list = Array.isArray(tools) ? tools.map((t) => String(t || '').toLowerCase()) : [];
  const has = (...names) => names.some((n) => list.includes(n));
  return {
    canBash: has('run_command', 'bash', 'execute_command'),
    canWrite: has('write_file', 'write_to_file', 'write'),
    canEdit: has('edit_file', 'replace_file_content', 'multi_replace_file_content', 'edit')
  };
}

function renderOpenCodeAgent(parsed) {
  const safe = parsed && typeof parsed === 'object' ? parsed : parseAgentMarkdown('');
  const flags = getToolFlags(safe.tools);
  return [
    '---',
    `description: ${escapeYamlString(safe.description)}`,
    'mode: subagent',
    'tools:',
    '  read: true',
    `  bash: ${flags.canBash ? 'true' : 'false'}`,
    `  write: ${flags.canWrite ? 'true' : 'false'}`,
    `  edit: ${flags.canEdit ? 'true' : 'false'}`,
    '---',
    '',
    String(safe.body || '').trim(),
    ''
  ].join('\n');
}

function renderClaudeAgent(parsed) {
  const safe = parsed && typeof parsed === 'object' ? parsed : parseAgentMarkdown('');
  const flags = getToolFlags(safe.tools);
  const claudeTools = ['Read', 'Grep', 'Glob'];
  if (flags.canBash) claudeTools.push('Bash');
  if (flags.canWrite) claudeTools.push('Write');
  if (flags.canEdit) claudeTools.push('Edit');

  return [
    '---',
    `name: ${safe.name || 'agent'}`,
    `description: ${escapeYamlString(safe.description)}`,
    `tools: ${claudeTools.join(', ')}`,
    '---',
    '',
    String(safe.body || '').trim(),
    ''
  ].join('\n');
}

function syncAgentsToTarget(srcAgentsDir, destDir, format = 'antigravity') {
  if (typeof srcAgentsDir !== 'string' || typeof destDir !== 'string') return 0;
  if (!fs.existsSync(srcAgentsDir)) return 0;

  fs.mkdirSync(destDir, { recursive: true });
  const agentFiles = fs.readdirSync(srcAgentsDir).filter((f) => f.endsWith('.agent.md'));
  let count = 0;

  // Limpa sobras legadas
  for (const legacy of LEGACY_AGENT_FILES) {
    const legacyPath = path.join(destDir, legacy);
    if (fs.existsSync(legacyPath)) {
      try { fs.rmSync(legacyPath, { force: true }); } catch {}
    }
  }

  for (const file of agentFiles) {
    const srcPath = path.join(srcAgentsDir, file);
    const raw = fs.readFileSync(srcPath, 'utf-8');
    const parsed = parseAgentMarkdown(raw, file);

    if (format === 'opencode' || format === 'claude') {
      // Remove eventual copia antiga .agent.md para evitar duplicacao no autocomplete (@agente.agent)
      const staleAgentPath = path.join(destDir, file);
      if (fs.existsSync(staleAgentPath)) {
        try { fs.rmSync(staleAgentPath, { force: true }); } catch {}
      }
      const rendered = format === 'opencode'
        ? renderOpenCodeAgent(parsed)
        : renderClaudeAgent(parsed);
      fs.writeFileSync(path.join(destDir, `${parsed.name}.md`), rendered, 'utf-8');
      count++;
    } else {
      fs.copyFileSync(srcPath, path.join(destDir, file));
      count++;
    }
  }

  return count;
}

module.exports = {
  escapeYamlString,
  parseAgentMarkdown,
  renderOpenCodeAgent,
  renderClaudeAgent,
  syncAgentsToTarget
};
