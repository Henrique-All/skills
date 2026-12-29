#!/usr/bin/env node
/**
 * studio-cli.js — comandos do Design Studio usados pela IA.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const core = require('./lib/studio-core');
const { createStudioServer } = require('./studio-server');

const HELP = `Design Studio — comandos

  init [dir] [--name="Meu projeto"]        Cria .design/
  serve [dir] [--port=4173] [--no-open]    Abre o Studio
  review [dir] [--direction=A,B,C]         Tira prints (claro/escuro, desktop/celular) e mede contraste,
                                           estouro de largura e erros. Rode antes de mostrar ao usuário.
  read-feedback [dir]                      Entrega o feedback atual
  wait-feedback [dir] [--timeout=300]      Espera a próxima rodada do usuário
  resolve-pins [dir] --reply="..." [--ids=pin_1,pin_2]
                                           Responde e resolve os pinos entregues na última rodada
  snapshot [dir] [--label="..."]           Guarda uma versão das direções
  export [dir]                             Exporta a direção aprovada
`;

const args = process.argv.slice(2);
const flag = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
const projectDir = path.resolve(args.slice(1).find((a) => !a.startsWith('--')) || '.');
const print = (data) => console.log(JSON.stringify(data, null, 2));

function waitFeedback() {
  const timeoutMs = Math.max(5, Number(flag('timeout')) || 300) * 1000;
  const startedAt = Date.now();
  const stop = (code) => { core.setListening(projectDir, false); process.exit(code); };
  process.on('SIGINT', () => stop(130));
  process.on('SIGTERM', () => stop(143));
  const tick = () => {
    if (core.hasUndelivered(core.loadState(projectDir))) {
      print(core.deliverFeedback(projectDir));
      return stop(0);
    }
    if (Date.now() - startedAt >= timeoutMs) {
      print({ timeout: true });
      return stop(0);
    }
    core.setListening(projectDir, true);
    return setTimeout(tick, 400);
  };
  tick();
}

/** Problemas que o navegador não acusa: estrutura exigida pelo Studio e sinais de descuido. */
function staticFindings(id, info, html) {
  const out = [];
  const add = (severity, message) => out.push({ direction: id, severity, message });
  if (info.tokens.missing.length) add('error', `Tokens ausentes em <style id="ds-tokens">: ${info.tokens.missing.join(', ')}. Sem eles não dá para exportar.`);
  if (!info.tokens.hasDark) add('error', 'Sem tokens do tema escuro (html.dark).');
  if (!info.sections.length) add('error', 'Nenhum data-section: pinos e Mix não funcionam.');
  if (!info.title) add('warn', 'Sem <title>: o Studio mostra esse texto como nome da direção.');
  for (const c of info.contrast) {
    if (c.ok === false) add('error', `Tokens: ${c.fg} sobre ${c.bg} dá ${c.ratio}:1 no tema ${c.theme === 'light' ? 'claro' : 'escuro'} (mínimo 4,5:1).`);
  }
  const markup = html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  const emojis = [...new Set(markup.match(/\p{Emoji_Presentation}/gu) || [])];
  if (emojis.length) add('warn', `Emoji na interface (${emojis.join(' ')}): troque por ícone SVG.`);
  if (/lorem ipsum/i.test(markup)) add('error', 'Texto “lorem ipsum”: use conteúdo do projeto.');
  if (/\bclass="[^"]*\b(flex|grid|px-\d|text-(sm|xs|lg))\b/.test(markup) && !/tailwind/i.test(html)) add('warn', 'Classes do Tailwind sem o script do Tailwind no arquivo: a página pode sair sem estilo.');
  if (/data-lucide=/.test(markup) && !/lucide(@|\.)/i.test(html)) add('warn', 'Ícones data-lucide sem o script do Lucide: eles não vão aparecer.');
  return out;
}

function runVisualCheck(urls, theme, outDir) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [
      path.join(__dirname, 'visual-check.js'), '--json', '--out', outDir, '--theme', theme,
      ...urls.flatMap((u) => ['--url', u])
    ], { cwd: projectDir });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', () => {
      try { resolve(JSON.parse(out)); } catch { resolve({ setupProblems: [err.trim() || 'O verificador visual não respondeu.'], pages: [] }); }
    });
  });
}

