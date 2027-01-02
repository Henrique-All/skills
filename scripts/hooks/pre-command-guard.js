#!/usr/bin/env node
/**
 * scripts/hooks/pre-command-guard.js
 * Hook PreToolUse (Antigravity, Claude Code, Cursor):
 * Intercepta comandos de terminal antes da execução, desembrulha shells/wrappers
 * recursivamente e bloqueia operações destrutivas (best-effort defense-in-depth).
 */

const fs = require('fs');

const SUPPORTED_TOOLS = new Set([
  'run_command',
  'bash',
  'sh',
  'zsh',
  'powershell',
  'pwsh',
  'cmd',
  'run_terminal_cmd',
  'execute_command',
  'terminal'
]);

function isSupportedTool(toolName) {
  return SUPPORTED_TOOLS.has(safeStr(toolName).trim().toLowerCase());
}

const WRAPPERS = new Set([
  'sudo',
  'doas',
  'env',
  'command',
  'builtin',
  'nohup',
  'time',
  'exec',
  'nice',
  'setsid',
  'stdbuf',
  'timeout',
  'xargs',
  'watch',
  'strace'
]);

// Flags de wrappers que consomem o próximo argumento (ex: sudo -u root, timeout -s 9 10, nice -n 5)
const WRAPPER_FLAGS_WITH_ARG = {
  sudo: new Set(['-u', '-g', '-C', '-D', '-R', '-T', '-h', '-p', '-r', '-t']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '-C']),
  nice: new Set(['-n']),
  timeout: new Set(['-k', '-s']),
  stdbuf: new Set(['-i', '-o', '-e']),
  xargs: new Set(['-I', '-L', '-n', '-P', '-d', '-a', '-E'])
};

const SHELLS = new Set(['bash', 'sh', 'zsh', 'dash', 'ksh', 'ash', 'csh', 'tcsh']);
const PWSH = new Set(['powershell', 'pwsh', 'powershell.exe', 'pwsh.exe']);
const CMD_EXE = new Set(['cmd', 'cmd.exe']);
const LEADERS = new Set(['(', '{', '!', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', 'case', 'time']);
const SQL_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd', 'mongosh', 'mongo', 'cockroach']);
// Comandos que só exibem, buscam ou versionam texto: SQL nos argumentos deles não é executado
const TEXT_ONLY_COMMANDS = new Set(['echo', 'printf', 'git', 'gh', 'grep', 'egrep', 'fgrep', 'rg', 'ag', 'findstr', 'select-string']);
const SQL_DESTRUCTIVE_RX = /\b(?:drop\s+(?:database|table|schema)|truncate\s+table)\b/i;
const PROTECTED_BRANCH_RX = /^(?:refs\/heads\/)?(?:main|master|develop|production|release)$/i;

function safeStr(val) {
  if (typeof val === 'string') return val;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  return '';
}

/**
 * A barra invertida escapa o próximo caractere? Em `C:\\ -Recurse` ela é a raiz da unidade, não um escape.
 */
function isEscape(src, i, quote) {
  const next = src[i + 1];
  if (src[i] !== '\\' || quote === "'") return false;
  if (next !== '"' && next !== "'" && next !== '\\' && next !== ' ') return false;
  return !/(?:^|[\s"'])[a-z]:$/i.test(src.slice(Math.max(0, i - 3), i));
}

/**
 * Extrai o conteúdo de $(...) e `...`, que o shell executa mesmo dentro de aspas duplas (mas não de aspas simples).
 */
function extractSubstitutions(commandLine) {
  const src = safeStr(commandLine);
  const found = [];
  let quote = null;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '\\' && quote !== "'") {
      i++;
      continue;
    }
    if (ch === "'" && quote !== '"') {
      quote = quote === "'" ? null : "'";
      continue;
    }
    if (ch === '"' && quote !== "'") {
      quote = quote === '"' ? null : '"';
      continue;
    }
    if (quote === "'") continue;
    if (ch === '`') {
      const end = src.indexOf('`', i + 1);
      if (end < 0) break;
      found.push(src.slice(i + 1, end));
      i = end;
    } else if (ch === '$' && src[i + 1] === '(') {
      let level = 1;
      let j = i + 2;
      while (j < src.length && level > 0) {
        if (src[j] === '(') level++;
        else if (src[j] === ')') level--;
        j++;
      }
      found.push(src.slice(i + 2, level === 0 ? j - 1 : j));
      i = j - 1;
    }
  }
  return found;
}

/**
 * Divide uma linha de comando em subcomandos respeitando aspas simples, duplas e escapes.
 * Separadores reconhecidos fora de aspas: ;, &&, ||, |&, |, &, \r, \n
 */
function splitSubCommands(commandLine) {
  const src = safeStr(commandLine);
  const parts = [];
  let current = '';
  let quote = null;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (isEscape(src, i, quote)) {
      current += ch + next;
      i++;
      continue;
    }

    if (quote) {
      if (ch === quote) quote = null;
      current += ch;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      current += ch;
      continue;
    }

    // Separadores de comando fora de aspas
    if (ch === ';' || ch === '\n' || ch === '\r') {
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }

    if ((ch === '&' && next === '&') || (ch === '|' && next === '|') || (ch === '|' && next === '&')) {
      if (current.trim()) parts.push(current.trim());
      current = '';
      i++;
      continue;
    }

    if (ch === '|' || ch === '&') {
      // Ignora redirecionamentos de descritor como 2>&1 ou >&2
      const prev = i > 0 ? src[i - 1] : '';
      if (ch === '&' && (prev === '>' || prev === '<' || next === '>')) {
        current += ch;
        continue;
      }
      if (current.trim()) parts.push(current.trim());
      current = '';
      continue;
    }

    current += ch;
  }

  if (current.trim()) parts.push(current.trim());
  return parts;
}

/**
 * Tokeniza um subcomando preservando informação sobre aspas.
 */
function tokenize(subCommand) {
  const src = safeStr(subCommand).trim();
  const tokens = [];
  let raw = '';
  let text = '';
  let quote = null;
  let wasQuoted = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    const next = src[i + 1];

    if (isEscape(src, i, quote)) {
      raw += ch + next;
      text += next;
      i++;
      continue;
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        text += ch;
      }
      raw += ch;
      continue;
    }

    if (ch === "'" || ch === '"') {
      quote = ch;
      wasQuoted = true;
      raw += ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (raw.length > 0 || wasQuoted) {
        tokens.push({ raw, text, quoted: wasQuoted });
        raw = '';
        text = '';
        wasQuoted = false;
      }
      continue;
    }

    raw += ch;
    text += ch;
  }

  if (raw.length > 0 || wasQuoted) {
    tokens.push({ raw, text, quoted: wasQuoted });
  }

  return tokens;
}

