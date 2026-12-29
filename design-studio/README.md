# Design Studio (`design-studio`)

Skill e Studio local para decidir o visual de uma tela junto com a IA antes de programar.

A IA estuda o projeto, desenha até três direções em HTML real, confere cada uma com prints e abre o Studio em `127.0.0.1`. Você comenta clicando no próprio design, a IA ajusta ao vivo, e a direção aprovada vira tokens e contrato visual.

## O que dá para fazer no Studio

- **Comentar no design** (tecla `C`): clique em qualquer elemento. O pino fica sobre ele e acompanha a página.
- **Ver em 1440, 820 e 390px**, nos temas claro e escuro.
- **Comparar** duas direções, a tela atual ou uma versão guardada, lado a lado.
- **Editar tokens**: cor, fonte, raio e espaço são gravados no HTML da direção.
- **Mix**: combinar seções de A, B e C.
- **Aprovar**: gera `DESIGN_SYSTEM.md`, `tokens.json`, `tokens.css` (Tailwind v4 `@theme`) e `approved-prototype.html`.

## Comandos

```bash
node design-studio/scripts/studio-cli.js init . --name="Meu projeto"
node design-studio/scripts/studio-cli.js review .
node design-studio/scripts/studio-cli.js serve . --port=4173
node design-studio/scripts/studio-cli.js wait-feedback .
node design-studio/scripts/studio-cli.js export .
```

O `review` usa o Playwright. Para instalar uma vez, fora do projeto: `node design-studio/scripts/visual-check.js --setup`.

## Segurança

O servidor só responde a `127.0.0.1` e só aceita alterações vindas da própria página. Os protótipos rodam isolados, sem acesso à API do Studio.