async function review() {
  const directions = core.describeDirections(projectDir);
  const wanted = (flag('direction') || core.DIRECTION_IDS.join(',')).toUpperCase().split(',');
  const ids = wanted.filter((id) => directions[id]?.ready);
  if (!ids.length) throw new core.StudioError('Nenhuma direção desenhada em .design/directions/.');

  const findings = ids.flatMap((id) => staticFindings(id, directions[id], core.readDirection(projectDir, id)));
  const screenshots = [];
  const server = createStudioServer(projectDir);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/preview`;
  const reviewDir = path.join(core.getDesignDir(projectDir), 'review');
  const runs = await Promise.all(['light', 'dark'].map(async (theme) => [
    theme, await runVisualCheck(ids.map((id) => `${base}/${id}?theme=${theme}`), theme, path.join(reviewDir, theme))
  ]));
  server.close();

  const problems = new Set();
  for (const [theme, report] of runs) {
    (report.setupProblems || []).forEach((p) => problems.add(p));
    for (const page of report.pages) {
      const direction = new URL(page.url).pathname.split('/').pop();
      if (page.screenshot) screenshots.push(path.relative(projectDir, page.screenshot).split(path.sep).join('/'));
      for (const f of page.findings) {
        const text = {
          CONTRAST: () => f.note || `Contraste ${f.ratio}:1 (mínimo ${f.required}) em “${f.text}”: ${f.fg} sobre ${f.bg}`,
          OVERLAP: () => `${f.fixed} cobre “${f.text}”`,
          H_OVERFLOW: () => `Página com ${f.documentWidth}px numa tela de ${f.viewport}px: ${f.culprits.map((c) => c.selector).join(', ')}`,
          TOUCH_TARGET: () => f.note || `Alvo de toque ${f.w}×${f.h}px em ${f.selector}`,
          CONSOLE_ERROR: () => f.message
        }[f.rule];
        // Texto abaixo do AA reprova a direção, mesmo que o verificador genérico só avise.
        findings.push({ direction, severity: f.rule === 'CONTRAST' ? 'error' : f.severity, where: `${page.viewport} ${theme}`, message: text ? text() : f.rule });
      }
    }
  }
  const errors = findings.filter((f) => f.severity === 'error').length;
  const verified = problems.size === 0;
  const result = { ok: verified && errors === 0, verified, errors, warnings: findings.length - errors, problems: [...problems], screenshots, findings };
  core.writeFileAtomic(path.join(reviewDir, 'review.json'), JSON.stringify(result, null, 2));
  print(result);
  console.error(verified
    ? 'Abra e olhe cada print antes de mostrar ao usuário. As medições não dizem se o design é bom.'
    : 'VERIFICAÇÃO INCOMPLETA: não diga ao usuário que o design foi conferido.');
  process.exitCode = verified ? (errors ? 1 : 0) : 2;
}

async function main() {
  switch (args[0] || 'help') {
    case 'help': case '--help': case '-h':
      return console.log(HELP);
    case 'init': {
      const state = core.loadState(projectDir, flag('name') || undefined);
      fs.mkdirSync(core.getDirectionsDir(projectDir), { recursive: true });
      return console.log(`Design Studio pronto para "${state.projectName}" em ${core.getDesignDir(projectDir)}\nEscreva brief.md e directions/{A,B,C}.html.`);
    }
    case 'serve':
      return spawn(process.execPath, [path.join(__dirname, 'studio-server.js'), ...args.slice(1)], { stdio: 'inherit' })
        .on('exit', (code) => process.exit(code ?? 1));
    case 'review': return review();
    case 'read-feedback': return print(core.deliverFeedback(projectDir));
    case 'wait-feedback': return waitFeedback();
    case 'snapshot': {
      const snap = core.createSnapshot(projectDir, flag('label'));
      return console.log(`Versão ${snap.id} guardada: ${snap.label}`);
    }
    case 'resolve-pins': {
      const reply = flag('reply');
      if (!reply) throw new core.StudioError('Diga o que mudou com --reply="...".');
      const ids = flag('ids');
      const r = core.resolvePins(projectDir, { reply, ids: ids ? ids.split(',') : null });
      return console.log(`${r.resolved} pino(s) resolvido(s), ${r.stillOpen} em aberto. Rodada ${r.round}.${r.pending ? ' Há mensagem nova do usuário: rode wait-feedback.' : ''}`);
    }
    case 'export': {
      const { files, warnings } = core.exportApprovedArtifacts(projectDir);
      Object.values(files).forEach((f) => console.log(f));
      warnings.forEach((w) => console.log(`Aviso: ${w}`));
      return undefined;
    }
    default:
      throw new core.StudioError(`Comando desconhecido: "${args[0]}". Use --help.`);
  }
}

main().catch((err) => {
  const missing = err.details?.missing ? ` Faltam: ${err.details.missing.join(', ')}.` : '';
  console.error(err instanceof core.StudioError ? err.message + missing : err);
  process.exitCode = 1;
});
