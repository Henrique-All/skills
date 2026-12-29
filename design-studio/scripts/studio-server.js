#!/usr/bin/env node
/**
 * design-studio/scripts/studio-server.js
 * Servidor Local Interativo (Zero Dependências) do Design Studio Co-Pilot.
 * - Vinculado estritamente a 127.0.0.1 (Zero-Trust)
 * - Live Sync via Server-Sent Events (/api/events) assistindo .design/state.json
 * - API REST para Pinos estilo Figma, Chat ao Vivo, Tokens, Mix A/B/C, Versões e Exportação
 *
 * Uso:
 *   node design-studio/scripts/studio-server.js [projectDir] [--port=4173] [--name="Meu Site"] [--no-open]
 */

'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  makeId,
  getDesignDir,
  getDirectionsDir,
  getDirectionFilePath,
  loadState,
  saveState,
  writeRoundTrigger,
  renderCanvasHtml,
  createSnapshot,
  exportApprovedArtifacts
} = require('./lib/studio-core');

const MAX_BODY_BYTES = 512 * 1024;
const ALLOWED_PIN_TYPES = new Set(['dislike', 'idea', 'style', 'approve']);
const ALLOWED_DIRECTIONS = new Set(['A', 'B', 'C', 'MIX', 'CURRENT']);
const ALLOWED_DENSITIES = new Set(['compact', 'balanced', 'editorial']);

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function setSecurityHeaders(res, contentType, isPreview = false) {
  res.setHeader('Content-Type', contentType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Content-Security-Policy',
    isPreview
      ? "default-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com https://unpkg.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: https:; frame-src 'self';"
      : "default-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; frame-src 'self'; img-src 'self' data: https:;"
  );
}

function sendJson(res, status, data) {
  setSecurityHeaders(res, 'application/json; charset=utf-8');
  res.statusCode = status;
  res.end(JSON.stringify(data));
}

