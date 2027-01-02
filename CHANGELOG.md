# 📝 Changelog

Todas as alterações notáveis deste projeto serão documentadas neste arquivo.

O formato é baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.0.0/),
e este projeto adere ao [Versionamento Semântico](https://semver.org/lang/pt-BR/).

## [2.9.1] - 2026-12-29 — 🛡️ Firewall, Autofix e Seletor de Versões

A release 2.8.1 foi publicada de uma branch que nunca entrou no `master`, então a 2.8.2 e a 2.9.0 saíram sem parte dela. Esta versão traz o que faltava, revisado.

### 🐛 Corrigido
- **Seletor de versões (`switch-version.js`) falhava no Linux:** baixava `.zip`, que o GNU tar não lê. Agora usa `.tar.gz`, com limite de tamanho, tempo e redirecionamentos, recusa de links simbólicos e `--sha256` validado. O instalador baixado não recebe mais os tokens do ambiente.
- **`install.js --version=<tag>`** saía com sucesso sem fazer nada.
- **Firewall deixava passar** comandos em `bash -c`, `powershell -Command`, `cmd /c`, `eval`, `env`, `nohup`, `timeout`, `xargs`, depois de `&`, com `git -C`, `git push +branch`, e alvos como `/etc` e `/home/<usuário>`.
- **Firewall bloqueava por engano** mensagens de commit, `echo` e buscas que só citavam `DROP TABLE` ou `rm -rf /`.

### ✨ Adicionado
- **Firewall:** pede confirmação em `git reset --hard`, `git clean -f`, `docker system prune`, `prisma migrate reset` e exclusão de branch remota. Limpeza dentro de projetos (`~/app/node_modules`) continua livre.
- **`devsecops-audit --fix`:** corrige JWT sem algoritmo, CORS `*` com credenciais, `JWT_SECRET` com valor padrão, vazamento de erro e dependência `*`. Gera `.code-map/security-remediation-report.md`, sem trechos que possam conter segredos. Não mexe em JWT com chave pública.
- **Cartografia com linhas:** `INDEX.md`, `graph.json` e `query` mostram as linhas de funções e rotas; `query` também busca pelo nome da função.

### 🔧 Alterado
- **`git push --force`** é bloqueado mesmo junto com `--force-with-lease`, porque o `--force` anula a proteção.
- **`audit-code-full`:** funções `validate*`, `assert*` e `ensure*` que lançam `Error` não contam mais como falha.
- Removidos os scripts avulsos `publish-*.js` e `create-github-releases.js`.

## [2.9.0] - 2026-12-29 — 🎨 Design Studio

### Nova skill `design-studio` (`orch studio`) e 12º subagente `design-director`
- **Direções em HTML real:** a IA estuda o projeto e desenha `.design/directions/{A,B,C}.html` (e `current.html`, a tela atual). O servidor local (`127.0.0.1:4173`, zero dependências) recarrega o preview ao vivo e mantém a rolagem.
- **Comentários sobre o design (tecla `C`):** o pino fica preso ao elemento clicado. `wait-feedback` entrega a rodada à IA, e `resolve-pins` só resolve o que foi entregue.
- **Comparação, versões e Mix:** direções, tela atual e versões lado a lado; no Mix, cada seção roda isolada, sem conflito de CSS.

### Revisão da skill antes do lançamento
- **Visual genérico:** removidos os três modelos prontos que apareciam antes de a IA desenhar. O playbook agora parte do assunto, da marca e dos dados do projeto, e lista os sinais de design automático a evitar.
- **Novo `studio-cli.js review`:** prints em claro/escuro e desktop/celular, contraste, estouro de largura, sobreposição, erros de console e checagem dos tokens. É obrigatório antes de mostrar ao usuário.
- **Exportação:** `tokens.css`, `tokens.json` e `DESIGN_SYSTEM.md` saíam com valores padrão, não com os do design aprovado. Agora são lidos do HTML, e a exportação falha se faltarem tokens.
- **Mix e aba Tokens** ignoravam os arquivos HTML. Agora o Mix usa as seções reais, e a edição de um token é gravada no arquivo.
- **Perda de dados:** um `state.json` lido pela metade apagava conversa e pinos. A gravação agora é atômica, com trava e cópia de segurança.
- **Segurança:** o servidor aceitava alterações de qualquer site aberto no navegador, e elas chegavam à IA. Agora confere Host, origem e tipo de conteúdo, e os protótipos rodam em sandbox.
- **Interface do Studio** refeita: sem botões cortados, com ícones SVG, contraste AA, prévia com largura real de tela e aviso de quando a IA está ouvindo.
- `design-studio.mdc` e `AGENTS.md` não mandam mais editar `state.json`.
- **`visual-check.js` (compartilhado):** o tema da página é decidido pela mediana de vários pontos; um botão escuro no centro da tela não gera mais falso "tema não aplicado".

## [2.8.2] - 2026-12-22 — 🛑 Firewall de Comandos Ativo no Claude Code

### 🐛 Corrigido
- **Firewall não bloqueava nada no Claude Code (`scripts/hooks/pre-command-guard.js`):** o Claude Code chama a ferramenta de terminal de `Bash`, mas `SUPPORTED_TOOLS` só tinha `bash` minúsculo, então `rm -rf ~` passava. Os nomes agora são comparados sem diferenciar maiúsculas, e `PowerShell` também é coberto.
- **Resposta de bloqueio no formato do Claude Code:** com payload do Claude Code (`hook_event_name`, `tool_name`, `tool_input`), o bloqueio sai como `hookSpecificOutput.permissionDecision: "deny"` com motivo, código de saída 2 e motivo no stderr. A liberação não imprime nada (o fluxo normal de permissões continua valendo). O formato do Antigravity (`{ decision, reason }`) continua igual.
- **Hook nunca era registrado no Claude Code (`install.js` + `scripts/lib/claude-hooks.js`):** o `hooks.json` da raiz é do Antigravity e o Claude Code não o lê. O instalador agora registra o `PreToolUse` em `~/.claude/settings.json` (`--global`) ou `.claude/settings.local.json` (local), com caminho absoluto para a cópia instalada do guard. Assim, um projeto aberto com um `scripts/hooks/pre-command-guard.js` próprio não roda no lugar do firewall. O registro é idempotente, remove o registro antigo com caminho relativo, preserva outros hooks e configurações, guarda `settings.json.bak` e não toca em arquivo com JSON inválido. Nova flag `--no-claude-hooks`.
- **`hooks.json`:** matcher do `PreToolUse` inclui `Bash` e `PowerShell`.

### 🧪 Testes
- `scripts/test-firewall.js`: todos os casos de bloqueio e liberação repetidos com payload do Claude Code (`Bash` e `PowerShell`), protocolo de saída (exit 2 + `deny`, liberação silenciosa), formato do Antigravity preservado e matcher do `hooks.json`.
- Novo `scripts/test-claude-hooks.js` (rodado pelo `npm test`): registro do hook, idempotência, preservação do `settings.json`, JSON inválido, `--dry-run`, instalação global real em HOME temporário e bloqueio de `rm -rf ~` a partir de outro projeto.

## [2.8.1] - 2026-11-09 — 🛡️ Auditoria Geral de Engenharia, Hardening de Segurança, Isolamento VM, Unificação de Versões & Higiene do Monorepo

### 🐛 Fix Crítico no `/orch` (Plano de Ação Técnico Real no Turno 1) & Suporte OpenCode / ChatGPT Codex
- **Correção da regressão do `orch/SKILL.md` (fim do `.plan/PLAN.md` genérico):** Removida a trava `"ZERO TOKENS DE LEITURA NA LLM"` da v2.8.0 que proibia o agente de ler os arquivos da demanda no Turno 1 e o obrigava a parar apenas com o Scorecard estático. O protocolo híbrido agora exige:
  1. **Passo 1:** Executar o pipeline local determinístico (`bin/orch.js run`) em 0 tokens para gerar `.code-map/INDEX.md`, o Scorecard e a base do `.plan/PLAN.md`.
  2. **Passo 2 (Obrigatório):** Ler cirurgicamente os arquivos-alvo da demanda (guiado por `.code-map/INDEX.md` e pelos arquivos citados pelo usuário, em qualquer stack/linguagem) e preencher a Seção **`3. Plano de Ação Técnico da Demanda`** no `.plan/PLAN.md` (único arquivo editável no Turno 1) com diagnóstico real, arquivos afetados, passos técnicos e estratégia de testes.
  3. **Passo 3:** Apresentar resumo executivo conciso (6–10 linhas) no chat com link para `.plan/PLAN.md` e aguardar `"OK"` antes de editar qualquer código-fonte no Turno 2.
- **Versão Dinâmica no CLI & Pipeline (`bin/orch.js` & `scripts/orch-pipeline.js`):** Versão lida automaticamente de `package.json`/`plugin.json` e nova seção explícita **`3. Plano de Ação Técnico da Demanda`** no template do `.plan/PLAN.md`, coberta por testes de regressão em `orch/test/validate.js` e `orch/test/installed-layout.check.js`.
- **Suporte Nativo a OpenCode & ChatGPT Codex (`install.js`, `*/install.js`, `scripts/doctor.js`):** Sincronização local e global de skills completas, slash commands, prompts, subagentes e `AGENTS.md`, preservando `.agents/skills/`.
- **Adaptador Nativo dos 11 Subagentes Multi-Plataforma (`scripts/lib/agent-adapters.js` + `agents/*.agent.md`):**
  - Atualizados os 11 subagentes em `agents/*.agent.md` para as tools modernas do Antigravity 2.0 (`read_file`, `write_file`, `edit_file`, `run_command`, `invoke_subagent`) + `subagent: true`.
  - Conversão automática no `install.js` para o formato nativo de cada ferramenta: **OpenCode** (`<nome>.md` com `mode: subagent` e mapa booleano `tools: { read, bash, write, edit }`), **Claude Code** (`<nome>.md` com `tools: Read, Grep, Glob, Bash[, Write][, Edit]`) e limpeza de sobras legadas (`*.agent.md` duplicados e `maestro.agent.md` / `mobile-converter.agent.md`).

### 📋 Parte 1: Correções Estruturais, Documentação e Governança
1. **Contagens Unificadas (11 Subagentes & 10 Skills):** Alinhados os números reais de arquivos em `agents/*.agent.md` (**11 subagentes**) e diretórios com `SKILL.md` (**10 skills** = 9 skills de domínio + comando mestre `orch`) em todo o `README.md`, `plugin.json`, `package.json`, `scripts/doctor.js` e `scripts/test-all.js`.
2. **Versão Única Canônica (`package.json` -> Monorepo + `README.md`):** `scripts/sync-versions.js` agora propaga e valida (`--check`) a versão a partir de `package.json` para `plugin.json`, todas as 10 `<skill>/package.json` e o `README.md` (que continha referências residuais a `v2.5.1` e `v2.7.0`). `npm test` falha se qualquer arquivo divergir.
3. **Documentação Completa da `audit-code-full` (`orch qa`) e 4 Subagentes `qa-*`:** Incluída na Matriz de Capacidades, tabela de Slash Commands, seção de detalhamento das 10 skills, seção de 11 subagentes (`qa-crawler`, `qa-bruteforce`, `qa-ui-palette`, `qa-button-action`) e árvore estrutural do `README.md`.
4. **Remoção de Alegações Sem Prova & Benchmark Reproduzível de Tokens:** Removidas notas auto-atribuídas (`"Nota 10.0/10"`, `"Ecosistema 10.0"`) e reformulado `"elimina alucinações"`. A tabela de 9 turnos foi explicitamente identificada como estimativa teórica de cenário hipotético e acompanhada do novo benchmark reproduzível `scripts/benchmark-tokens.js` (`npm run benchmark:tokens`).
5. **Arquivo `LICENSE` (MIT):** Adicionado na raiz do repositório com copyright de Henrique Alves.
6. **Transparência sobre Branch Protection:** Ajustados `README.md` e `CONTRIBUTING.md` para refletir a configuração real da branch `master` no GitHub (`enforce_admins: false`, `require_code_owner_reviews: false`, 1 aprovação exigida para não-administradores, bloqueio de force push/deleção e status checks do CI).
7. **Node.js `>=20.0.0` (Fim de Suporte do Node 18):** Adicionado `"engines": { "node": ">=20.0.0" }` ao `package.json` raiz e às 10 skills; matriz do GitHub Actions (`.github/workflows/ci.yml`) atualizada para `[20.x, 22.x, 24.x]` e validação em `scripts/doctor.js` atualizada para `major >= 20`.
8. **Descrição e Tópicos Sugeridos para o GitHub:**
   - **Descrição sugerida:** `Enterprise AI Suite — Plugin, 11 specialist subagents, OS command firewall, and 10 zero-dependency CLI skills (Cartography, DevSecOps OWASP/SARIF, UI/Mobile, DB Sentinel, Test Forge & 360° QA) for Antigravity, Claude Code & Cursor.`
   - **Tópicos sugeridos (16):** `ai-agents`, `claude-code`, `cursor-rules`, `google-antigravity`, `devsecops`, `sast`, `sarif`, `owasp`, `code-cartography`, `design-engineering`, `mobile-first`, `prisma`, `playwright`, `qa-automation`, `llm-tools`, `nodejs`.

### 🔒 Parte 2: Auditoria de Código e Hardening de Segurança
- **A. Firewall de Comandos no SO (`scripts/hooks/pre-command-guard.js` + `scripts/test-firewall.js`):**
  - Corrigidos 22 bypasses reproduzidos em testes: suporte a separação de subcomandos encadeados (`;`, `&&`, `||`, `|`, `$(...)`, crases), remoção de prefixo `sudo` (incluindo `sudo -u root`), flags longas e separadas (`rm -r -f`, `rm --recursive --force`), caminhos com aspas e variáveis (`"/"`, `'.'`, `"./*"`, `"$HOME"`, `$PWD`, `~/*`), `Remove-Item` com `-Force -Recurse` em qualquer ordem, `rmdir /q /s`, `prisma migrate reset -f`, avaliação isolada de `git push -f` por subcomando (impedindo bypass quando encadeado com `--force-with-lease`) e suporte às ferramentas `bash` e `execute_command`.
  - Mantida aprovação limpa de comandos legítimos (`rm -rf node_modules`, `git push --force-with-lease`, `npm test`).
- **B. Segurança de Instalação e Troca de Versão (`install.js`, `scripts/switch-version.js` + `scripts/test-install-security.js`):**
  - Eliminado uso de `execSync` com interpolação de strings; adotado `execFileSync` com arrays de argumentos validados por allowlist.
  - `switch-version.js`: validação estrita de formato semver da tag (bloqueando path traversal e injeção de argumentos), suporte a tag posicional e `--version=`, allowlist de hosts HTTPS do GitHub (`validateUrl` contra SSRF/redirecionamento), verificação de SHA da tag na API e cálculo/validação de hash SHA-256 (`--sha256=`), modo `--dry-run` e exigência de confirmação explícita (ou `--yes`).
  - `install.js`: adicionado suporte a `--dry-run` e criação automática de backup `.bak` antes de sobrescrever diretório de plugin existente.
- **C. Autofix Seguro (`--fix`) em `devsecops-audit` e `mobile-converter`:**
  - Adicionado suporte a `--dry-run` (lista `plannedFixes` no JSON sem tocar no disco) e criação automática de arquivo de backup `<arquivo>.bak` antes de qualquer modificação por `--fix` (desativável via `--no-backup`).
- **D. Isolamento do Fuzzing `node:vm` em `audit-code-full`:**
  - `audit-full.js` executa `worker-agent.js` em subprocesso com limite de memória (`--max-old-space-size=128`), `timeout: 15000` (`SIGKILL`) e variáveis de ambiente sanitizadas.
  - `worker-agent.js` cria contexto VM sem expor construtores do host (`Object.create(null)` + mocks instanciados dentro do próprio contexto VM), com `codeGeneration: { strings: false, wasm: false }` (bloqueando escape via `Object.constructor('return process')()`), `microtaskMode: 'afterEvaluate'` (impedindo loop infinito de Promises), timeout de `20ms` por chamada, orçamento de `250ms` por arquivo e exclusão de código de terceiros (`vendor/`, `third_party/`, `*.min.js`, `*.bundle.js`).
- **E & F. Cobertura das 13 Regras `RULE_*`, Auto-Auditoria Limpa e Sincronização `shared/`:**
  - Adicionadas fixtures seguras para todas as 13 regras `RULE_*`, fixture de projeto Express + Prisma (0 falsos positivos) e teste automatizado de `--changed` em `devsecops-audit/test/precision.check.js`.
  - Corrigidos achados do próprio monorepo (`rel="noopener noreferrer"` em `preview-plan.js`, headers CSP/`X-Content-Type-Options` em `mock-route.js`), atingindo **0 achados (`APROVADO`)** ao rodar `node devsecops-audit/scripts/audit.js .`.
  - Adicionados testes de falha em divergência (`--check`) e idempotência de `scripts/sync-shared.js` em `shared/test/suite-core.check.js`.
- **G. Higiene Geral:**
  - Removidos caminhos absolutos locais (`file:///...`) de `mobile-converter/SKILL.md` e `scripts/publish-release-2.3.0.js`.
  - Atualizados `.gitignore` (`*.sarif`, `reports/`, `.hybrid/`, `snapshots.json`, `*.bak`, `.audit-baseline.json`), `SECURITY.md`, `CONTRIBUTING.md`, `.github/PULL_REQUEST_TEMPLATE.md` e adicionadas validações automáticas de frontmatter, `references/` e âncoras do `README.md` em `scripts/test-all.js`.

---

## [2.8.0] - 2026-11-04 — 🕵️‍♂️ Audit-Code-Full: QA Brute-Force 360° (4 Agentes + Execução Real em VM + IA Paralela + Code-Map Final)

### 🕵️‍♂️ 1. Nova Skill `audit-code-full` & Enxame de 4 Agentes de QA Paralelos
- **Arquitetura Híbrida de Dupla Camada (Workers Node.js + 4 Subagentes de IA em Paralelo):**
  1. 🕷️ **`qa-crawler` (`agents/qa-crawler.agent.md`):** Percorre 100% dos arquivos do projeto classificando-os nas 6 camadas arquiteturais (UI, Estado, API, Backend, Banco, Infra) e extraindo símbolos exportados e rotas.
  2. 💥 **`qa-bruteforce` (`agents/qa-bruteforce.agent.md`):** Executa **Runtime Brute-Force Fuzzing real em sandbox isolada (`node:vm`)**, invocando funções exportadas com 11 payloads extremos (`null`, `undefined`, `NaN`, `""`, `"{bad_json"`, `-1`, `0`, `Number.MAX_SAFE_INTEGER`, `{}`, `[]`, `Object.create(null)`), além de análise estática de resiliência (`JSON.parse` sem `try/catch`, rotas assíncronas sem tratamento, dereference profundo e divisões sem guarda).
  3. 🎨 **`qa-ui-palette` (`agents/qa-ui-palette.agent.md`):** Audita o código de UI contra a paleta de cores oficial do projeto (`UI_OFF_PALETTE_COLOR`) e valida contraste Dual-Theme Light/Dark (`UI_LIGHT_MODE_WHITE_TEXT`, `UI_GENERIC_AI_GRADIENT`).
  4. 🔘 **`qa-button-action` (`agents/qa-button-action.agent.md`):** Inspeciona todos os `<button>`, `<Button>`, `<IconButton>` e links interativos, bloqueando botões sem ação (`DEAD_BUTTON_NO_ACTION`), handlers vazios (`onClick={() => {}}` / `console.log` -> `DEAD_BUTTON_EMPTY_HANDLER`) e âncoras mortas (`href="#"` -> `DEAD_ANCHOR_LINK`).
- **Contexto Estruturado para Agentes de IA (`.code-map/ai-agents-dispatch.json`):** Gera manifesto pronto para despacho simultâneo dos 4 subagentes de IA (`invoke_subagent`) sobre a árvore já estruturada.
- **Sincronização Final Obrigatória do `code-map`:** Ao concluir os 4 agentes, executa e sincroniza `.code-map/INDEX.md`, `.code-map/graph.json` e `.code-map/audit-full-report.json`.

### ⚡ 2. Integração Nativa no `/orch` (`orch qa` & `--qa`) e Blindagem 100/100 do Monorepo
- **Novos atalhos no CLI Mestre (`bin/orch.js` & `scripts/orch-pipeline.js`):**
  - `node bin/orch.js qa [dir]`: Dispara diretamente a suíte `audit-code-full` e sincroniza o `.code-map/`.
  - `node bin/orch.js run [dir] --qa`: Executa S1 (Cartografia) + S8 (`audit-code-full`) dentro do pipeline unificado.
- **Blindagem Defensiva do Núcleo Compartilhado (`shared/suite-core.js` & `shared/style-blocks.js`):** Todas as funções exportadas do ecossistema foram blindadas contra entradas nulas, tipos primitivos inesperados e objetos sem protótipo (`Object.create(null)`), atingindo **Score Global 100/100 (0 alertas)** em 1.310 execuções reais em VM.

---

## [2.7.0] - 2026-10-23 — 🎯 Precisão Antes de Volume: CVE ciente do lockfile, OSV.dev, Baseline, `--changed`, Supressão com Motivo, SARIF Universal & Cartografia Incremental

### 🐛 1. Correções Confirmadas (bugs da v2.6.0)
- **Falso positivo de CVE (`devsecops-audit`):** o radar comparava o range do `package.json` (`^1.5.0`) em vez da versão instalada. Agora lê `package-lock.json` (v1/v2/v3), `pnpm-lock.yaml` (v6/v9) e `yarn.lock` (v1/berry). Sem lockfile, o alerta é rebaixado para `MEDIUM` ("possível") em vez de bloquear o pipeline. O `--fix` também só reescreve o range quando a versão instalada é vulnerável.
- **Evidência ilegível:** `maskSecret()` era aplicado a toda evidência (`"axi****.0"`). Agora só regras que podem conter segredos são mascaradas.
- **CI não rodava nas releases:** `ci.yml` passa a disparar em branches `X.Y*`, tags `v*` e todo pull request, e ganha o job `security-sarif` que publica os achados na aba Security do GitHub.
- **Versões inconsistentes:** 5 skills ainda estavam em `1.0.0`. Novo `scripts/sync-versions.js` alinha tudo à versão raiz e o `npm test` falha se houver divergência.
- **Cartografia enganosa:** `install.js` era classificado como "API" e `scripts/hooks/*.js` como "Estado". Testes, instaladores, scripts e `shared/` agora vão para a Camada 6. O INDEX passa a mostrar o caminho real da CLI (não mais `.agents/plugins/...` fixo).
- **Truncamento silencioso:** quando o limite de varredura é atingido, `graph.json` registra `metadata.truncated` e o INDEX exibe o aviso **Mapa PARCIAL**.
- **Falsifier com escopo de arquivo:** os Vetores 2 (validação de payload) e 4 (atomicidade) avaliam separadamente cada função declarada com `function`, cada arrow atribuída a `const`/`let`/`var` sem tipo de retorno, cada método com a assinatura em uma linha e cada rota `router/app.METHOD(`. Um `if (!` em outra rota não mascara mais a falta de validação, e duas funções com uma escrita cada não contam como "operação múltipla". Arrow com tipo de retorno (`): Promise<void> =>`), variável anotada (`const x: Tipo = ...`) e assinaturas em várias linhas ainda são avaliadas junto com o bloco vizinho ou o arquivo inteiro; validação feita só no middleware da rota pode ser acusada no handler.
- **`--fix` honesto (`devsecops-audit`):** cada correção vale só para a linha (ou o pacote) do próprio achado, e o arquivo só é gravado quando o conteúdo muda. O `--fix` só remove do relatório o que de fato corrigiu; o CVE continua até o lockfile ter uma versão segura (rode o install do seu gerenciador de pacotes). Antes, qualquer achado corrigível do arquivo sumia, mesmo sem correção.
- **`/orch` no plugin instalado:** o pipeline e o `orch audit` funcionam no plugin instalado (procuram as skills em `skills/<nome>/`), marcam etapas sem script como **NÃO EXECUTADO** e saem com `0` (ok), `1` (achados bloqueantes) ou `2` (etapa não executada ou falha). Antes, as etapas eram puladas em silêncio e o pipeline sempre saía com `0`.
- **Line endings:** novo `.gitattributes` (`eol=lf`) elimina os avisos LF/CRLF.

### 🎯 2. Precisão & Adoção em Projetos Reais (todos os auditores)
- **Núcleo comum `shared/suite-core.js`:** varredura com `.gitignore`, `splitHandlers()`, fingerprint, baseline, supressão inline e SARIF em uma única fonte, copiada para cada skill por `scripts/sync-shared.js` (as skills continuam instaláveis de forma avulsa no Claude Code e Cursor). `style-blocks.js` e `visual-check.js` também passaram para `shared/`.
- **`--baseline` / `--update-baseline`:** grava `.audit-baseline.json` e, a partir daí, só achados novos aparecem. Segredos (Pilar 16) nunca entram no baseline e continuam no relatório e no exit code, inclusive durante `--update-baseline`.
- **Fingerprint estável:** achados sem linha própria (npm audit, OSV, tsc) e o radar offline usam `fingerprintKey` (pacote@versão + IDs dos advisories; no tsc, o conjunto de erros). Um CVE novo depois do baseline continua aparecendo, mesmo apontando para a mesma linha do lockfile.
- **`--changed`:** filtra o relatório para arquivos alterados ou não rastreados no git; a varredura continua completa. Limitações conhecidas: arquivos novos quando o alvo é uma subpasta do repositório (monorepo) e arquivos com acento no nome. Não combine com `--update-baseline`, ou o baseline passa a guardar só os achados dos arquivos alterados.
- **Supressão inline com motivo obrigatório:** `// audit-ignore-next-line REGRA: motivo` (ou `// audit-ignore REGRA: motivo` na mesma linha). Sem motivo, a supressão é ignorada; as supressões aplicadas aparecem no relatório.
- **`--sarif` em todos os auditores:** `craft-audit`, `mobile-audit`, `db-audit`, `test-audit` e `falsify` passam a exportar SARIF 2.1.0 com `partialFingerprints`.
- **`--online` (OSV.dev, opt-in):** consulta até 1000 pares nome@versão do lockfile por execução na API pública do OSV.dev (envia apenas nome e versão) e busca a severidade de até 40 vulnerabilidades; as demais aparecem como MEDIUM. Tem timeout e volta automática para o radar offline. Novo achado `SUPPLY_CHAIN_OSV_CVE`, sem repetir pacotes que o radar offline ou o `npm audit` já reportaram.
- **Pipeline `/orch`:** repassa `--changed`, `--baseline`, `--update-baseline` e `--online` para todos os auditores.

### 🧪 3. Fixtures Negativas (testes de "não pode gritar à toa")
- `devsecops-audit/test/precision.check.js`, `db-sentinel/test/precision.check.js`, `test-forge/test/precision.check.js` e novos cenários em `hybrid-orchestrator` e `repo-cartographer` garantem 0 achados em código correto, além de validar supressão, baseline, SARIF, escopo por função, cache incremental e aviso de mapa parcial.
- `devsecops-audit/test/precision.check.js` também cobre segredo durante `--update-baseline`, CVE novo do `npm audit` depois do baseline (com um `npm` falso no PATH, sem rede) e o `--fix` que só remove o que corrigiu.
- `shared/test/suite-core.check.js` testa o núcleo direto (baseline com achados protegidos e `fingerprintKey`), e `orch/test/installed-layout.check.js` instala o plugin numa pasta temporária e roda o `/orch` da cópia instalada (etapas encontradas, `NÃO EXECUTADO` e exit codes 0/1/2).

### ⚡ 4. Desempenho & Contexto
- **Cartografia incremental:** nós com `mtime` inalterado são reaproveitados sem reler o arquivo, o que permitiu subir os limites de 160/250 para 800 sementes / 2.000 nós (ajustável via `CARTOGRAPHER_MAX_FILES`).
- **SKILL.md enxutos:** `hybrid-orchestrator` (28→10 KB) e `frontend-craftsman` (20→7 KB) mantêm só o núcleo, com o conteúdo detalhado movido integralmente para `references/*.md`, carregados sob demanda.

---

## [2.6.0] - 2026-10-22 — 🎨 Design Engineering Multi-Engine (120fps / 0 Re-renders), Psicologia de UX, Mobile 4.0, DB Sentinel 2.0, Route Guard 2.0 & Test Forge 2.0

### 🎨 1. Frontend Craftsman v4.0 — UI, UX & Orquestração Multi-Engine de Animações
- **Matriz Multi-Engine de Animações (120fps / Zero Re-renders):** Suporte documentado e integrado para **Motion (Framer Motion v12)** (`useMotionValue`, `useSpring`, `useMotionTemplate`, `layoutId`, `LayoutGroup`, `AnimatePresence`), **GSAP** (`useGSAP`, `contextSafe`, `Flip`, `ScrollTrigger`), **AutoAnimate** (`useAutoAnimate` de 1 linha para listas CRUD), **Lenis Smooth Scroll** (`data-lenis-prevent`) e **CSS Nativo Moderno** (`document.startViewTransition` com reveal circular e `@starting-style`).
- **Engenharia de UX & Psicologia de Produto:** Arquitetura obrigatória dos **5 Estados de Tela** (Content-Aware Skeleton, Empty State com CTA, Filtered Empty State, Error Retry e Populated State), **Limiar de Doherty (< 400ms Optimistic UI)**, **UX Defensiva** (`HoldToConfirmButton` em vez de `window.confirm`), **Keyboard-First (`⌘K`)** e **Micro-Tipografia Funcional (`tabular-nums`, `text-balance`)**.
- **Catálogo de 10 Templates Dual-Theme & 0 Re-renders (`frontend-craftsman/templates/`):**
  - Refatorados (`SpotlightCard.tsx`, `MagneticButton.tsx`, `AnimatedTabs.tsx`, `SmoothAccordion.tsx`, `ContentSkeleton.tsx` + `EmptyStateCard`) para **Light/Dark Mode coerente** e **0 re-renders no movimento do ponteiro**.
  - 5 Novos Templates Criados: `CommandPalette.tsx` (`⌘K`), `MorphingDialog.tsx` (`layoutId`), `SpringNumberTicker.tsx` (`useSpring` + `tabular-nums`), `StackedToast.tsx` (pilha 3D estilo Sonner) e `HoldToConfirmButton.tsx` (segurar por 1.2s).
- **Auditor Estático `craft-audit.js v4.0.0`:** 4 novas regras determinísticas (`TRANSITION_ALL_SLOP`, `POINTER_STATE_THRASH`, `NATIVE_DIALOG_SLOP` e `MISSING_TABULAR_NUMS`).

### 📱 2. Mobile Converter v4.0 — Master-Detail, Pull-to-Refresh, Snap Points & Teclado Virtual
- **Novos Templates Mobile (`mobile-converter/templates/`):** Adicionados `MasterDetailShell.tsx` (container responsivo que impede empilhamento vertical em telas de Chat/Atendimento/Inbox) e `PullToRefresh.tsx` (gesto elástico na GPU com feedback háptico).
- **Refatoração Dual-Theme & `visualViewport`:** `BottomSheet.tsx` agora suporta múltiplos `snapPoints` e ajuste automático para o teclado virtual do iOS/Android via `window.visualViewport`; todos os 6 templates atingem **Score 100/100** tanto no `mobile-audit.js` quanto no `craft-audit.js`.

### 🗄️ 3. DB Sentinel v2.0 — Detecção de N+1 em Loops, Paginação & Precisão Financeira
- **Novas Regras em `db-audit.js v2.0`:**
  - `N_PLUS_ONE_LOOP_QUERY`: Detecta queries ORM (`await prisma/db/tx`) dentro de loops `for`, `.map(async)` e `.forEach(async)`.
  - `UNBOUNDED_FIND_MANY`: Detecta `.findMany()` sem `take` ou `cursor` (prevenção de OOM).
  - `FLOAT_FOR_MONEY`: Bloqueia `Float` / `real` / `doublePrecision` em colunas financeiras (`price`, `amount`, `total`, `balance`), exigindo `Decimal` ou `Int` em centavos.

### 🛡️ 4. Route Guard v2.0 & 🧪 Test Forge v2.0
- **Route Guard v2.0 (`analyze-route.js`):** Mapeamento estendido para **Next.js Server Actions (`'use server'`)** e **tRPC Procedures (`publicProcedure`/`protectedProcedure`)**, além de alertas automáticos de `MISSING_SCHEMA_VALIDATION`, `MISSING_IDEMPOTENCY_KEY` (em rotas financeiras/pedidos) e `MISSING_RATE_LIMIT` (em rotas de autenticação).
- **Test Forge v2.0 (`forge-api-test.js`, `forge-e2e.js`, `test-audit.js`):** Geração automática de teste de **Rajada de Concorrência (`Promise.all` + `Idempotency-Key`)** em rotas de escrita, E2E Playwright validando **Light Mode + Dark Mode (`emulateMedia`) + navegação por teclado (`Tab`/`Escape`)** e detecção de `.only()` esquecido e `waitForTimeout()` fixo.

### ⚡ 5. Hybrid Orchestrator (8 Vetores), DevSecOps v2.6, Repo Cartographer (`orphans`) & Pipeline `/orch`
- **Hybrid Orchestrator (`falsify.js v2.6.0`):** Falsifier expandido de 5 para **8 Vetores de Estresse** (`LOST_UPDATE_RACE_CONDITION` para Read-Modify-Write em saldos/estoques, `EFFECT_MEMORY_LEAK` para listeners/timers sem cleanup em `useEffect` e `SWALLOWED_EXCEPTION` para `catch` vazio), além de saída estruturada `--json`.
- **DevSecOps Audit (`audit.js v2.6.0`):** Radar Híbrido de CVEs & Supply Chain no Pilar 13 (`SUPPLY_CHAIN_KNOWN_CVE` offline instantâneo para `next` CVE-2025-29927, `axios`, `jsonwebtoken`, `express`, `ws`, `lodash`, `crypto-js`, `multer`, `minimist`, `vm2` + auto-patch no `--fix`, `SUPPLY_CHAIN_NPM_AUDIT_CVE` integrando `npm audit --json`, e `SUPPLY_CHAIN_MISSING_LOCKFILE`), detecção de **Vazamento de Segredo em Variável Pública de Frontend** (`FRONTEND_PUBLIC_ENV_SECRET_LEAK` em `NEXT_PUBLIC_*`/`VITE_*`/`REACT_APP_*`), **Prompt LLM sem Limite de Tamanho** (`AI_UNBOUNDED_PROMPT_INPUT`) e novos padrões de segredos (`sk-ant-api03-`, `whsec_`, `xoxb-`).
- **Repo Cartographer (`cartographer.js orphans`):** Novo subcomando `orphans [--json]` que detecta módulos órfãos (Dead Code com `inDegree === 0`) excluindo entrypoints naturais, rotas Next.js, CLIs e testes.
- **Pipeline Unificado `/orch` (`scripts/orch-pipeline.js`):** Consolida a tabela **`1.1 Top Apontamentos Detectados (Arquivo:Linha)`** diretamente no `.plan/PLAN.md` cruzando os achados dos 6 motores locais.

---

## [2.5.1] - 2026-10-21 — 🗺️ Cartografia-First (Passo Zero Anti-Voltas), Índice Instantâneo `INDEX.md` & Auto-Sync Invisível `PostToolUse`

### 🗺️ 1. Índice Arquitetural Instantâneo (`.code-map/INDEX.md`) & Consulta Rápida (`query`)
- **Geração Automática do `.code-map/INDEX.md` (`cartographer.js`):** Toda execução de `init` ou `trace` agora consolida um índice Markdown de leitura de 1 turno (~80 linhas) agrupando **Top Hubs (arquivos mais conectados)**, as **6 Camadas (UI, Estado, API, Backend, Banco, Infra)** e o **Mapa de Fluxo Direto (`Quem Chama Quem`)**, permitindo que a IA vá direto aos arquivos exatos sem ler milhares de linhas de JSON bruto.
- **Novo Subcomando `cartographer.js query <termo>`:** Filtra nós instantaneamente no grafo e exibe quem chama (`⬅️ In`) e quem é chamado (`➡️ Out`), auto-inicializando o mapa caso esteja vazio.
- **Descoberta Fullstack & Monorepo (`discoverProjectSeeds`):** Varredura ampliada para incluir subpastas `frontend/src`, `frontend/app`, `backend/src`, `client/src`, `server/src`, `apps/*` e `packages/*`, além de refinamento em `classifyLayer()` para evitar falsos positivos da Camada 2 (`state`) em arquivos como `userController.ts`.

### 🔄 2. Governança de Ciclo Completo: Olhar Primeiro (Passo Zero) & Atualizar ao Finalizar (Passo Final)
- **Hook Silencioso `PostToolUse` (`scripts/hooks/post-edit-cartography.js`):** Conectado ao `hooks.json` para interceptar `write_to_file`, `replace_file_content` e `multi_replace_file_content`, reindexando `.code-map/INDEX.md` e `.code-map/graph.json` automaticamente em background (0 tokens, 0 mensagens no chat) sempre que arquivos são criados ou editados.
- **Auto-Indexação Real e Injeção de `AGENTS.md` (`scripts/init.js`):** O comando `orch init` agora executa o `cartographer.js init` de imediato (eliminando pastas `.code-map/` vazias) e injeta o `AGENTS.md` na raiz do projeto para que Antigravity, Claude Code e Cursor carreguem nativamente a regra de Cartografia-First.
- **Regras Globais e Skills Sincronizadas:** Atualizados `GEMINI.md`, `rules/01-zero-trust.md`, `hybrid-orchestrator` e `repo-cartographer` com a obrigação estrita de ler `.code-map/INDEX.md` no Passo Zero e manter o mapa sincronizado ao concluir alterações.

---

## [2.5.0] - 2026-10-13 — 🚀 Blindagem Estrutural 360°, Cobertura Real dos 18 Pilares OWASP, Drizzle ORM & Zero Duplicidade de Skills

### 🛡️ 1. Infraestrutura, Firewall & Desduplicação do Plugin
- **Firewall Inteligente (`pre-command-guard.js`):** Liberação explícita de `git push --force-with-lease` e `--force-if-includes`, mantendo bloqueio estrito para `--force` / `-f` e ampliando proteção contra `rm -rf .`, `rm -rf *` e `rm -fr /`.
- **Desduplicação Automática & Empacotamento (`install.js`):** Inclusão de `bin/orch.js` e `scripts/hooks/pre-command-guard.js` no pacote do plugin oficial e remoção automática de cópias avulsas redundantes em `.agents/skills/` e `~/.gemini/config/skills/`, eliminando registros duplicados no Antigravity.

### 🗺️ 2. Cartógrafo Arquitetural (`repo-cartographer`) & Pipeline `/orch`
- **Correção de Ciclos, IDs e Mermaid (`cartographer.js`):** `traceDependencies()` retorna `{ nodes, edges, cycles }` (corrigindo `exportMermaid`), `detectCycles()` preserva arestas para nós já visitados, `getNodeId()` elimina colisões em arquivos `index.ts`/`route.ts`/`page.tsx` e `initCodeMap()` indexa automaticamente os entrypoints do projeto.
- **Orquestrador `/orch` (`orch-pipeline.js`):** Suporte a caminhos com espaços/apóstrofos, tratamento estrito de exit codes no `db-sentinel` e `falsifier` e inclusão do `test-forge` (`test-audit.js`) na etapa 7.

### 🔒 3. DevSecOps 18 Pilares (`devsecops-audit`) & Banco de Dados (`db-sentinel`)
- **Cobertura Completa dos 18 Pilares (`audit.js`):** Adicionadas regras mecânicas para os Pilares 4 (`COOKIE_INSECURE_FLAGS`), 9 (`FRONTEND_TOKEN_IN_LOCALSTORAGE`, `FRONTEND_REVERSE_TABNABBING`), 11 (`COMMAND_INJECTION_RISK`), 13 (`SUPPLY_CHAIN_UNPINNED_DEPENDENCY`, `SUPPLY_CHAIN_SUSPICIOUS_LIFECYCLE`) e 17 (`SENSITIVE_DATA_IN_LOGS`).
- **Janelas de Contexto (`localWindow`) & Pilar 16 Irrevogável:** Checagens de `BOLA/IDOR`, `Mass Assignment`, `Webhook HMAC` e `SSRF` agora avaliam a janela da função/handler atual, e segredos do Pilar 16 não podem mais ser suprimidos via `.audit-exceptions.json`.
- **Suporte Real a Drizzle ORM (`.ts`) & Seeds Consistentes (`db-sentinel`):** `db-audit.js` analisa tabelas `pgTable`/`mysqlTable`/`sqliteTable` e pastas de migrations (`prisma/migrations`, `drizzle`), enquanto `generate-seed.js` filtra relações virtuais `1:N` (`Order[]`) e vincula FKs ao ID real do model pai.

### 🧪 4. Test Forge, Falsifier, Snapshot & Route Guard
- **Test Forge Score 100/100:** `forge-api-test.js` gera asserções Supertest ativas (sem `expect(true).toBe(true)`) e `forge-e2e.js` remove `defaultBrowserType` ao usar `test.use()` dentro de `test.describe()` com validação de touch targets `>= 44px`.
- **Falsifier & Snapshot (`hybrid-orchestrator`):** Fim dos falsos positivos com `Set.delete()`/`Object.create()` no Vetor 4 e proteção completa de arquivos `untracked` (`git stash push -u`) no `--save` e `--rollback`.
- **Route Guard Multi-Framework (`analyze-route.js`):** Suporte nativo a rotas Next.js App Router (`app/.../route.ts`), controllers NestJS (`@Controller`) e interpolação de parâmetros dinâmicos (`:id` / `${id}`) no frontend.

---

## [2.4.0] - 2026-10-06 — 🛡️ DevSecOps & Red Team Engine (13 Regras de Análise Ofensiva) + Renomeação Anti-Colisão Cloudflare

### 🛡️ 1. Motor de Análise Ofensiva & DevSecOps Red Team
- **13 Novas Regras Determinísticas Locais (0 tokens, < 100ms em CPU):**
  - **`RULE_AUTH_HARDCODED_MASTER_PASSWORDS`** (CRITICAL): Detecta credenciais mestres/dev hardcoded (`devMasterPasswords = [...]`), plain-text `===` em senhas e queries com `LIKE '%${email}%'`.
  - **`RULE_AUTH_MFA_UNIVERSAL_BYPASS`** (CRITICAL): Detecta bypass de 2FA/MFA com OTP estático fixo (`code === "999999"` ou `DEV_UNIVERSAL_CODE`).
  - **`RULE_BOLA_IDOR_MISSING_OWNERSHIP_CHECK`** (HIGH): Detecta endpoints REST `:id` com consultas ao DB sem validação de posse do usuário (`req.user.id`).
  - **`RULE_MASS_ASSIGNMENT_UNSANITIZED_BODY`** (HIGH): Detecta mutações ORM/SQL consumindo `req.body` diretamente sem schemas Zod de whitelist (`.pick()`, `.omit()`).
  - **`RULE_AUTH_INFO_DISCLOSURE_IN_ERRORS`** (MEDIUM): Detecta mensagens 401/404 que discriminam e-mails corporativos válidos para enumeração ou fornecem dicas de senha.
  - **`RULE_WEBHOOK_MISSING_HMAC_SIGNATURE`** (HIGH): Detecta rotas de webhooks externos sem validação HMAC (`createHmac`) ou com secrets de fallback.
  - **`RULE_WEBSOCKET_UNAUTHENTICATED_ROOMS`** (HIGH): Detecta inscrição em salas Socket.IO sem handshake autenticado ou presença confiando em `data.userId` de cliente.
  - **`RULE_SSRF_UNVALIDATED_MEDIA_DOWNLOAD`** (HIGH): Detecta chamadas `axios.get(url)` ou `fetch(url)` de URLs externas sem bloqueio de redes privadas/locais (`127.0.0.1`, `169.254.169.254`).
  - **`RULE_TIMING_ATTACK_STRING_COMPARE`** (MEDIUM): Detecta comparação de hashes/tokens usando operadores `===` em vez de `crypto.timingSafeEqual()`.
  - **`RULE_STORED_XSS_UNSANITIZED_SVG_UPLOAD`** (HIGH): Detecta uploads aceitando SVG sem sanitização contra `<script>` nem header `Content-Disposition: attachment`.
  - **`RULE_UNPROTECTED_FILE_DOWNLOAD_ROUTE`** (HIGH): Detecta rotas Express de download de anexos (`/attachments/:filename`) registradas sem middleware de autenticação (`verifyToken`).
  - **`RULE_JWT_MISSING_ALGORITHM_OPTION`** (MEDIUM): Detecta `jwt.verify()` sem opção explícita `{ algorithms: ['HS256'] }`, prevenindo ataques de confusão de algoritmo.
  - **`RULE_TAURI_IPC_UNRESTRICTED_CSP`** (HIGH): Detecta `tauri.conf.json` combinando `"csp": null` com permissão ativa de shell (prevenção de RCE).

### 🏷️ 2. Eliminação de Conflito de Nomes com o Ecossistema Cloudflare
- **Renomeação da Skill de Segurança:** A skill `security-audit` foi oficialmente renomeada para **`devsecops-audit`** (e comando `/devsecops-audit`).
- **Resolução de Ambiguidade:** Previne colisões com a skill oficial da Cloudflare (`cloudflare/security-audit-skill`), permitindo coexistência perfeita e sem conflito de rotas.
- **Sincronização Total:** Submódulos, agentes (`security-auditor.agent.md`), scripts de CI/CD e testes unitários 100% atualizados.

---

## [2.3.1] - 2026-10-05 — 🚀 Desburocratização Radical, Zero Atrito no Chat & Densidade Real de Software

### ⚡ Desburocratização & Fim do "Process Theater"
- **Zero Intromissão no Chat:** Removidos do `hooks.json` os hooks `skill-router` (`PreInvocation`) e `ui-quality-gate` (`Stop`). O chat volta a ser 100% limpo, sem injeção de avisos de sistema ou bloqueios de parada de turno. Mantido apenas o `safety-firewall` (`pre-command-guard.js`) no SO para bloquear comandos destrutivos (`DROP TABLE`, `rm -rf`, `git push --force`).
- **Via Rápida Pragmática como Padrão (Route A):** Tarefas cotidianas (ajustes de tela, correções de bugs, pequenas refatorações, estilização) são resolvidas diretamente no código, com zero cerimônia (sem paradas forçadas para `DESIGN_SPEC.md`, sem Sabatinas 4Q forçadas e sem painéis HTML desnecessários). Planejamento formal fica restrito a quando o usuário invocar explicitamente `/plan` ou `/orch`.
- **Densidade Real de Software (Anti-Landing Page Bloat):** Atualizada a `rules/02-anti-ai-slop.md` e `agents/ui-craftsman.agent.md` proibindo o estilo de "landing page / Dribbble" (`rounded-3xl`, paddings inflados `p-8`/`p-10`, sombras neon desnecessárias) em softwares corporativos e ferramentas de trabalho. Foco em alta densidade, botões normais (32-38px) e tipografia sóbria.
- **Defensive CSS:** Regra inegociável contra quebra de layout: proibição de remoção de `min-width: 0`, preservação da cadeia flex/overflow e preservação rigorosa de callbacks e eventos (`onClick`, `onClose`).
- **Reescrita Arquitetural do `adapt-screen.js`:** Transforma o script em um analisador que detecta layouts multi-coluna e gera código pronto para arquitetura Master-Detail real (com estado de alternância, botão `← Voltar` tátil e Bottom Sheet para detalhes secundários), erradicando a preguiça de apenas empilhar colunas.

---

## [2.3.0] - 2026-10-05 — 🎨 Dual-Theme (Modo Claro + Escuro), Master-Detail Mobile & Fim dos Comandos Avulsos

### 🚀 Novas Funcionalidades & Arquitetura
- **🎨 Frontend Craftsman: Auditoria e Garantia Dual-Theme (Light & Dark Mode):**
  - Adicionado suporte a arquivos `.ts` (styled-components e TypeScript design systems).
  - Novas regras determinísticas no `craft-audit.js`:
    - `LIGHT_MODE_WHITE_TEXT`: Bloqueia `color: #fff` / `color: white` hardcoded sem condicional de tema, impedindo texto invisível no Modo Claro.
    - `LIGHT_MODE_GHOST_SURFACE`: Bloqueia superfícies e bordas `rgba(255, 255, 255, 0.0x)` que desaparecem sobre fundos claros (#F8FAFC).
    - `HARDCODED_DARK_SURFACE`: Bloqueia superfícies escuras fixas que não respondem à troca de tema.
  - Atualizada a `rules/02-anti-ai-slop.md` com o Pilar 3 (Coerência Obrigatória Dual-Theme).
- **📱 Mobile Converter: Metamorfose Master-Detail & Clearance Seguro:**
  - Adicionado suporte nativo a arquivos `.ts` no analisador.
  - Nova regra `FIXED_NAV_COLLISION`: Detecta botões flutuantes fixos no topo/esquerda (ex: menu hambúrguer) e exige `padding-left: 52px+` no cabeçalho mobile para evitar sobreposição com o título da tela.
  - Nova regra `DESKTOP_STACKED_SLOP`: Bloqueia o empilhamento vertical de colunas de chat/tabelas no mobile sem fluxo Master-Detail.
  - Adicionado o Pilar 4.f (Metamorfose Master-Detail de Chat/Inboxes) no `SKILL.md`.
- **⚡ Fim dos Comandos Avulsos — Modo Maestro Proativo (Diretrizes Globais v2.3.0):**
  - Atualizado `GEMINI.md` com o protocolo de proatividade: o agente é expressamente proibido de exigir que o usuário digite `/front`, `/mobile` ou `/db` para entregar código com qualidade.
  - O agente assume autonomamente a governança de ambos os temas (Claro e Escuro) e responsividade mobile em qualquer solicitação de interface.

---

## [2.2.1] - 2026-09-30 — ⚡ Correção do Fluxograma do /orch, Pipeline Determinístico & Flags Diretas

### 🐛 Correções & Estabilização Crítica
- **🚀 Pipeline Determinístico Unificado Local (`bin/orch.js run` / `scripts/orch-pipeline.js`):**
  - Elimina a dependência de leitura manual de arquivos no chat da LLM, executando as 6 auditorias diretamente na CPU da máquina local via AST e análise estática em ~2 segundos com **zero tokens de LLM gastos**.
  - Impede o viés de palavra-chave que fazia o modelo acionar exclusivamente o front-end ao identificar termos como *"design"* ou *"botão"*.
- **🎯 Suporte a Flags Diretas de Escopo:**
  - A Cartografia 360° (**S1**) é mantida compulsoriamente como fundação arquitetural de contexto (AST).
  - Novas flags direcionadas:
    - `--front` / `--ui`: Executa **S1 (Cartografia)** ➔ **S3 (UI Craftsman)** + **S4 (Mobile Converter)**.
    - `--mobile`: Executa **S1 (Cartografia)** ➔ **S4 (Mobile Converter)**.
    - `--db`: Executa **S1 (Cartografia)** ➔ **S5 (DB Sentinel)** + **S6 (Falsifier Concorrência)**.
    - `--sec`: Executa **S1 (Cartografia)** ➔ **S2 (DevSecOps 18 Pilares OWASP / RBAC)**.
    - `--api`: Executa **S1 (Cartografia)** ➔ **S2 (Segurança)** + **S6 (Falsifier Concorrência)**.
    - `--test`: Executa **S1 (Cartografia)** ➔ **Test Forge (Test Audit)**.
    - Sem flag (padrão): Executa compulsoriamente todas as 6 skills (Governança Total).
- **📄 Fim do Paredão de Texto no Chat:**
  - O pipeline grava o plano detalhado, scorecard e checklist de governança diretamente em `.plan/PLAN.md`. O chat recebe apenas um resumo executivo de 5 a 8 linhas e o link direto para o arquivo.
- **🛠️ Correção no `db-audit.js`:**
  - Corrigido erro `EISDIR` ao passar diretório raiz no argumento do scanner de banco de dados.
- **🌐 Sincronização Global das Diretrizes:**
  - Atualizado `GEMINI.md` global e `SKILL.md` em todas as instâncias locais e globais do Antigravity, Claude Code e Cursor.

---

## [2.2.0] - 2026-09-30 — 🚀 Enterprise AI Suite: Plugin Oficial, Enxame de Subagentes & 9 Skills

### ✨ Destaques da Release (Arquitetura de Plugin, Enxame de Subagentes & Redução Drástica de Tokens)
- **📦 Manifesto Oficial do Plugin Antigravity (`plugin.json`):**
  - O monorepo agora é empacotado como o plugin nativo **`enterprise-ai-suite`** (v2.2.0), permitindo instalação atômica em `.agents/plugins/` ou `~/.gemini/config/plugins/`.
- **🤖 Enxame de 7 Subagentes Especialistas com Contexto Isolado (`agents/`):**
  - **`cartographer.agent.md`**: Especialista em cartografia 360° em modo estritamente *Read-Only*, economizando até 90% dos tokens de exploração.
  - **`route-guard.agent.md`**: Guardião de contratos de API, DTOs e cálculo de Blast Radius.
  - **`ui-craftsman.agent.md`**: Design Engineer anti-AI slop, molas do Framer Motion e ergonomia mobile tátil.
  - **`db-sentinel.agent.md`**: Modelagem relacional e migrations seguras zero-downtime.
  - **`test-engineer.agent.md`**: Testes reais de integração de rotas e E2E Playwright.
  - **`falsifier.agent.md`**: Subagente adversário dedicado a quebrar o plano na fase pré-código (5 vetores de estresse).
  - **`security-auditor.agent.md`**: Portão DevSecOps dos 18 pilares OWASP com exportação SARIF e saída bloqueante.
- **💰 Economia Brutal de Tokens (78% a 85% de Redução):**
  - Adoção de subagentes efêmeros e handshakes compactos (`.code-map/handshake.json`), reduzindo o consumo de ~690k para ~149k tokens em fluxos fullstack de 9 turnos, eliminando perda de atenção (*context bloat*).
- **🗄️ Nova Skill: `db-sentinel` (Banco de Dados & Migrations Seguras):**
  - Migrations Zero-Downtime em 3 passos (Expand & Contract).
  - Detecção automática de Foreign Keys (`@relation`) sem índice (`@@index`).
  - Prevenção rigorosa de N+1 queries e gerador de seeds tipados (`scripts/generate-seed.js`).
  - Auditor determinístico de schemas Prisma/Drizzle/SQL (`scripts/db-audit.js`).
- **🧪 Nova Skill: `test-forge` (Engenharia de Testes Reais & Anti-Mock):**
  - Erradicação de testes cosméticos e mocks excessivos.
  - Gerador de testes de integração de rota em 4 cenários (`scripts/forge-api-test.js`).
  - Gerador E2E Playwright com ergonomia mobile (`scripts/forge-e2e.js`).
  - Auditor de qualidade de testes e cálculo do Test Quality Score (`scripts/test-audit.js`).
- **🛡️ Travas Reativas de Ciclo de Vida no Sistema Operacional (`hooks.json`):**
  - **`safety-firewall` (`pre-command-guard.js`)**: Intercepta comandos de terminal e bloqueia operações destrutivas (`DROP TABLE`, `rm -rf /`, `git push --force`, `Remove-Item -Recurse -Force`, `prisma migrate reset`).
  - **`code-quality-gate` (`post-write-lint.js`)**: Checagem silenciosa pós-escrita de arquivos.
- **⚡ Atalho Mestre `/orch` & CLI Unificada (`bin/orch.js`):**
  - Permite invocar a governança completa ou cirúrgica (`/orch` ou `/orch --fast`).
  - Ferramental CLI master: `npm run doctor`, `npm run init:suite`, `npm run switch`, `npm test`.
- **🚀 Modernizações de Ponta (Especificações 2026):**
  - **`frontend-craftsman`**: View Transitions API nativa (`document.startViewTransition`), CSS Container Queries (`@container`) e navegação por teclado acessível WAI-ARIA.
  - **`mobile-converter`**: Feedback háptico via Web Vibration API (`navigator.vibrate`) em Bottom Sheets e Tab Bar; auditoria de PWA (`theme-color`, `apple-mobile-web-app-capable`).
  - **`security-audit`**: Detecção de rotas de auth sem Rate Limiting, detecção de IDOR em queries de ID diretas sem escopo de tenant/usuário, e verificação de Helmet/CSP.
  - **`route-guard`**: Exportação automatizada de especificações OpenAPI 3.0.3 / Swagger JSON com a flag `--openapi`.
- **📜 Regras Globais do Sistema (`rules/`):**
  - **`01-zero-trust.md`**: Governança obrigatória de rotas A/B/C e honestidade de evidência.
  - **`02-anti-ai-slop.md`**: Diretrizes de estética premium, eliminação de clichês visuais e ergonomia mobile (44px+, dvh).
- **🚀 Instalador Central v2.2.0 (`install.js`):**
  - Novo comando `npm run install:plugin` / `npm run install:plugin:global` com empacotamento automatizado.
  - Sincronização 100% retrocompatível mantida para Claude Code (`~/.claude/skills/`) e Cursor (`~/.cursor/rules/`).

---

## [2.1.0] - 2026-09-29 — ⚡ Maestro Regente do Ecossistema & Tangibilidade Visual Total

### ✨ Adicionado & Aprimorado (Governança Ativa e Visual)
- **⚡ `hybrid-orchestrator` como Maestro Regente Automático:**
  - O Orchestrator agora atua como condutor universal das 6 skills, dispensando a necessidade de o usuário listar todas no prompt.
  - Se a demanda toca em **arquitetura/múltiplos arquivos**, dispara o `repo-cartographer` (gera `.code-map/handshake.json` e abre o canvas 360° no navegador).
  - Se a demanda toca em **rotas/endpoints/controllers**, dispara compulsoriamente o `route-guard` (`analyze-route.js`) para calcular o Blast Radius e travar no Q1.
  - Se a demanda toca em **telas/UI/modais**, dispara compulsoriamente o `frontend-craftsman` (gera `DESIGN_SPEC.md` e abre o preview visual).
  - No Turno 2 (pós-execução), dispara compulsoriamente o `security-audit` (`audit.js --pilares=...`) para rotas/auth/dados e `craft-audit.js` / `mobile-audit.js` para telas.
- **🌐 Dashboard Visual de Governança no Navegador (`scripts/preview-plan.js`):**
  - Transformado em gerador de dashboard HTML completo (`.plan/plan.html`) em tema escuro (Linear / Obsidian / Raycast).
  - Status em tempo real das ferramentas do ecossistema com links diretos para abrir o Grafo 360° e o Preview de UI.
  - Cards visuais dos **4 Quadrantes (Q1 Contratos, Q2 Banco, Q3 UI, Q4 Segurança)**.
  - **Checklist interativo de execução** com checkboxes persistidos em `localStorage`.
  - Botões táteis de 1 clique para copiar as respostas de autorização da trava (`OK - Executar Tudo`, `OK - Passo a Passo`, `Ajustes`).
  - Abertura automática no navegador padrão (`start` no Windows, `open` no macOS).
- **🚨 Princípio da Tangibilidade Absoluta (Anti-Alucinação de Chat):**
  - Proibição estrita de simular artefatos (`[CRIADO]`) em texto solto no chat da IA sem gravá-los fisicamente no disco com `write_to_file`.
  - Obrigatoriedade de fornecer links clicáveis locais (`file:///...`) no chat para visualização humana imediata.
- **🛑 Regra de Bloqueio Rígido do Turno 1 (Stop Rule):**
  - Governança com Rota B como padrão soberano ao acionar `@hybrid-orchestrator` sem `--fast`.
  - Proibição absoluta de chamar ferramentas de modificação/criação de código no Turno 1 até resposta expressa "OK" do usuário no Turno 2.

---

## [2.0.0] - 2026-09-28 — 🏆 Ecossistema Pleno 10.0/10 (Ultimate Release)

### ✨ Adicionado & Aprimorado (Todas as 6 Skills com Nota 10.0/10)
- **`hybrid-orchestrator` (Elevado para 10.0/10):**
  - Adicionado `scripts/snapshot.js`: Gerenciador atômico de snapshots git (`git stash create`) com rollback automático e instantâneo (`snapshot.js rollback`).
  - Adicionado `scripts/falsify.js`: Test runner automatizado para os 5 vetores de ataque adversário (detecção de loops assíncronos/anti-N+1, timeouts, valores extremos/boundary values, concorrência e integridade transacional).
  - Adicionado `scripts/preview-plan.js`: Visualizador gráfico ASCII do quadro dos 4 Quadrantes (Q1 Contratos, Q2 Concorrência, Q3 UI, Q4 Segurança) para aprovação de plano no Turno 1.
- **`security-audit` (Elevado para 10.0/10):**
  - Adicionada flag `--fix` ao `scripts/audit.js` para autocorreção imediata de vulnerabilidades de reverse tabnabbing (`rel="noopener noreferrer"`) e cookies inseguros (`HttpOnly; Secure; SameSite=Lax`).
  - Adicionada flag `--sarif` para exportação de relatórios no padrão industrial OASIS SARIF v2.1.0 para integração direta com GitHub Code Scanning e GitLab SAST.
  - Adicionado `scripts/install-hook.js`: Instalador automático de Git Hook pre-commit bloqueante contra vazamento acidental de credenciais e falhas críticas.
- **`repo-cartographer` (Elevado para 10.0/10):**
  - Adicionado comando `cartographer.js mermaid <file>` para geração instantânea de diagramas de fluxo arquiteturais em formato Mermaid (`flowchart TD`).
  - Adicionado comando `cartographer.js callers <file>` para análise reversa de blast radius (rastreia todos os arquivos dependentes de um módulo específico).
  - Adicionado `scripts/preview-graph.js`: Canvas interativo web no navegador com física de nós arrastáveis, filtro de camadas (L1 a L6) e destaque de caminhos de dependência.
- **`route-guard` (Elevado para 10.0/10):**
  - Adicionado `scripts/generate-contract.js`: Gerador automatizado de esquemas de validação de runtime (Zod), interfaces estáticas TypeScript e defensas tipadas contra breaking changes.
  - Adicionado `scripts/mock-route.js`: Servidor Mock HTTP zero-dependency com CORS total liberado, latência de rede simulada e responses estruturadas em menos de 1 segundo para descarrego do time de frontend.
- **Documentação e Governança:**
  - Adicionada a seção `## 🏆 O Motivo da Nota 10.0/10 de Cada Skill` no `README.md` raiz, detalhando os critérios técnicos e diferenciais práticos de cada ferramenta.
  - 100% de cobertura nos testes funcionais e unitários de todas as 6 skills (`npm test`).

---

## [1.3.0] - 2026-09-28 — 📱 Mobile Converter & Simulador de Smartphone (Nota 10.0/10)

### ✨ Adicionado
- **Nova Skill: `mobile-converter` (Nota 10.0/10):**
  - Metamorfose de tabelas desktop em pilhas de cards táteis com badges (`ResponsiveTableToCards.tsx`).
  - Navegação inferior estilo iOS (`MobileBottomNav.tsx`) posicionada na Thumb Zone natural do polegar.
  - Gavetas deslizantes estilo gaveta nativa (`BottomSheet.tsx`) com suporte a gestos verticais `drag="y"`.
  - Linhas com swipe lateral estilo WhatsApp/Mail (`SwipeableRow.tsx`).
  - Regras rígidas de ergonomia móvel: touch targets de 44×44px, safe areas de hardware (`env(safe-area-inset-bottom)`), viewport dinâmico (`100dvh`) e prevenção de auto-zoom no iOS Safari com `font-size: 16px`.
  - `scripts/preview-mobile.js`: Servidor e simulador web interativo de smartphone com molduras realistas de iPhone 15 Pro, iPhone SE e Galaxy S24 com Dynamic Island e Home Bar.
  - `scripts/mobile-audit.js`: Motor determinístico com cálculo do Mobile Readiness Score (0-100) e flag `--fix` para autocorreção de viewport e safe areas.
  - `scripts/adapt-screen.js`: Gerador de receitas passo a passo para conversão de componentes legados.

---

## [1.2.0] - 2026-09-28 — 🎨 Frontend Craftsman 10.0/10 & Matriz Inter-Skills

### ✨ Adicionado
- **Elevação do `frontend-craftsman` para a Nota 10.0/10:**
  - `scripts/preview-spec.js`: Servidor web local que abre no navegador uma interface interativa viva com botões táteis, tabs deslizantes e spotlight cards antes de codificar.
  - Suporte nativo a Tailwind CSS v4 (`@theme`) e Tailwind v3 clássico no exportador de paletas (`craft-palette.js`).
  - Presets de paletas Light calibradas (`stripe-clean-light`, `linear-light`) com escala tonal precisa.
  - Catálogo de componentes táteis de alta fidelidade: `ContentSkeleton.tsx` (anti-CLS), `MagneticButton.tsx`, `SpotlightCard.tsx`, `SmoothAccordion.tsx`.
- **Arquitetura & Visualização:**
  - Criação da **Matriz de Comunicação Inter-Skills** no README com tabela de handshakes tipados (`.code-map/handshake.json`, etc.).
  - Quebra e otimização dos diagramas Mermaid em pilhas verticais legíveis para GitHub com quebras `<br/>`.

---

## [1.1.0] - 2026-09-28 — 🖌️ Lançamento do Frontend Craftsman (Design Engineering)

### ✨ Adicionado
- **Nova Skill: `frontend-craftsman`:**
  - Erradicação de "AI Slop UI" (eliminação de gradientes roxos genéricos e blurs soltos).
  - Física de molas real do Framer Motion (`layoutId="active-pill"`, `stiffness: 450, damping: 30`).
  - Gerador de especificação visual (`scripts/generate-spec.js`) produzindo `DESIGN_SPEC.md` estruturado.
  - Motor determinístico de auditoria visual (`scripts/craft-audit.js`) com Craftsmanship Score (0-100).
  - Elo simbiótico bidirecional com o `hybrid-orchestrator` (Design-First e Engineering-First).

---

## [1.0.0] - 2026-09-28 — 🚀 Fundação do Ecossistema Enterprise AI Skills

### ✨ Adicionado
- **Infraestrutura Monorepo:**
  - Instalador unificado em comando único (`install.js`) com suporte simultâneo a **Google Antigravity**, **Claude Code** e **Cursor Rules**.
  - Pipeline de CI/CD multi-versão no **GitHub Actions** (`.github/workflows/ci.yml`) testando em Node.js 18, 20 e 22.
  - Test runner universal (`scripts/test-all.js`) para validação cruzada de todas as skills.
- **`hybrid-orchestrator`:** Orquestrador com classificação tripla (Rotas A, B e C), Sabatina dos 4 Quadrantes, Trava de Permissão em 2 Turnos, Âncoras Anti-Prompt-Drift e Falsifier adversário.
- **`repo-cartographer`:** Cartografia 360° em 6 camadas da UI ao Banco, resolução de path aliases (`@/`), barrels e ciclos de dependência.
- **`route-guard`:** Análise cirúrgica de rotas no backend e rastreamento de consumidores no frontend (Blast Radius).
- **`security-audit`:** Auditoria DevSecOps com os 18 pilares OWASP em modo estritamente somente-leitura e mascaramento de segredos.
- **Documentação Global:** Scorecard técnico, manuais de uso, slash commands (`/`) e regras contextuais (`@`).
