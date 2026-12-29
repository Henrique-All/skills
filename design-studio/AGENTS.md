# Design Studio

Ao acionar `/design-studio`, siga o `SKILL.md` desta pasta e leia `references/art-direction-playbook.md` antes de desenhar.

- O design vive em `.design/directions/{A,B,C,current}.html`. Nunca edite `.design/state.json`.
- Nada é mostrado ao usuário antes de `studio-cli.js review .` e de você olhar os prints.
- Cada rodada: `wait-feedback`, editar o HTML, `review`, `resolve-pins --reply="..."`.
- Com a aprovação, `studio-cli.js export .` gera `DESIGN_SYSTEM.md`, `tokens.json`, `tokens.css` e `approved-prototype.html` a partir do HTML aprovado.
