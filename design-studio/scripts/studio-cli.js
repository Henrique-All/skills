#!/usr/bin/env node
/**
 * design-studio/scripts/studio-cli.js
 * CLI Determinística do Design Studio Co-Pilot (Enterprise AI Suite)
 *
 * Comandos:
 *   init [dir] [--name="Meu Site"]           -> Inicializa .design/state.json com Direções A/B/C
 *   serve [dir] [--port=4173] [--no-open]    -> Sobe o servidor interativo ao vivo (127.0.0.1)
 *   read-feedback [dir]                      -> Imprime JSON enxuto dos pinos abertos, chat e mix A/B/C
 *   wait-feedback [dir] [--timeout=300]      -> Aguarda ao vivo a próxima mensagem/rodada do usuário no Studio e imprime feedback.json
 *   snapshot [dir] [--label="v2 ..."]        -> Salva versão no histórico (v1, v2, v3...)
 *   resolve-pins [dir] [--reply="..."]       -> Marca pinos abertos como resolvidos e posta resposta no chat ao vivo
 *   export [dir]                             -> Gera DESIGN_SYSTEM.md, tokens.json, tokens.css e approved-prototype.html
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const {
  makeId,
  getDesignDir,
  getDirectionsDir,
  loadState,
  saveState,
  createSnapshot,
  exportApprovedArtifacts
} = require('./lib/studio-core');

function getFlagValue(args, prefix) {
  const hit = args.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length) : null;
}

function main() {
  const args = process.argv.slice(2);
  const cmd = args[0] || 'help';
  const rest = args.slice(1);
  const dirArg = rest.find((a) => !a.startsWith('--'));
  const projectDir = dirArg ? path.resolve(dirArg) : process.cwd();

  if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
    console.log(`
🎨 DESIGN STUDIO CO-PILOT — CLI

Comandos:
  init [dir] [--name="Meu Site"]         Inicializa .design/ com 3 direções (A/B/C)
  serve [dir] [--port=4173] [--no-open]  Abre o Studio visual ao vivo no navegador
  read-feedback [dir]                    Lê pinos abertos, chat, tokens e Mix A/B/C (.design/feedback.json)
  wait-feedback [dir] [--timeout=300]    Escuta ao vivo a próxima rodada/mensagem do usuário no Studio
  snapshot [dir] [--label="..."]         Cria snapshot de versão (v2, v3...) para comparar antes/depois
  resolve-pins [dir] [--reply="..."]     Resolve pinos abertos e responde no chat ao vivo do Studio
  export [dir]                           Exporta DESIGN_SYSTEM.md, tokens.json, tokens.css (@theme) e HTML aprovado
`);
    return;
  }

  if (cmd === 'init') {
    const name = getFlagValue(rest, '--name=') || path.basename(projectDir);
    const state = loadState(projectDir, name);
    saveState(projectDir, state);
    fs.mkdirSync(getDirectionsDir(projectDir), { recursive: true });
    console.log(`✅ Design Studio inicializado em: ${getDesignDir(projectDir)}`);
    console.log(`   • Direções HTML livres: ${getDirectionsDir(projectDir)}/{A,B,C,current}.html`);
    console.log(`   • Direções prontas: A (${state.directions.A.label}), B (${state.directions.B.label}), C (${state.directions.C.label})`);
    return;
  }

  if (cmd === 'serve') {
    const serverScript = path.join(__dirname, 'studio-server.js');
    const child = spawn(process.execPath, [serverScript, ...rest], { stdio: 'inherit', cwd: process.cwd() });
    child.on('exit', (code) => process.exit(code === null ? 1 : code));
    return;
  }

  if (cmd === 'read-feedback') {
    const state = loadState(projectDir);
    saveState(projectDir, state);
    const feedbackPath = path.join(getDesignDir(projectDir), 'feedback.json');
    console.log(fs.readFileSync(feedbackPath, 'utf-8'));
    return;
  }

  if (cmd === 'wait-feedback') {
    const timeoutSec = Math.max(5, parseInt(getFlagValue(rest, '--timeout=') || '300', 10) || 300);
    const designDir = getDesignDir(projectDir);
    const feedbackPath = path.join(designDir, 'feedback.json');
    const initialState = loadState(projectDir);
    const baselineSeq = initialState.triggerSeq || 0;

    if (initialState.waitingForAi) {
      saveState(projectDir, initialState);
      console.log(fs.readFileSync(feedbackPath, 'utf-8'));
      return;
    }

    const startedAt = Date.now();
    const timer = setInterval(() => {
      const current = loadState(projectDir);
      if (current.waitingForAi || (current.triggerSeq || 0) > baselineSeq) {
        clearInterval(timer);
        if (fs.existsSync(feedbackPath)) {
          console.log(fs.readFileSync(feedbackPath, 'utf-8'));
        } else {
          saveState(projectDir, current);
          console.log(fs.readFileSync(feedbackPath, 'utf-8'));
        }
        process.exit(0);
      }
      if (Date.now() - startedAt >= timeoutSec * 1000) {
        clearInterval(timer);
        console.log(JSON.stringify({ timeout: true, waitingForAi: false, round: current.round || 1 }));
        process.exit(0);
      }
    }, 400);
    return;
  }

  if (cmd === 'snapshot') {
    const label = getFlagValue(rest, '--label=') || undefined;
    const snap = createSnapshot(projectDir, label);
    console.log(`📸 Versão salva: ${snap.id} (${snap.label})`);
    return;
  }

  if (cmd === 'resolve-pins') {
    const reply = getFlagValue(rest, '--reply=') || 'Ajustes aplicados ao vivo no canvas. Confira o resultado!';
    const state = loadState(projectDir);
    let resolvedCount = 0;
    for (const pin of state.pins || []) {
      if (pin.status !== 'resolved') {
        pin.status = 'resolved';
        pin.aiReply = reply;
        resolvedCount++;
      }
    }
    state.round = (state.round || 1) + 1;
    state.waitingForAi = false;
    if (!Array.isArray(state.messages)) state.messages = [];
    state.messages.push({
      id: makeId('msg'),
      role: 'assistant',
      text: reply,
      createdAt: new Date().toISOString(),
      round: state.round
    });
    saveState(projectDir, state);
    console.log(`✅ ${resolvedCount} pino(s) resolvido(s) e resposta enviada ao Studio (Rodada #${state.round}).`);
    return;
  }

  if (cmd === 'export') {
    const files = exportApprovedArtifacts(projectDir);
    console.log('🚀 Contrato Visual Aprovado exportado com sucesso:');
    Object.entries(files).forEach(([k, v]) => console.log(`   • ${k}: ${v}`));
    return;
  }

  console.error(`❌ Comando desconhecido: "${cmd}". Use --help para ver as opções.`);
  process.exit(1);
}

if (require.main === module) {
  main();
}
