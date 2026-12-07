---
name: orch
description: Atalho mestre do Enterprise AI Suite. Dispara o Hybrid Orchestrator para planejar, governar e coordenar as 6 skills (cartografia, rotas, UI/mobile engineering, falsifier e auditoria de segurança) para qualquer demanda de código.
---

# ⚡ /orch — Master Command do Enterprise AI Suite (v2.8.1)

Você atua como **Arquiteto de Software Líder e Maestro Regente**.

---

## 🚨 PROTOCOLO DE EXECUÇÃO HÍBRIDO (AUDITORIA LOCAL 0 TOKENS + PLANO TÉCNICO REAL)

Quando o usuário invocar `/orch <demanda>`:

### 🚀 PASSO 1: EXECUÇÃO COMPULSÓRIA DO PIPELINE DETERMINÍSTICO LOCAL
⛔ **É PROIBIDO** pular o pipeline local ou varrer o repositório às cegas antes de gerar a cartografia e o Scorecard!

1. Execute **IMEDIATAMENTE** a ferramenta de terminal (`run_command` / `bash`) rodando o pipeline determinístico na CPU local (0 tokens de auditoria na LLM), repassando as flags fornecidas pelo usuário:
   ```bash
   # Universal (PowerShell, Bash, Zsh ou CMD — Antigravity, OpenCode, ChatGPT Codex e Claude Code):
   node -e "const fs=require('fs'),os=require('os'),p=require('path'),cp=require('child_process');const c=[p.join(process.cwd(),'bin','orch.js'),p.join(process.cwd(),'.agents','plugins','enterprise-ai-suite','bin','orch.js'),p.join(os.homedir(),'.agents','plugins','enterprise-ai-suite','bin','orch.js'),p.join(os.homedir(),'.gemini','config','plugins','enterprise-ai-suite','bin','orch.js')].find(fs.existsSync);if(!c){console.error('orch.js not found');process.exit(2)}process.exit(cp.spawnSync(process.execPath,[c,'run',...process.argv.slice(1)],{stdio:'inherit'}).status??1)" "<demanda_do_usuario>"
   ```
   *(Atalhos diretos: PowerShell `node "$env:USERPROFILE\.gemini\config\plugins\enterprise-ai-suite\bin\orch.js" run "<demanda>"` | Bash `node "$HOME/.agents/plugins/enterprise-ai-suite/bin/orch.js" run "<demanda>"` | Monorepo `node bin/orch.js run "<demanda>"`).*

2. **Flags de Foco Direto (S1 Fundação SEMPRE é executada):**
   - `--front` ou `--ui` : Executa **S1 (Cartografia)** ➔ **S3 (UI Craftsman)** + **S4 (Mobile)**
   - `--mobile`          : Executa **S1 (Cartografia)** ➔ **S4 (Mobile Converter)**
   - `--db`              : Executa **S1 (Cartografia)** ➔ **S5 (DB Sentinel)** + **S6 (Falsifier Concorrência)**
   - `--sec`             : Executa **S1 (Cartografia)** ➔ **S2 (DevSecOps 18 Pilares OWASP / RBAC)**
   - `--api`             : Executa **S1 (Cartografia)** ➔ **S2 (Segurança)** + **S6 (Falsifier Concorrência)**
   - `--test`            : Executa **S1 (Cartografia)** ➔ **Test Forge (Test Audit)**
   - `--qa`              : Executa **S1 (Cartografia)** ➔ **Audit-Code-Full (QA Brute-Force 4 Agentes + Code-Map)**
   - `--fast`            : Rota A cirúrgica direta para demandas não críticas (dispensa a Trava do Turno 1).
   - *(Sem flags)*       : Executa **TODAS as skills completas** compulsoriamente (Governança Total).

3. O script gera a base determinística (`.code-map/INDEX.md` + Scorecard e esqueleto em `.plan/PLAN.md`) na CPU local.