function cleanToken(tok) {
  if (!tok) return '';
  const val = typeof tok === 'string' ? tok : tok.text;
  return safeStr(val).trim().toLowerCase();
}

function rawText(tok) {
  if (!tok) return '';
  return typeof tok === 'string' ? tok : safeStr(tok.text);
}

/**
 * Desembrulha recursivamente líderes de bloco, variáveis de ambiente inline,
 * wrappers (sudo, env, command, nohup, timeout, xargs...) e subshells (bash -c, powershell -Command, cmd /c, eval).
 */
function unwrap(tokens, depth = 0) {
  if (depth > 6 || !Array.isArray(tokens) || tokens.length === 0) return [tokens || []];

  const t = tokens.map((tok) => (typeof tok === 'string' ? { raw: tok, text: tok, quoted: false } : { ...tok }));

  while (t.length > 0) {
    // Remove parênteses/chaves colados no início ou fim do token: "(rm" -> "rm", "/)" -> "/"
    const strippedStart = t[0].text.replace(/^[({!]+/, '');
    if (strippedStart !== t[0].text) {
      t[0].text = strippedStart;
      t[0].raw = strippedStart;
      if (!strippedStart) {
        t.shift();
        continue;
      }
    }

    const lastIdx = t.length - 1;
    const strippedEnd = t[lastIdx].text.replace(/[)};]+$/, '');
    if (strippedEnd !== t[lastIdx].text && !t[lastIdx].quoted) {
      t[lastIdx].text = strippedEnd;
      t[lastIdx].raw = strippedEnd;
      if (!strippedEnd) {
        t.pop();
        continue;
      }
    }

    if (t.length === 0) break;
    const low = cleanToken(t[0]);

    // Líderes de bloco (then, do, if, {, ( ...) ou atribuição de variável (FOO=1)
    if (LEADERS.has(low) || (!t[0].quoted && /^[a-z_][a-z0-9_]*=/i.test(t[0].text))) {
      t.shift();
      continue;
    }

    // Wrappers de comando (sudo, env, command, nohup, timeout, nice, xargs...)
    const baseWrapper = low.replace(/^.*[/\\]/, '');
    if (WRAPPERS.has(baseWrapper)) {
      t.shift();
      const flagsWithArg = WRAPPER_FLAGS_WITH_ARG[baseWrapper] || new Set();
      while (t.length > 0) {
        const cur = t[0].text;
        if (cur === '--') {
          t.shift();
          break;
        }
        if ( baseWrapper === 'env' && /^[a-z_][a-z0-9_]*=/i.test(cur) ) {
          t.shift();
          continue;
        }
        if (baseWrapper === 'env' && /^(?:-S|--split-string)/.test(cur)) {
          const inline = cur.replace(/^(?:-S|--split-string=?)/, '');
          t.shift();
          const words = [inline, ...t.map((x) => x.text)].filter(Boolean).join(' ');
          return splitSubCommands(words).flatMap((sub) => unwrap(tokenize(sub), depth + 1));
        }
        if (cur.startsWith('-')) {
          t.shift();
          if (flagsWithArg.has(cur) && t.length > 0) {
            t.shift();
          }
          continue;
        }
        // timeout recebe a duração como primeiro argumento posicional após flags
        if (baseWrapper === 'timeout' && /^\d+(?:\.\d+)?[smhd]?$/i.test(cur)) {
          t.shift();
          break;
        }
        break;
      }
      continue;
    }

    break;
  }

  if (t.length === 0) return [];

  const cmd = cleanToken(t[0]).replace(/^.*[/\\]/, '');
  const rest = t.slice(1);
  const expandInner = (str) =>
    [String(str || ''), ...extractSubstitutions(str)]
      .flatMap(splitSubCommands)
      .flatMap((sub) => unwrap(tokenize(sub), depth + 1));

  // bash -c "..." / sh -lc "..." / zsh -c "..."
  if (SHELLS.has(cmd)) {
    const idx = rest.findIndex((a) => /^-[a-z]*c$/i.test(a.text));
    if (idx >= 0 && rest[idx + 1]) {
      return expandInner(rest[idx + 1].text);
    }
  }

  // powershell -Command "..." / pwsh -c "..."
  if (PWSH.has(cmd)) {
    const idx = rest.findIndex((a) => /^-(?:c|co|com|comm|comma|comman|command)$/i.test(a.text));
    if (idx >= 0 && rest.length > idx + 1) {
      const innerStr = rest.slice(idx + 1).map((x) => x.text).join(' ');
      return expandInner(innerStr);
    }
    // powershell "Remove-Item ..." sem flag explícita -Command
    const firstPositionalIdx = rest.findIndex((a) => !a.text.startsWith('-'));
    if (firstPositionalIdx >= 0) {
      const innerStr = rest.slice(firstPositionalIdx).map((x) => x.text).join(' ');
      return expandInner(innerStr);
    }
  }

  // cmd /c "..." / cmd.exe /k "..."
  if (CMD_EXE.has(cmd)) {
    const idx = rest.findIndex((a) => /^\/[ck]$/i.test(a.text));
    if (idx >= 0 && rest.length > idx + 1) {
      const innerStr = rest.slice(idx + 1).map((x) => x.text).join(' ');
      return expandInner(innerStr);
    }
  }

  // eval "..."
  if (cmd === 'eval') {
    const innerStr = rest.map((x) => x.text).join(' ');
    return expandInner(innerStr);
  }

  return [t];
}

