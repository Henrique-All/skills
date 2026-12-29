#!/usr/bin/env node
/**
 * studio-server.js — servidor local do Design Studio (0 dependências).
 *
 * Segurança: escuta só em 127.0.0.1, confere Host (DNS rebinding) e só aceita alterações
 * vindas da própria página do Studio. Os protótipos rodam isolados (CSP sandbox), sem acesso
 * à API: o que chega ali vira instrução para a IA.
 *
 * Uso: node studio-server.js [projectDir] [--port=4173] [--name="Meu projeto"] [--no-open]
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const core = require('./lib/studio-core');
const { FONT_CATALOG } = require('./lib/html-doc');

const MAX_BODY_BYTES = 256 * 1024;
const PIN_TYPES = new Set(['dislike', 'idea', 'style', 'approve']);

const PREVIEW_CDN = 'https://cdn.tailwindcss.com https://cdn.jsdelivr.net https://unpkg.com';
const PREVIEW_CSP = [
  'sandbox allow-scripts allow-forms allow-modals',
  "default-src 'none'",
  `script-src 'unsafe-inline' 'unsafe-eval' ${PREVIEW_CDN}`,
  "style-src 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net https://unpkg.com",
  'font-src https://fonts.gstatic.com https://cdn.jsdelivr.net data:',
  'img-src data: blob: https:',
  'media-src data: blob: https:',
  "frame-src 'self'",
  "form-action 'none'",
  "frame-ancestors 'self'"
].join('; ');
const STUDIO_CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) throw new HttpError(413, 'Conteúdo grande demais (limite de 256 KB).');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf-8').trim();
  let body;
  try { body = raw ? JSON.parse(raw) : {}; } catch { throw new HttpError(400, 'JSON inválido.'); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'JSON inválido.');
  return body;
}

function assertLocalRequest(req) {
  const { host = '', origin } = req.headers;
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(host)) throw new HttpError(403, 'Host não permitido.');
  if (req.method === 'GET') return;
  if (origin !== undefined && origin !== `http://${host}`) throw new HttpError(403, 'Origem não permitida.');
  if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new HttpError(415, 'Envie application/json.');
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const pct = (v) => (Number.isFinite(Number(v)) ? Math.min(Math.max(Number(v), 0), 100) : 50);

function send(res, status, type, body, extra = {}) {
  res.writeHead(status, {
    'Content-Type': `${type}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...extra
  });
  res.end(body);
}

function createStudioServer(projectDir, options = {}) {
  const target = path.resolve(projectDir || process.cwd());
  core.loadState(target, options.projectName);
  fs.mkdirSync(core.getDirectionsDir(target), { recursive: true });

  const clients = new Set();
  const broadcast = (event, data = {}) => {
    for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const view = () => {
    const state = core.loadState(target);
    const directions = core.describeDirections(target);
    return {
      ...state,
      directions,
      mix: core.resolveMix(state, directions),
      delivered: !core.hasUndelivered(state),
      listening: core.isListening(target),
      fontCatalog: Object.keys(FONT_CATALOG)
    };
  };

  // "state" atualiza a lateral; "design" recarrega o preview.
  const timers = {};
  const notify = (event, collect) => {
    clearTimeout(timers[event]);
    timers[event] = setTimeout(() => broadcast(event, collect ? collect() : {}), 100);
  };
  const changed = new Set();
  const watchers = [
    fs.watch(core.getDesignDir(target), (_e, file) => { if (!file || file === 'state.json') notify('state'); }),
    fs.watch(core.getDirectionsDir(target), (_e, file) => {
      if (file && !file.endsWith('.html')) return;
      changed.add(file ? file.replace(/\.html$/, '').toUpperCase() : 'ALL');
      notify('design', () => { const files = [...changed]; changed.clear(); return { files }; });
    })
  ];
  for (const w of watchers) w.on('error', () => {});

  const routes = {
    'PATCH /api/state': (body) => core.updateState(target, (s) => {
      if (core.VIEW_IDS.includes(body.activeDirection)) s.activeDirection = body.activeDirection;
      if (['light', 'dark'].includes(body.activeTheme)) s.activeTheme = body.activeTheme;
    }),
    'POST /api/pins': (body) => {
      const text = str(body.text, 2000);
      if (!text && body.type !== 'approve') throw new HttpError(400, 'Escreva o comentário.');
      core.updateState(target, (s) => {
        s.pins.push({
          id: core.makeId('pin'),
          direction: core.VIEW_IDS.includes(body.direction) ? body.direction : s.activeDirection,
          type: PIN_TYPES.has(body.type) ? body.type : 'idea',
          section: str(body.section, 60) || 'página',
          selector: str(body.selector, 400),
          elementLabel: str(body.elementLabel, 120) || 'elemento',
          xPct: pct(body.xPct),
          yPct: pct(body.yPct),
          text: text || 'Gostei, manter assim.',
          status: 'open',
          aiReply: '',
          createdAt: new Date().toISOString()
        });
      });
      return 201;
    },
    'POST /api/round': (body) => {
      const text = str(body.text, 4000);
      const state = core.loadState(target);
      if (!text && !state.pins.some((p) => p.status !== 'resolved')) throw new HttpError(400, 'Escreva uma mensagem ou deixe um comentário no design.');
      core.sendRound(target, text);
      return 201;
    },
    'POST /api/tokens': (body) => core.setToken(target, {
      direction: body.direction, theme: body.theme, name: str(body.name, 80), value: str(body.value, 201)
    }),
    'POST /api/mix': (body) => {
      const directions = core.describeDirections(target);
      core.updateState(target, (s) => {
        if (core.DIRECTION_IDS.includes(body.base)) s.mixBase = body.base;
        const incoming = body.sections && typeof body.sections === 'object' ? body.sections : {};
        for (const sec of core.resolveMix(s, directions).sections) {
          const from = Object.hasOwn(incoming, sec.id) ? incoming[sec.id] : undefined;
          if (from === 'NONE' || sec.options.includes(from)) s.mixMap[sec.id] = from;
        }
        s.activeDirection = 'MIX';
      });
    }
  };

  async function handle(req, res) {
    assertLocalRequest(req);
    const url = new URL(req.url, 'http://127.0.0.1');
    const key = `${req.method} ${url.pathname}`;
    const json = (status, data) => send(res, status, 'application/json', JSON.stringify(data));

    if (key === 'GET /') {
      return send(res, 200, 'text/html', fs.readFileSync(path.join(__dirname, 'studio-ui.html')), { 'Content-Security-Policy': STUDIO_CSP });
    }
    if (key === 'GET /api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
      res.write(': ok\n\n');
      clients.add(res);
      req.on('close', () => clients.delete(res));
      return undefined;
    }
    if (key === 'GET /api/state') return json(200, view());
    if (key === 'GET /api/listening') return json(200, { listening: core.isListening(target) });

    if (req.method === 'GET' && url.pathname.startsWith('/api/preview/')) {
      const id = url.pathname.slice('/api/preview/'.length).toUpperCase();
      if (!core.VIEW_IDS.includes(id)) throw new HttpError(404, 'Direção não encontrada.');
      const html = core.renderPreview(target, {
        id,
        theme: url.searchParams.get('theme') === 'dark' ? 'dark' : 'light',
        version: url.searchParams.get('version'),
        interactive: url.searchParams.get('interactive') === '1'
      });
      return send(res, 200, 'text/html', html, { 'Content-Security-Policy': PREVIEW_CSP });
    }

    const pinId = req.method !== 'GET' && url.pathname.startsWith('/api/pins/') ? url.pathname.slice('/api/pins/'.length) : null;
    if (pinId && ['PATCH', 'DELETE'].includes(req.method)) {
      const body = await readJsonBody(req);
      core.updateState(target, (s) => {
        const pin = s.pins.find((p) => p.id === pinId);
        if (!pin) throw new HttpError(404, 'Comentário não encontrado.');
        if (req.method === 'DELETE') s.pins = s.pins.filter((p) => p !== pin);
        else if (['open', 'resolved'].includes(body.status)) pin.status = body.status;
      });
      return json(200, view());
    }
    if (key === 'POST /api/snapshot') {
      const body = await readJsonBody(req);
      const snapshot = core.createSnapshot(target, str(body.label, 80));
      return json(201, { ...view(), snapshot });
    }
    if (key === 'POST /api/export') {
      await readJsonBody(req);
      return json(200, core.exportApprovedArtifacts(target));
    }
    if (Object.hasOwn(routes, key)) {
      const body = await readJsonBody(req);
      const status = routes[key](body);
      return json(status === 201 ? 201 : 200, view());
    }
    throw new HttpError(404, 'Rota não encontrada.');
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      const status = err instanceof HttpError ? err.status : err instanceof core.StudioError ? 409 : 500;
      if (status === 500) console.error(err);
      if (res.headersSent) { res.destroy(); return; }
      send(res, status, 'application/json', JSON.stringify({
        error: status === 500 ? 'Erro interno no Design Studio.' : err.message,
        ...(err instanceof core.StudioError ? err.details : {})
      }), status === 413 ? { Connection: 'close' } : {});
    });
  });

  const closeServer = server.close.bind(server);
  server.close = (cb) => {
    for (const w of watchers) w.close();
    for (const t of Object.values(timers)) clearTimeout(t);
    for (const c of clients) c.end();
    return closeServer(cb);
  };
  return server;
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {}); // sem navegador (ambiente remoto): a URL já foi impressa
  child.unref();
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const value = (name) => { const a = args.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : null; };
  const projectDir = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
  const port = Number(value('port') ?? 4173);
  const server = createStudioServer(projectDir, { projectName: value('name') || path.basename(projectDir) });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE' ? `A porta ${port} já está em uso. Use --port=${port + 1}.` : err.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const url = `http://127.0.0.1:${server.address().port}`;
    console.log(`Design Studio: ${url}\nProjeto: ${projectDir}\nDireções: ${core.getDirectionsDir(projectDir)}`);
    if (!args.includes('--no-open')) openBrowser(url);
  });
}

module.exports = { createStudioServer };
