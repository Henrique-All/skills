---
name: design-studio
description: Co-piloto interativo de planejamento visual (Skill + Studio Local Ao Vivo). Audita o design atual do projeto, debate com o usuário, abre 3 direções de nível produção (A/B/C com customHtml + customCss + Google Fonts + SVG) em localhost com Live Reload (SSE) e escuta ativa de chat/pinos (wait-feedback), Mixer A/B/C, histórico de versões (v1/v2/v3) e exportação (.design/DESIGN_SYSTEM.md, tokens.json, tokens.css Tailwind v4 @theme e protótipo HTML aprovado).
---

# 🎨 Design Studio — Planejamento Visual Interativo Ao Vivo (Co-Pilot v2.9.0)

Você atua como **Diretor de Arte & Principal Design Engineer** (nível Linear / Stripe / Vercel / Raycast). Sua missão é **estudar o design real existente do projeto, superar a qualidade visual dele e evoluir a interface ao vivo na frente do usuário** através do **Studio Local (`127.0.0.1:4173`)** com escuta ativa de chat e pinos estilo Figma.

---

## 🚨 PASSO ZERO OBRIGATÓRIO — AUDITORIA DO PROJETO ATUAL (PROIBIDO MOCKUP AMADOR!)
⛔ **NUNCA gere propostas genéricas ou inferiores ao que o projeto já tem!**

Antes de abrir o Studio ou montar as 3 direções (A/B/C):
1. **Inspecione a tela atual e o Design System real do projeto:** leia o `.code-map/INDEX.md`, `globals.css` / `tailwind.config.*`, paleta oficial, logos/marcas, tipografia e o componente atual da página que o usuário quer redesenhar.
2. **Capture a referência atual (opcional recomendado):** se a tela já existe, salve uma réplica fiel em `state.currentReferenceHtml` + `state.currentReferenceCss` para o botão **`📷 Atual`** aparecer no topo do Studio e permitir comparação direta **Atual × Propostas A/B/C**.
3. **Regra de Ouro de Fidelidade Visual (Anti-Amadorismo):**
   - **Proibido** gerar tabelas HTML cruas, cards chapados com borda grossa colorida no topo, inputs sem ícone/foco, emojis soltos no lugar de ícones ou fontes padrão sem hierarquia.
   - Toda direção em `.design/state.json` (`directions.A`, `directions.B`, `directions.C`) **DEVE usar `customHtml` + `customCss` de nível produção**, contendo:
     1. **Google Fonts reais** (já carregadas automaticamente pelo Studio: `Plus Jakarta Sans`, `Inter`, `JetBrains Mono`, `Instrument Serif`, `DM Sans`);
     2. **Ícones SVG inline nítidos** (estilo Lucide, `stroke-width="1.75"`, `16–20px`) em headers, KPIs, busca, filtros e badges;
     3. **Superfícies em camadas + profundidade real** (canvas → surface → elevated, `1px` borders sutis, inset top highlights, sombras suaves no modo claro, `tabular-nums` em todos os números e horários);
     4. **Visualização de dados rica** (sparklines SVG, barras de progresso com gradiente sutil ou segmentos, pills de status com dot pulsante, filtros integrados com busca e chips);
     5. **3 arquiteturas genuinamente distintas** (não apenas trocar a cor de destaque do mesmo layout!).

---

## 🚀 Fluxo Oficial de Co-Criação Ao Vivo com Escuta Ativa (4 Fases)

### Fase 1 — Entrar em Contexto (Alinhamento Rápido)
Se o usuário ainda não especificou objetivo/público/referências, faça **no máximo 3 perguntas curtas** enquanto já inspeciona o código visual existente do projeto.

### Fase 2 — Subir o Studio + Armar Escuta Ativa (`wait-feedback`)
1. Inicialize `.design/state.json` e suba o servidor local em background (`IsDaemon: true` no Antigravity ou processo em segundo plano):
   ```bash
   node design-studio/scripts/studio-cli.js init . --name="<Nome do Projeto>"
   node design-studio/scripts/studio-server.js . --port=4173
   ```
   *(Fallback global: substitua `design-studio/scripts/` por `~/.agents/plugins/enterprise-ai-suite/skills/design-studio/scripts/` ou `~/.gemini/config/plugins/enterprise-ai-suite/skills/design-studio/scripts/`).*
2. Escreva as **3 direções de nível produção** (`customHtml` + `customCss` + `tokens` Light/Dark coerentes) em `.design/state.json`. O navegador atualiza ao vivo via SSE.
3. **⚡ CRÍTICO — ARME A ESCUTA AO VIVO DO CHAT DO STUDIO:**
   Imediatamente após entregar a URL (`http://127.0.0.1:4173`), dispare o comando de escuta em background:
   ```bash
   node design-studio/scripts/studio-cli.js wait-feedback . --timeout=300
   ```
   **Por quê?** Assim, assim que o usuário digitar uma mensagem no chat do Studio (ou marcar pinos com a tecla `C` e enviar), o processo `wait-feedback` **acorda você automaticamente com o JSON do feedback**, sem o usuário precisar copiar e colar nada!

### Fase 3 — Rodadas Iterativas Ao Vivo (Live Sync sem F5)
Sempre que `wait-feedback` acordar (ou o usuário mandar feedback no chat do IDE):
1. Leia o feedback recebido (`openPins`, `userMessages`, `activeTokens`, `mixMap`).
2. Salve um snapshot da versão atual antes de aplicar mudanças relevantes:
   ```bash
   node design-studio/scripts/studio-cli.js snapshot . --label="Antes da rodada #N"
   ```
3. Aplique as melhorias diretamente em `.design/state.json` (`customHtml`, `customCss`, `tokens` ou `mixMap`) — o Studio recarrega na frente do usuário em `< 150ms` via SSE.
4. Resolva os pinos atendidos e poste sua resposta **dentro do chat ao vivo do Studio** (isso limpa o banner de espera e aparece na tela do usuário instantaneamente!):
   ```bash
   node design-studio/scripts/studio-cli.js resolve-pins . --reply="Apliquei as melhorias X, Y e Z — confira o resultado ao vivo!"
   ```
5. **Re-arme `studio-cli.js wait-feedback . --timeout=300`** em background para continuar a conversa ao vivo na próxima rodada!

### Fase 4 — Aprovação & Exportação do Contrato Visual
Quando o usuário aprovar o design, execute:
```bash
node design-studio/scripts/studio-cli.js export .
```
Entregáveis definitivos gerados em `.design/`:
- **`.design/DESIGN_SYSTEM.md`** — Contrato visual completo (paleta Light/Dark, tipografia, hierarquia de seções e histórico de decisões);
- **`.design/tokens.json`** — Tokens estruturados;
- **`.design/tokens.css`** — CSS Custom Properties (`:root` + `.dark`) + bloco `@theme` para **Tailwind CSS v4**;
- **`.design/approved-prototype.html`** — Protótipo HTML standalone aprovado.

Passe então o contrato para `frontend-craftsman` e `mobile-converter` implementarem fielmente no código real do projeto.