/**
 * Verifica se um caminho-alvo de deleção é crítico: raiz, workspace atual, home, unidades e diretórios do sistema.
 * Pastas de projeto dentro da home ou de /var, /opt e /srv (ex.: ~/app/node_modules) continuam liberadas.
 */
function isCriticalTarget(rawTarget) {
  if (typeof rawTarget !== 'string') return false;
  let p = rawTarget.trim().replace(/^["']+|["']+$/g, '');
  if (!p) return false;

  p = p.replace(/\\/g, '/').replace(/\/+/g, '/');
  p = p.replace(/(?:\/\.)+(?=\/|$)/g, '') || '/';
  // `alvo/*` e `alvo/` equivalem a apagar o próprio alvo
  p = p.replace(/\/\*+$/, '/').replace(/(.)\/+$/, '$1');
  const low = p.toLowerCase();

  if (/^(?:\/|\.|\.\/\*|\*|\.\.(?:\/\.\.)*|[a-z]:)$/.test(low)) return true;
  if (/^(?:\$pwd|\$\{pwd\}|%cd%)$/.test(low)) return true;

  // Home do usuário: a raiz dela e as pastas de credenciais e documentos
  const home = low.match(/^(?:~|\$home|\$\{home\}|%userprofile%|\$env:userprofile|\/root|\/(?:home|users)\/[^/]+|[a-z]:\/users\/[^/]+)(\/.*)?$/);
  if (home) {
    return !home[1] || /^\/(?:\.ssh|\.gnupg|\.aws|\.kube|\.config|documents|desktop)$/.test(home[1]);
  }
  if (/^(?:%systemroot%|%windir%|%appdata%|%localappdata%|%systemdrive%|\$env:(?:systemroot|windir|appdata|localappdata|homedrive|systemdrive))$/.test(low)) return true;

  // Diretórios do sistema: em qualquer profundidade, ou só a pasta inteira quando guardam dados de projetos
  if (/^\/(?:etc|bin|sbin|lib|lib64|boot|dev|proc|sys|system|library)(?:\/|$)/.test(low)) return true;
  if (/^\/usr(?:\/(?:bin|sbin|lib|lib64|share|local|include))?$/.test(low)) return true;
  if (/^\/(?:var(?:\/(?:lib|log|www))?|home|users|opt|srv|applications|mnt|media)$/.test(low)) return true;
  if (/^[a-z]:\/(?:windows|program files|program files \(x86\)|programdata|system32)(?:\/|$)/.test(low)) return true;
  return /^[a-z]:\/users$/.test(low);
}

/**
 * Verifica abreviações de parâmetros do PowerShell (ex: -r, -rec, -recurse / -f, -fo, -force).
 */
function isPwshParamPrefix(tokenText, fullParamName, minChars = 1) {
  if (typeof tokenText !== 'string' || typeof fullParamName !== 'string') return false;
  const m = tokenText.match(/^-([a-z]+)$/i);
  if (!m) return false;
  const sub = m[1].toLowerCase();
  return sub.length >= minChars && fullParamName.toLowerCase().startsWith(sub);
}

/**
 * Inspeciona uma lista de tokens já desembrulhados.
 * Retorna { decision: 'deny' | 'force_ask' | 'allow', reason?: string }
 */
function inspectTokens(tokens, originalCmd, hasSqlClient = false) {
  if (!tokens || tokens.length === 0) return { decision: 'allow' };

  const cmd = cleanToken(tokens[0]).replace(/^.*[/\\]/, '');
  const args = tokens.slice(1);
  const argTexts = args.map((a) => rawText(a));
  const lowerArgs = argTexts.map((a) => a.toLowerCase());

  // 1. SQL destrutivo em qualquer comando, exceto os que só tratam texto (ex.: mensagem de commit, grep)
  const allJoined = tokens.map((t) => t.text).join(' ');
  if (SQL_DESTRUCTIVE_RX.test(allJoined) && (hasSqlClient || !TEXT_ONLY_COMMANDS.has(cmd))) {
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Operação SQL destrutiva bloqueada (DROP/TRUNCATE): "${originalCmd}".`
    };
  }

  // 2. Unix rm
  if (cmd === 'rm') {
    let hasRecursive = false;
    let hasForce = false;
    let hasNoPreserveRoot = false;
    const targets = [];

    for (const a of argTexts) {
      if (a === '--recursive') hasRecursive = true;
      else if (a === '--force') hasForce = true;
      else if (a === '--no-preserve-root') hasNoPreserveRoot = true;
      else if (/^-[a-zA-Z]+$/.test(a)) {
        if (/r/i.test(a)) hasRecursive = true;
        if (/f/i.test(a)) hasForce = true;
      } else if (!a.startsWith('-')) {
        targets.push(a);
      }
    }

    if (hasNoPreserveRoot || ((hasRecursive || hasForce) && targets.some(isCriticalTarget))) {
      return {
        decision: 'deny',
        reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Deleção recursiva/forçada em caminho crítico bloqueada: "${originalCmd}".`
      };
    }
  }

  // 3. PowerShell Remove-Item (e aliases ri, rm, rmdir, del, erase, rd)
  const isPwshRemove =
    cmd === 'remove-item' ||
    cmd === 'ri' ||
    (cmd === 'del' || cmd === 'erase' || cmd === 'rd' || cmd === 'rmdir' || cmd === 'rm');

  if (isPwshRemove) {
    let hasRecurse = false;
    let hasForce = false;
    let cmdSlashS = false;
    let cmdSlashQOrF = false;
    const targets = [];

    for (let i = 0; i < argTexts.length; i++) {
      const a = argTexts[i];
      if (isPwshParamPrefix(a, 'recurse', 1)) {
        hasRecurse = true;
      } else if (isPwshParamPrefix(a, 'force', 1)) {
        hasForce = true;
      } else if (isPwshParamPrefix(a, 'path', 1) || isPwshParamPrefix(a, 'literalpath', 1)) {
        if (argTexts[i + 1]) {
          targets.push(argTexts[i + 1]);
          i++;
        }
      } else if (/^\/s$/i.test(a)) {
        cmdSlashS = true;
      } else if (/^\/[qf]$/i.test(a)) {
        cmdSlashQOrF = true;
      } else if (!a.startsWith('-') && !a.startsWith('/')) {
        targets.push(a);
      } else if (a.startsWith('/') && a.length > 2) {
        // Caminho Unix começando com / (ex: /etc, /home)
        targets.push(a);
      } else if (a === '/' || a === '//') {
        targets.push(a);
      }
    }

    if ((hasRecurse && hasForce && targets.some(isCriticalTarget)) || ((cmdSlashS || cmdSlashQOrF) && targets.some(isCriticalTarget))) {
      return {
        decision: 'deny',
        reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Deleção de caminho crítico do sistema bloqueada: "${originalCmd}".`
      };
    }
  }

  // 4. Git (ignorando flags globais como -C <dir>, -c <k=v>, --git-dir <dir>)
  if (cmd === 'git') {
    const gitGlobalWithArg = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--config-env']);
    let subIdx = -1;
    for (let i = 0; i < argTexts.length; i++) {
      const a = argTexts[i];
      if (gitGlobalWithArg.has(a)) {
        i++; // pula o valor da flag global
        continue;
      }
      if (a.startsWith('-')) continue;
      subIdx = i;
      break;
    }

    if (subIdx >= 0) {
      const gitSub = argTexts[subIdx].toLowerCase();
      const subArgs = argTexts.slice(subIdx + 1);

      if (gitSub === 'push') {
        const hasForceFlag = subArgs.some((a) => a === '--force' || a === '-f' || /^-[a-zA-Z]*f[a-zA-Z]*$/.test(a));
        const hasPlusRefspec = subArgs.some((a) => !a.startsWith('-') && /^\+[a-zA-Z0-9_./-]+/.test(a));
        const deletedRefs = subArgs.some((a) => a === '--delete' || a === '-d')
          ? subArgs.filter((a) => !a.startsWith('-')).slice(1)
          : subArgs.filter((a) => /^:[a-zA-Z0-9_./-]+$/.test(a)).map((a) => a.slice(1));

        if (hasForceFlag || hasPlusRefspec) {
          return {
            decision: 'deny',
            reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Git push forçado bloqueado: "${originalCmd}". Utilize --force-with-lease.`
          };
        }
        if (deletedRefs.length > 0) {
          const isProtected = deletedRefs.some((r) => PROTECTED_BRANCH_RX.test(r));
          return {
            decision: isProtected ? 'deny' : 'force_ask',
            reason: isProtected
              ? `⛔ [ENTERPRISE AI SUITE FIREWALL] Exclusão de branch principal no remoto bloqueada: "${originalCmd}".`
              : `⚠️ [ENTERPRISE AI SUITE FIREWALL] Exclusão de branch no remoto: "${originalCmd}". Requer confirmação explícita.`
          };
        }
      }

      if (gitSub === 'reset' && subArgs.includes('--hard')) {
        return {
          decision: 'force_ask',
          reason: `⚠️ [ENTERPRISE AI SUITE FIREWALL] "git reset --hard" detectado: "${originalCmd}". Requer confirmação explícita.`
        };
      }

      if (gitSub === 'clean' && subArgs.some((a) => /^-[a-zA-Z]*f/.test(a) || a === '--force')) {
        return {
          decision: 'force_ask',
          reason: `⚠️ [ENTERPRISE AI SUITE FIREWALL] "git clean -f" detectado: "${originalCmd}". Requer confirmação explícita.`
        };
      }
    }
  }

  // 5. Prisma (direto ou via npx/pnpm/yarn/bunx)
  const isPrismaDirect = cmd === 'prisma';
  const isPkgRunnerPrisma =
    (cmd === 'npx' || cmd === 'pnpm' || cmd === 'yarn' || cmd === 'bunx') &&
    lowerArgs.some((a) => /^prisma(?:@.+)?$/.test(a));

  if (isPrismaDirect || isPkgRunnerPrisma) {
    const joined = lowerArgs.join(' ');
    if (/\bmigrate\s+reset\b/.test(joined) && !lowerArgs.includes('--force') && !lowerArgs.includes('-f')) {
      return {
        decision: 'force_ask',
        reason: `⚠️ [ENTERPRISE AI SUITE FIREWALL] "prisma migrate reset" apaga o banco: "${originalCmd}". Requer confirmação explícita.`
      };
    }
    if (
      /\bmigrate\s+reset\b/.test(joined) ||
      (/\bdb\s+push\b/.test(joined) && (lowerArgs.includes('--force-reset') || lowerArgs.includes('--accept-data-loss')))
    ) {
      return {
        decision: 'deny',
        reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Reset ou perda de dados Prisma bloqueada: "${originalCmd}".`
      };
    }
    if (/\bdb\s+execute\b/.test(joined) && SQL_DESTRUCTIVE_RX.test(allJoined)) {
      return {
        decision: 'deny',
        reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Execução SQL destrutiva via Prisma bloqueada: "${originalCmd}".`
      };
    }
  }

  if (/\bdrizzle-kit(?:@\S+)?\s+drop\b/i.test(allJoined) && !TEXT_ONLY_COMMANDS.has(cmd)) {
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Drop de tabelas via Drizzle Kit bloqueado: "${originalCmd}".`
    };
  }

  // 6. Formatação de disco e escrita direta em bloco (format, mkfs, dd)
  if (cmd === 'format' && argTexts.some((a) => /^[a-zA-Z]:$/.test(a))) {
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Formatação de unidade bloqueada: "${originalCmd}".`
    };
  }
  if (/^mkfs(?:\.[a-z0-9]+)?$/i.test(cmd)) {
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Formatação de sistema de arquivos (${cmd}) bloqueada: "${originalCmd}".`
    };
  }
  if (cmd === 'dd' && argTexts.some((a) => /^of=\/dev\/(?:sd|nvme|vd|hd|disk|loop|mapper)/i.test(a))) {
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Escrita direta em dispositivo de bloco via dd bloqueada: "${originalCmd}".`
    };
  }

  // 7. docker system prune pede confirmação; rimraf segue a mesma política de `rm -rf`
  if (cmd === 'docker' && lowerArgs[0] === 'system' && lowerArgs[1] === 'prune') {
    return {
      decision: 'force_ask',
      reason: `⚠️ [ENTERPRISE AI SUITE FIREWALL] "docker system prune" detectado: "${originalCmd}". Requer aprovação explícita.`
    };
  }
  if (cmd === 'rimraf' || ((cmd === 'npx' || cmd === 'pnpm' || cmd === 'yarn') && lowerArgs.includes('rimraf'))) {
    if (argTexts.some(isCriticalTarget)) {
      return {
        decision: 'deny',
        reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Deleção de caminho crítico via rimraf bloqueada: "${originalCmd}".`
      };
    }
  }

  return { decision: 'allow' };
}

/**
 * Avalia uma linha de comando completa dividindo e desembrulhando todos os subcomandos.
 */
function evaluateCommand(commandLine) {
  const cmdStr = safeStr(commandLine).trim();
  if (!cmdStr) return { decision: 'allow' };

  // Fila com a linha original e todo $(...) ou `...` encontrado (shells aninhados são tratados em unwrap)
  const queue = [cmdStr];
  const groups = [];
  const seen = new Set();
  while (queue.length > 0 && seen.size < 200) {
    const chunk = queue.shift();
    if (seen.has(chunk)) continue;
    seen.add(chunk);
    queue.push(...extractSubstitutions(chunk));
    for (const sub of splitSubCommands(chunk)) {
      for (const group of unwrap(tokenize(sub), 0)) {
        if (group && group.length > 0) groups.push(group);
      }
    }
  }

  const hasSqlClient = groups.some((g) => g.some((t) => !t.quoted && SQL_CLIENTS.has(cleanToken(t).replace(/^.*[/\\]/, ''))));
  let askResult = null;
  for (const group of groups) {
    const res = inspectTokens(group, cmdStr, hasSqlClient);
    if (res.decision === 'deny') return res;
    if (res.decision === 'force_ask' && !askResult) askResult = res;
  }

  return askResult || { decision: 'allow' };
}

/**
 * Extrai nome da ferramenta e linha de comando de payloads do Antigravity, Claude Code e Cursor.
 */
function extractToolAndCommand(payload) {
  if (!payload || typeof payload !== 'object') return { toolName: '', command: '' };

  const toolCall = payload.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
  const toolName = safeStr(
    toolCall.name || payload.tool_name || payload.toolName || ''
  ).trim().toLowerCase();

  const rawArgs = toolCall.args || payload.tool_input || payload.toolInput || payload.input;
  const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
  const command = safeStr(
    args.CommandLine || args.command || args.cmd || args.script || ''
  );

  return { toolName, command };
}

/**
 * Claude Code envia `hook_event_name` + `tool_name` + `tool_input` no stdin.
 * Antigravity envia `toolCall: { name, args }`.
 */
function isClaudeCodePayload(payload) {
  return !!payload && !payload.toolCall && (typeof payload.hook_event_name === 'string' || typeof payload.tool_name === 'string');
}

function evaluatePayload(payload) {
  const { toolName, command } = extractToolAndCommand(payload);
  if (!isSupportedTool(toolName) || !command.trim()) return { decision: 'allow' };
  try {
    return evaluateCommand(command);
  } catch (err) {
    // Fail-closed: havia um comando de terminal e o parser falhou, então nega por segurança
    return {
      decision: 'deny',
      reason: `⛔ [ENTERPRISE AI SUITE FIREWALL] Falha interna ao inspecionar o comando (bloqueado por segurança): ${err.message}`
    };
  }
}

/**
 * Converte a decisão interna para o protocolo de saída de cada ferramenta.
 * - Claude Code: `permissionDecision: "deny"` + exit 2 (motivo no stderr), ou `"ask"` + exit 0 para pedir confirmação.
 *   Liberação: nenhuma saída e exit 0 (o fluxo normal de permissões do Claude Code continua valendo).
 * - Antigravity / formato legado: `{ decision, reason }` no stdout e exit 0.
 */
function formatResponse(payload, result) {
  if (!isClaudeCodePayload(payload)) return { stdout: JSON.stringify(result), stderr: '', exitCode: 0 };
  if (result.decision === 'allow') return { stdout: '', stderr: '', exitCode: 0 };
  const denied = result.decision === 'deny';
  return {
    stdout: JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: denied ? 'deny' : 'ask',
        permissionDecisionReason: result.reason
      }
    }),
    stderr: denied ? result.reason : '',
    exitCode: denied ? 2 : 0
  };
}

if (require.main === module) {
  let response = { stdout: JSON.stringify({ decision: 'allow' }), stderr: '', exitCode: 0 };
  try {
    const rawInput = fs.readFileSync(0, 'utf-8');
    if (rawInput && rawInput.trim()) {
      const payload = JSON.parse(rawInput);
      response = formatResponse(payload, evaluatePayload(payload));
    }
  } catch (err) {
    // Fallback gracioso em caso de payload inesperado (não trava o agente por JSON malformado)
  }
  if (response.stdout) process.stdout.write(response.stdout);
  if (response.stderr) process.stderr.write(response.stderr);
  process.exitCode = response.exitCode;
}

module.exports = {
  evaluatePayload,
  evaluateCommand,
  formatResponse,
  splitSubCommands,
  isCriticalTarget,
  isClaudeCodePayload,
  isSupportedTool
};
