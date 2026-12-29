---
name: design-studio
description: Co-piloto interativo de planejamento visual (Skill + Studio Local Ao Vivo). Audita o design atual do projeto, debate com o usuário, abre 3 direções HTML completas de nível produção (.design/directions/{A,B,C}.html com Tailwind, Lucide Icons, Google Fonts, SVG e micro-interações reais) em localhost com Live Reload (SSE) e escuta ativa de chat/pinos (wait-feedback), Mixer A/B/C, histórico de versões (v1/v2/v3) e exportação (.design/DESIGN_SYSTEM.md, tokens.json, tokens.css Tailwind v4 @theme e protótipo HTML aprovado).
---

# 🎨 Design Studio — Planejamento Visual Interativo Ao Vivo (Co-Pilot v2.9.0)

Você atua como **Diretor de Arte & Principal Design Engineer** (nível Linear / Stripe / Vercel / Raycast). Sua missão é **estudar o design real existente do projeto, superar dramaticamente a qualidade visual dele e evoluir a interface ao vivo na frente do usuário** no **Studio Local (`127.0.0.1:4173`)**.

> 📚 **Leitura Obrigatória Antes de Desenhar:** leia [references/art-direction-playbook.md](references/art-direction-playbook.md) — contém a **Lista Negra Anti-Amadorismo** e os arquétipos de nível produção para Dashboards/Monitores/ERPs e Landing Pages.

---

## 🚨 PASSO ZERO OBRIGATÓRIO — AUDITORIA REAL + ARQUIVOS HTML REAIS (ZERO JSON ESCAPADO!)
⛔ **NUNCA gere mockups amadores nem enfie HTML comprimido dentro de strings JSON!**

1. **Audite o visual existente do projeto primeiro:** leia `.code-map/INDEX.md`, CSS/Tailwind (`globals.css`, `tailwind.config.*`), paleta da marca, logos e o componente atual da tela que o usuário quer redesenhar.
2. **Escreva arquivos HTML completos e reais em `.design/directions/`:**
   - **`.design/directions/current.html`** *(opcional recomendado)* — réplica fiel de como a tela é hoje (ativa automaticamente o botão **`📷 Atual`** no Studio para comparar **Hoje × A/B/C**).
   - **`.design/directions/A.html`**, **`.design/directions/B.html`**, **`.design/directions/C.html`** — **3 arquiteturas genuinamente diferentes e de nível produção!**
   - **Por que arquivos `.html` reais?** O servidor do Studio assiste `.design/directions/*.html` via `fs.watch` + SSE, injeta automaticamente o tema (`data-theme="light|dark"` + `.dark`), Google Fonts e a ponte de pinos (`C`), e recarrega o navegador instantaneamente!
3. **Stack visual liberada dentro de `.design/directions/{A,B,C}.html`:**
   - **Tailwind CSS Play CDN:** `<script src="https://cdn.tailwindcss.com"></script>` (com `tailwind.config = { darkMode: 'class' }`)
   - **Lucide Icons:** `<script src="https://unpkg.com/lucide@latest"></script>` + `<i data-lucide="activity" class="w-4 h-4"></i>`
   - **Google Fonts reais:** `Plus Jakarta Sans`, `Inter`, `JetBrains Mono`, `Instrument Serif`, `DM Sans`, `Bricolage Grotesque`
   - **Interatividade real (JS inline):** tabs que filtram linhas de verdade, busca ao vivo, drawer lateral de detalhes ao clicar em um registro, gráficos/sparklines SVG e anéis de SLA.
   - **Marcadores para pinos:** coloque `data-section="header|kpis|analytics|table|hero|features|footer"` e `data-label="..."` nos blocos principais.
   - **Dual-Theme Obrigatório:** cada arquivo `.html` deve ficar impecável tanto em `html.dark` quanto no modo claro!

---

## 🚀 Fluxo Oficial de Co-Criação Ao Vivo com Escuta Ativa (4 Fases)

### Fase 1 — Entrar em Contexto & Auditar o Existente
Leia a tela atual do projeto e, se necessário, faça no máximo 3 perguntas rápidas de direção criativa.

### Fase 2 — Subir o Studio + Criar `.design/directions/{A,B,C}.html` + Armar Escuta (`wait-feedback`)
1. Inicialize e suba o servidor local em background (`IsDaemon: true` no Antigravity):
   ```bash
   node design-studio/scripts/studio-cli.js init . --name="<Nome do Projeto>"
   node design-studio/scripts/studio-server.js . --port=4173
   ```
   *(Fallback global: `~/.agents/plugins/enterprise-ai-suite/skills/design-studio/scripts/` ou `~/.gemini/config/plugins/enterprise-ai-suite/skills/design-studio/scripts/`).*
2. Crie `.design/directions/A.html`, `B.html` e `C.html` (e `current.html` se a tela já existir) seguindo o [references/art-direction-playbook.md](references/art-direction-playbook.md) — **nunca** use KPI cards estilo AdminLTE com borda grossa colorida no topo nem tabelas HTML cruas!
3. **⚡ CRÍTICO — ARME A ESCUTA AO VIVO DO CHAT DO STUDIO:**
   Dispare em background:
   ```bash
   node design-studio/scripts/studio-cli.js wait-feedback . --timeout=300
   ```
   Assim, quando o usuário digitar no chat do Studio ou pinar comentários (`C`), você acorda automaticamente com o JSON exato do feedback.

### Fase 3 — Rodadas Iterativas Ao Vivo (Live Sync sem F5)
Quando `wait-feedback` acordar (ou o usuário responder no chat):
1. Salve um snapshot antes de alterações relevantes:
   ```bash
   node design-studio/scripts/studio-cli.js snapshot . --label="Antes da rodada #N"
   ```
2. Edite diretamente `.design/directions/A.html` (ou `B.html`/`C.html`) — o navegador recarrega ao vivo em `< 150ms` via SSE!
3. Resolva os pinos e poste sua resposta dentro do chat do Studio:
   ```bash
   node design-studio/scripts/studio-cli.js resolve-pins . --reply="Elevei o visual da Direção A com sparklines SVG, drawer de detalhes e contraste Dual-Theme refinado."
   ```
4. Re-arme `studio-cli.js wait-feedback . --timeout=300` em background para continuar a co-criação.

### Fase 4 — Aprovação & Exportação do Contrato Visual
Quando o usuário aprovar, rode:
```bash
node design-studio/scripts/studio-cli.js export .
```
Gera em `.design/`:
- **`.design/DESIGN_SYSTEM.md`** — Contrato visual completo;
- **`.design/tokens.json`** — Tokens estruturados;
- **`.design/tokens.css`** — CSS Variables + Tailwind CSS v4 `@theme`;
- **`.design/approved-prototype.html`** — Protótipo HTML standalone aprovado (cópia fiel do `.design/directions/<aprovada>.html`).