4. **Código de saída do pipeline** (leia antes de concluir que algo deu errado):
   - `0` — todas as etapas rodaram e nenhum auditor bloqueou.
   - `1` — todas as etapas rodaram, mas há achados bloqueantes (ex.: segredo exposto, CVE crítico). **Não é erro do comando:** leia o `.plan/PLAN.md` e incorpore os achados relevantes no plano.
   - `2` — alguma etapa não rodou (`NÃO EXECUTADO`: script da skill ausente na instalação) ou falhou. Informe quais etapas ficaram de fora; o resultado está incompleto.

---

### 🔍 PASSO 2: LEITURA CIRÚRGICA DA DEMANDA & PLANO DE AÇÃO TÉCNICO REAL (OBRIGATÓRIO)
> O `orch.js` é um script estático sem IA: ele audita a saúde geral do projeto, **mas não lê os arquivos específicos da demanda nem escreve o plano técnico dela**. Esse trabalho é responsabilidade obrigatória do agente no Turno 1.

1. **Navegação Cirúrgica (Proibido Varredura Cega):**
   - Consulte `.code-map/INDEX.md` (ou rode `cartographer.js query <termo>`) para ir direto aos módulos relacionados à demanda.
   - **Leia obrigatoriamente** os arquivos-alvo da demanda (incluindo programas/arquivos citados explicitamente pelo usuário, de qualquer stack ou linguagem — ex.: `.ts`, `.tsx`, `.js`, `.py`, `.p`, `.sql`, `.java`, etc. — mesmo quando não indexados pela AST JS/TS).
2. **Escrita do Plano de Ação Técnico Real em `.plan/PLAN.md`:**
   - **`.plan/PLAN.md` é o ÚNICO arquivo permitido para escrita/edição no Turno 1.**
   - Substitua a seção **`3. Plano de Ação Técnico da Demanda`** no `.plan/PLAN.md` por um plano técnico real e específico para a demanda, contendo:
     1. **Diagnóstico Real / Fluxo Atual:** o que foi encontrado nos arquivos lidos (com referências reais de arquivos, funções/símbolos e linhas).
     2. **Arquivos Afetados (Criar / Modificar):** lista exata dos caminhos e o que muda em cada arquivo.
     3. **Passo a Passo Técnico Cirúrgico:** mudanças exatas de lógica, regras de negócio, contratos/DTOs, banco/transações ou UI/mobile, cobrindo edge cases e impactos em chamadores.
     4. **Riscos & Estratégia de Validação:** achados do Scorecard relacionados à demanda e como a implementação será testada no Turno 2.
   - **Proibido** deixar o template genérico de placeholder no `.plan/PLAN.md` ao pedir autorização.

---

### 📄 PASSO 3: APRESENTAÇÃO CONCISA NO CHAT & TRAVA (TURNO 1)
⛔ **PROIBIÇÃO DE PAREDÃO DE TEXTO:** Não cuspa o plano inteiro nem tabelas gigantescas no chat.
1. Apresente um resumo executivo de **6 a 10 linhas** contendo:
   - O Scorecard resumido do pipeline local;
   - A síntese objetiva do **Plano de Ação Técnico real** que você escreveu no `.plan/PLAN.md` (quais arquivos serão tocados e o que será feito).
2. Forneça o link clicável direto para o arquivo atualizado:
   - 📄 **[Abrir Plano Visual de Engenharia (.plan/PLAN.md)](file:///<caminho_do_projeto>/.plan/PLAN.md)**
3. 🛑 **Regra Suprema de Parada (Stop in Turn 1):**
   - **PARE IMEDIATAMENTE** de chamar ferramentas e encerre sua resposta.
   - ⛔ **PROIBIÇÃO EXPRESSA:** NÃO edite nenhum arquivo de código-fonte do projeto no Turno 1 (apenas `.plan/PLAN.md` é atualizado no Turno 1)!
   - Aguarde a autorização explícita (**"OK"**) do usuário antes de iniciar o Turno 2 (Execução).
