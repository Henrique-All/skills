# 🎨 Art Direction Playbook — Padrão Produção (Anti-Amadorismo)

> Carregue este guia sempre que for gerar ou evoluir `.design/directions/A.html`, `B.html` e `C.html` no Design Studio.

---

## 1. ⛔ Lista Negra Visual (NUNCA gere isso!)
Se uma proposta tiver qualquer item abaixo, **refaça antes de entregar ao usuário**:
1. **KPI Card estilo AdminLTE 2016:** caixa branca chapada com borda grossa colorida de 3–4px no topo (`border-top: 3px solid orange/green/blue/red`) e um número solto no meio.
2. **Tabela HTML crua:** `<table>` sem hierarquia de linha, sem hover tátil, sem alinhamento `tabular-nums`, sem badges refinados, sem ícones ou contexto visual.
3. **Emojis como ícones de UI:** nunca use `📊`, `🚀`, `✅`, `🔍` dentro de headers, botões ou barras de busca de produto real — use **Lucide (`<i data-lucide="...">`)** ou **SVG inline (`stroke-width="1.75"`, 16–20px)**.
4. **3 Direções Clones:** trocar só a cor primária ou o `border-radius` do mesmo layout NÃO são 3 direções! Cada direção (A, B, C) **DEVE ter arquitetura espacial, densidade, tipografia e personalidade completamente diferentes**.
5. **Superfície chapada sem profundidade:** fundo único sem hierarquia (`canvas` vs `surface` vs `elevated`), sem bordas de 1px calibradas, sem destaque sutil de topo (`inset 0 1px 0`), sem ritmo visual.
6. **Tela "morta" (estática):** em dashboards, filas, catálogos ou landing pages com tabs/filtros, implemente **interatividade real em JS puro** (tabs que filtram de verdade, busca que filtra linhas ao digitar, drawer/modal de detalhe ao clicar em um item, alternância de densidade/modo TV).

---

## 2. 🏗️ Anatomia de uma Direção de Nível Produção (`.design/directions/{A,B,C}.html`)

Cada arquivo `.design/directions/A.html`, `B.html` e `C.html` é um **documento HTML completo e real** (nunca preso em JSON!). Você tem acesso direto a:
- **Tailwind CSS Play CDN** (carregado automaticamente ou via `<script src="https://cdn.tailwindcss.com"></script>`)
- **Lucide Icons** (`<i data-lucide="activity" class="w-4 h-4"></i>` — inicializado automaticamente!)
- **Google Fonts:** `Plus Jakarta Sans`, `Inter`, `JetBrains Mono`, `Instrument Serif`, `DM Sans`, `Bricolage Grotesque`
- **Dual-Theme Obrigatório:** reaja ao atributo `<html data-theme="light">` / `<html data-theme="dark">` (e classe `.dark`) para que o botão **☀️ Claro / 🌙 Escuro** do Studio transforme o design inteiro com contraste WCAG AA impecável!
- **Marcadores `data-section="..."` e `data-label="..."`:** mantenha esses atributos nas grandes seções (`navbar`, `hero`, `kpis`, `analytics`, `table`, `features`, `pricing`, `footer`) para que os pinos estilo Figma (tecla `C`) identifiquem exatamente o bloco clicado!

---

## 3. 🎯 Arquétipos Obrigatórios por Tipo de Projeto

### A) Dashboards, Monitores Operacionais, Filas, ERPs & Painéis SaaS
Quando o usuário estiver desenhando um **painel, fila pública, monitor de operações ou app interno**, **NUNCA use layout de landing page**! Entregue 3 arquiteturas reais de produto:
- **Direção A — Executive Precision (Stripe / Mercury Craft):**
  - Header sticky translúcido (`backdrop-blur-md`) com marca limpa, indicador live pulsante, seletor de período/modo e CTA discreto.
  - Faixa de métricas **unificada em strip contínuo com divisores 1px** (em vez de 4 caixinhas separadas!), cada KPI com rótulo sutil, número `tabular-nums` grande, delta percentual em pill e **sparkline SVG de 7 pontos**!
  - Seção analítica principal em **grid assimétrico 8/4** (ex.: gráfico/barras segmentadas de canais + feed de alertas críticos em tempo real).
  - Tabela operacional de alta precisão com barra de filtros integrados (segmented tabs + input de busca com ícone + badge de contagem), linhas clicáveis que abrem um **painel lateral de detalhes (drawer)**, avatares/monogramas, progress bar fina e timestamps em `JetBrains Mono`.
- **Direção B — Command Center / TV Wallboard (Linear / Datadog / Raycast):**
  - Visual escuro técnico de alto contraste (com modo claro cirúrgico), **grid Bento denso**, header ultra-compacto com relógio live `tabular-nums`, status de rotina em pill de telemetria, gráfico de barras/vazão por hora, anel SVG de SLA/conversão (`stroke-dasharray`) e fila ao vivo com prioridade visual imediata (pulsing dot para críticos, tempo de espera destacado).
  - Ideal para operação contínua, gestão à vista e telas grandes/TV.
- **Direção C — Master-Detail / Split Workspace (Notion / Linear Inbox / Apple Ceramic):**
  - Layout em 2 colunas (lista filtrável à esquerda + **painel de inspeção contextual à direita** com timeline do pedido/item selecionado, progresso por etapas e diagnóstico imediato — ou visão resumida no topo + cards ricos com foco em legibilidade humana e zero poluição).
  - Paleta refinada (cerâmica quente no claro / grafite profundo no escuro) com tipografia editorial para cabeçalhos e mono para códigos/IDs.

### B) Landing Pages, Sites Institucionais & SaaS Marketing
- **Direção A — Precision Tech (Vercel / Linear):** Grid sutil de fundo (`radial-gradient` + dot/line grid discreto), Hero com headline curta de alto impacto (`tracking-[-0.035em]`), mockup interativo real do produto dentro do Hero, Bento Grid assimétrico, tabela de planos clara e prova social crível.
- **Direção B — Editorial Autoral (Apple / Aesop / Arc):** Tipografia expressiva (`Instrument Serif` + `Inter`), respiro generoso, layout assimétrico 60/40, lista numerada editorial com filetes 1px, citações com autoria real e paleta quente monocromática + 1 acento cirúrgico.
- **Direção C — Product-Led Interactive (Stripe / Framer):** Hero split com demonstração clicável ao vivo do produto, métricas reais em `tabular-nums`, blocos alternados com micro-visualizações SVG e CTA de alta conversão sem excesso de ruído.

---

## 4. ✅ Checklist Rápido Antes de Entregar no Studio
- [ ] Li o código e o CSS/Design System real do projeto antes de criar `A.html`, `B.html` e `C.html`?
- [ ] As 3 direções são **realmente diferentes em layout e arquitetura** (e claramente superiores ao que o projeto já tem)?
- [ ] Todos os ícones são SVG/Lucide (zero emojis amadores na interface)?
- [ ] O Modo Claro (`data-theme="light"`) e o Modo Escuro (`data-theme="dark"`) têm contraste impecável (zero texto invisível)?
- [ ] Os botões de filtro, tabs e busca **funcionam de verdade** ao clicar dentro do preview?
- [ ] Armei `node .../studio-cli.js wait-feedback .` em background para reagir ao vivo ao chat e pinos do usuário?
