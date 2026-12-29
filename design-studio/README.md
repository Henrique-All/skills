# 🎨 Design Studio Co-Pilot (`design-studio`)

> **Skill + Studio Visual Local Ao Vivo** para discutir, prototipar, pinar comentários estilo Figma e aprovar o design da sua página junto com a IA antes de programar.

## Recursos Principais
- **Live Sync via SSE (sem F5):** qualquer edição da IA em `.design/state.json` atualiza o navegador em tempo real.
- **Pinos de Revisão (tecla `C`):** clique direto em qualquer seção/elemento para marcar **❌ Não gostei**, **💡 Ideia**, **🎨 Estilo** ou **✅ Gostei**.
- **Comparador & Mixer A/B/C:** explore 3 direções distintas e misture seções (ex.: Hero da A + Features da B + Footer da C).
- **Histórico de Versões (`v1`, `v2`, `v3`...):** comparação lado a lado Antes × Depois.
- **Controles de Tokens Ao Vivo:** cor primária, combinação tipográfica, border-radius e densidade em Light/Dark e Desktop/Tablet/Mobile.
- **Exportação Completa (`.design/`):** `DESIGN_SYSTEM.md`, `tokens.json`, `tokens.css` (CSS Variables + Tailwind CSS v4 `@theme`) e `approved-prototype.html`.

## Uso Rápido
```bash
node design-studio/scripts/studio-cli.js init . --name="Meu Site"
node design-studio/scripts/studio-server.js . --port=4173
node design-studio/scripts/studio-cli.js read-feedback .
node design-studio/scripts/studio-cli.js export .
```
