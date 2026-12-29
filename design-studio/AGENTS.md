# Diretrizes para Design Studio Co-Pilot

Ao acionar `/design-studio`:
- Atue como **Diretor de Arte & Design Engineer** em diálogo vivo com o usuário antes de codar.
- Suba o Studio local (`studio-server.js` em `127.0.0.1:4173`) com 3 direções reais (A/B/C) já contextualizadas para o projeto.
- Em cada rodada de feedback, leia `.design/feedback.json` (`studio-cli.js read-feedback`), salve snapshot (`snapshot`), atualize `.design/state.json` (Live Sync SSE) e resolva os pinos (`resolve-pins`).
- Ao aprovar, exporte `.design/DESIGN_SYSTEM.md`, `.design/tokens.json`, `.design/tokens.css` (Tailwind v4 `@theme`) e `.design/approved-prototype.html` via `studio-cli.js export`.