function createStudioServer(projectDir, options = {}) {
  const targetDir = path.resolve(projectDir || process.cwd());
  const projectName = options.projectName || path.basename(targetDir) || 'Meu Site';
  const uiHtmlPath = path.join(__dirname, 'studio-ui.html');

  // Inicializa .design/state.json caso ainda não exista
  loadState(targetDir, projectName);

  const sseClients = new Set();
  let lastInternalWriteAt = 0;

  function broadcastUpdate() {
    const payload = `event: state-updated\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try { client.write(payload); } catch { sseClients.delete(client); }
    }
  }

  function persistState(state) {
    lastInternalWriteAt = Date.now();
    saveState(targetDir, state);
  }

  // Observa alterações externas feitas pela IA em .design/state.json E .design/directions/*.html para Live Reload sem F5
  const designDir = getDesignDir(targetDir);
  const directionsDir = getDirectionsDir(targetDir);
  let watcher = null;
  let dirWatcher = null;
  let debounceTimer = null;
  const triggerLiveBroadcast = () => {
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(broadcastUpdate, 120);
  };
  try {
    fs.mkdirSync(directionsDir, { recursive: true });
    watcher = fs.watch(designDir, (_event, filename) => {
      if (filename && filename !== 'state.json') return;
      if (Date.now() - lastInternalWriteAt < 250) return;
      triggerLiveBroadcast();
    });
    dirWatcher = fs.watch(directionsDir, (_event, filename) => {
      if (filename && !filename.endsWith('.html')) return;
      triggerLiveBroadcast();
    });
  } catch {
    // Fallback silencioso se o SO não suportar fs.watch no diretório
  }

  const server = http.createServer(async (req, res) => {
    const parsedUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = parsedUrl.pathname;
    const method = (req.method || 'GET').toUpperCase();

    try {
      // 1. UI Principal do Studio
      if (method === 'GET' && pathname === '/') {
        const html = fs.readFileSync(uiHtmlPath, 'utf-8');
        setSecurityHeaders(res, 'text/html; charset=utf-8');
        res.statusCode = 200;
        res.end(html);
        return;
      }

      // 2. Stream SSE (Live Reload quando a IA altera o design)
      if (method === 'GET' && pathname === '/api/events') {
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache',
          Connection: 'keep-alive',
          'X-Content-Type-Options': 'nosniff'
        });
        res.write(': connected\n\n');
        sseClients.add(res);
        req.on('close', () => sseClients.delete(res));
        return;
      }

      // 3. Estado atual (sinaliza automaticamente se .design/directions/current.html existe)
      if (method === 'GET' && pathname === '/api/state') {
        const currentState = loadState(targetDir, projectName);
        const currentRefFile = getDirectionFilePath(targetDir, 'CURRENT');
        if (currentRefFile && fs.existsSync(currentRefFile) && !currentState.currentReferenceHtml) {
          currentState.currentReferenceHtml = '__FILE__';
        }
        return sendJson(res, 200, currentState);
      }

      if (method === 'PATCH' && pathname === '/api/state') {
        const body = await readJsonBody(req);
        const state = loadState(targetDir, projectName);
        if (body.activeDirection && ALLOWED_DIRECTIONS.has(body.activeDirection)) {
          state.activeDirection = body.activeDirection;
        }
        if (body.activeTheme === 'light' || body.activeTheme === 'dark') {
          state.activeTheme = body.activeTheme;
        }
        if (typeof body.projectName === 'string' && body.projectName.trim()) {
          state.projectName = body.projectName.trim().slice(0, 80);
        }
        persistState(state);
        return sendJson(res, 200, state);
      }

      // 4. Preview HTML da Direção A / B / C / MIX / CURRENT ou Versão Histórica
      if (method === 'GET' && pathname.startsWith('/api/preview/')) {
        const rawDir = decodeURIComponent(pathname.slice('/api/preview/'.length)).toUpperCase();
        const dirId = ALLOWED_DIRECTIONS.has(rawDir) ? rawDir : 'A';
        const theme = parsedUrl.searchParams.get('theme') === 'light' ? 'light' : 'dark';
        const version = parsedUrl.searchParams.get('version') || null;
        const interactive = parsedUrl.searchParams.get('interactive') === '1';
        const state = loadState(targetDir, projectName);
        const html = renderCanvasHtml(state, { projectDir: targetDir, direction: dirId, theme, version, interactive });
        setSecurityHeaders(res, 'text/html; charset=utf-8', true);
        res.statusCode = 200;
        res.end(html);
        return;
      }

      // 5. Pinos estilo Figma
      if (method === 'POST' && pathname === '/api/pins') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) return sendJson(res, 400, { error: 'Comentário do pino é obrigatório.' });
        const state = loadState(targetDir, projectName);
        if (!Array.isArray(state.pins)) state.pins = [];
        const pin = {
          id: makeId('pin'),
          direction: ALLOWED_DIRECTIONS.has(body.direction) ? body.direction : (state.activeDirection || 'A'),
          version: `v${(state.versions || []).length || 1}`,
          type: ALLOWED_PIN_TYPES.has(body.type) ? body.type : 'idea',
          section: String(body.section || 'page').slice(0, 60),
          selector: String(body.selector || 'body').slice(0, 140),
          elementLabel: String(body.elementLabel || 'Elemento').slice(0, 120),
          xPct: Number.isFinite(Number(body.xPct)) ? Number(body.xPct) : 50,
          yPct: Number.isFinite(Number(body.yPct)) ? Number(body.yPct) : 50,
          text: text.slice(0, 1000),
          status: 'open',
          aiReply: '',
          createdAt: new Date().toISOString()
        };
        state.pins.push(pin);
        persistState(state);
        return sendJson(res, 201, state);
      }

      if (pathname.startsWith('/api/pins/') && (method === 'PATCH' || method === 'DELETE')) {
        const pinId = decodeURIComponent(pathname.slice('/api/pins/'.length));
        const state = loadState(targetDir, projectName);
        if (!Array.isArray(state.pins)) state.pins = [];
        if (method === 'DELETE') {
          state.pins = state.pins.filter((p) => p.id !== pinId);
          persistState(state);
          return sendJson(res, 200, state);
        }
        const body = await readJsonBody(req);
        const target = state.pins.find((p) => p.id === pinId);
        if (!target) return sendJson(res, 404, { error: 'Pino não encontrado.' });
        if (body.status === 'open' || body.status === 'resolved') target.status = body.status;
        if (typeof body.aiReply === 'string') target.aiReply = body.aiReply.slice(0, 500);
        persistState(state);
        return sendJson(res, 200, state);
      }

      // 6. Chat de Design integrado (Bridge ao vivo: acorda wait-feedback imediatamente)
      if (method === 'POST' && pathname === '/api/chat') {
        const body = await readJsonBody(req);
        const text = typeof body.text === 'string' ? body.text.trim() : '';
        if (!text) return sendJson(res, 400, { error: 'Mensagem vazia.' });
        const state = loadState(targetDir, projectName);
        if (!Array.isArray(state.messages)) state.messages = [];
        const role = body.role === 'assistant' ? 'assistant' : 'user';
        state.messages.push({
          id: makeId('msg'),
          role,
          text: text.slice(0, 2000),
          createdAt: new Date().toISOString(),
          round: state.round || 1
        });
        if (role === 'user') {
          state.waitingForAi = true;
          state.triggerSeq = (state.triggerSeq || 0) + 1;
          persistState(state);
          writeRoundTrigger(targetDir, state, text);
        } else {
          state.waitingForAi = false;
          persistState(state);
          broadcastUpdate();
        }
        return sendJson(res, 201, state);
      }

      // 7. Empacotar rodada para o Chat da IA (e acordar wait-feedback)
      if (method === 'POST' && pathname === '/api/send-round') {
        const state = loadState(targetDir, projectName);
        const currentRound = state.round || 1;
        state.waitingForAi = true;
        state.triggerSeq = (state.triggerSeq || 0) + 1;
        persistState(state);
        const lastUserMsg = (state.messages || []).filter((m) => m.role === 'user').slice(-1)[0]?.text || '';
        writeRoundTrigger(targetDir, state, lastUserMsg);
        const openCount = (state.pins || []).filter((p) => p.status !== 'resolved').length;
        const promptTrigger = `/design-studio revisar rodada #${currentRound} (.design/feedback.json — ${openCount} pino(s) aberto(s))`;
        return sendJson(res, 200, { ok: true, round: currentRound, openPins: openCount, waitingForAi: true, promptTrigger });
      }

      // 8. Ajustes de Tokens ao Vivo
      if (method === 'POST' && pathname === '/api/tokens') {
        const body = await readJsonBody(req);
        const state = loadState(targetDir, projectName);
        const dirKey = body.direction && state.directions[body.direction] ? body.direction : 'A';
        const patch = body.patch && typeof body.patch === 'object' ? body.patch : {};
        const tokens = state.directions[dirKey].tokens;
        if (typeof patch.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.accent)) {
          tokens.accent = patch.accent;
        }
        if (typeof patch.fontPairing === 'string' && patch.fontPairing.length <= 40) {
          tokens.fontPairing = patch.fontPairing;
        }
        if (Number.isFinite(Number(patch.radius))) {
          tokens.radius = Math.max(0, Math.min(24, Number(patch.radius)));
        }
        if (ALLOWED_DENSITIES.has(patch.density)) {
          tokens.density = patch.density;
        }
        persistState(state);
        return sendJson(res, 200, state);
      }

      // 9. Mixer de Seções A/B/C
      if (method === 'POST' && pathname === '/api/mix') {
        const body = await readJsonBody(req);
        const state = loadState(targetDir, projectName);
        const incoming = body.mixMap && typeof body.mixMap === 'object' ? body.mixMap : {};
        const nextMix = { ...(state.mixMap || {}) };
        for (const sec of ['navbar', 'hero', 'features', 'pricing', 'footer']) {
          if (incoming[sec] && ['A', 'B', 'C'].includes(incoming[sec])) {
            nextMix[sec] = incoming[sec];
          }
        }
        state.mixMap = nextMix;
        if (body.activate) state.activeDirection = 'MIX';
        persistState(state);
        return sendJson(res, 200, state);
      }

      // 10. Snapshot de versão histórica (v1, v2, v3...)
      if (method === 'POST' && pathname === '/api/snapshot') {
        const body = await readJsonBody(req);
        const label = typeof body.label === 'string' ? body.label.trim().slice(0, 80) : undefined;
        const snapshot = createSnapshot(targetDir, label);
        return sendJson(res, 201, { ok: true, snapshot });
      }

      // 11. Exportar contrato visual aprovado (DESIGN_SYSTEM.md + tokens.json + tokens.css + approved-prototype.html)
      if (method === 'POST' && pathname === '/api/export') {
        const files = exportApprovedArtifacts(targetDir);
        return sendJson(res, 200, { ok: true, files });
      }

      sendJson(res, 404, { error: 'Rota não encontrada no Design Studio.' });
    } catch (err) {
      if (err && err.message === 'PAYLOAD_TOO_LARGE') {
        return sendJson(res, 413, { error: 'Payload excede o limite de 256 KB.' });
      }
      if (err && err.message === 'INVALID_JSON') {
        return sendJson(res, 400, { error: 'JSON inválido.' });
      }
      sendJson(res, 500, { error: 'Erro interno no Design Studio.' });
    }
  });

  server.on('close', () => {
    if (watcher) {
      try { watcher.close(); } catch {}
    }
    if (dirWatcher) {
      try { dirWatcher.close(); } catch {}
    }
    for (const client of sseClients) {
      try { client.end(); } catch {}
    }
    sseClients.clear();
  });

  return server;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    }
  } catch {
    // Ignora caso ambiente headless não possua navegador
  }
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const targetArg = args.find((a) => !a.startsWith('--'));
  const portArg = args.find((a) => a.startsWith('--port='));
  const nameArg = args.find((a) => a.startsWith('--name='));
  const noOpen = args.includes('--no-open');

  const port = portArg ? parseInt(portArg.split('=')[1], 10) : 4173;
  const projectDir = targetArg ? path.resolve(targetArg) : process.cwd();
  const projectName = nameArg ? nameArg.split('=').slice(1).join('=') : path.basename(projectDir);

  const server = createStudioServer(projectDir, { projectName });
  server.listen(Number.isFinite(port) ? port : 4173, '127.0.0.1', () => {
    const addr = server.address();
    const url = `http://127.0.0.1:${addr.port}`;
    console.log('===============================================================');
    console.log('🎨 DESIGN STUDIO CO-PILOT — LIVE SERVER ATIVO');
    console.log(`🌐 URL Local: ${url}`);
    console.log(`📁 Projeto:   ${projectDir}`);
    console.log('⚡ Live Sync: Qualquer alteração em .design/state.json atualiza a tela automaticamente.');
    console.log('===============================================================');
    if (!noOpen) openBrowser(url);
  });
}

module.exports = { createStudioServer };
