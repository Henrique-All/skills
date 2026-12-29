# Playbook de direção de arte

Leia inteiro antes de criar ou mudar um arquivo em `.design/directions/`.

## 1. O brief vem do projeto

Escreva em `.design/brief.md`, em poucas linhas:

- **Produto e pessoa:** quem abre esta tela, onde está e o que acabou de acontecer. "Operador de turno, em pé, a 2 metros de uma TV" gera um design diferente de "dona de loja no celular, entre dois clientes".
- **A tarefa única:** o que a tela precisa resolver em 5 segundos.
- **Conteúdo real:** campos, status, volumes e textos que existem no código ou no banco. Anote o caso difícil: o nome mais longo, a lista vazia, o valor negativo.
- **O que já é da marca:** logo, cores, fontes e tom que ficam. A marca do projeto vence qualquer preferência sua.
- **O mundo do assunto:** objetos, documentos, materiais e sinais que essa pessoa já conhece (comanda, etiqueta, prontuário, régua, placa). É daqui que sai um visual próprio.
- **O que evitar:** o que o usuário já rejeitou.

Se o brief serviria para outro produto trocando o nome, ele ainda está vago.

## 2. Três ideias, não três peles

Antes do HTML, escreva uma frase por direção: **"Esta tela aposta que o mais importante é ___, então ___."**

Exemplo, para uma fila de separação de pedidos:
- A aposta no **atraso**: os pedidos se organizam ao longo de uma linha do tempo do turno.
- B aposta na **próxima ação**: um pedido por vez ocupa a tela, e a fila vira apoio.
- C aposta na **visão do todo**: a planta do depósito mostra onde o trabalho acumulou.

Teste: em cinza e com a mesma fonte, dá para distinguir as três? Se não dá, são a mesma direção.

Cada direção tem **um** gesto marcante, ligado ao assunto. O resto fica quieto para ele aparecer.

## 3. Sinais de design feito no automático

Estes padrões aparecem quando ninguém decidiu nada. Só use um deles se o brief pedir, e saiba dizer por quê:

- Selo em cápsula, título centralizado, subtítulo, dois botões e três números abaixo.
- Três ou quatro cards iguais com ícone, título e uma linha de texto.
- Rótulo pequeno em maiúsculas em cima de cada seção; numeração 01/02/03 em itens que não são sequência.
- Preto quase puro com um acento neon; creme com serifada e laranja queimado; degradê roxo e azul; brilho desfocado no fundo.
- Tudo com o mesmo raio, a mesma borda e a mesma sombra; card dentro de card.
- Barra colorida na lateral ou no topo de um card.
- Bento, vidro fosco ou grade de pontos usados só como decoração.
- Fonte mono para parecer técnico. Mono serve para código, IDs e valores que precisam alinhar.
- Emoji no lugar de ícone.
- Métrica, depoimento, cliente ou selo inventado. Se o dado não existe, desenhe sem ele ou use um exemplo plausível do domínio e avise o usuário.
- Texto que serve para qualquer empresa: "Transforme sua operação", "Simples. Rápido. Poderoso."

"Fazer como a Stripe" ou "como a Linear" também é automático: copia a solução de outro problema.

## 4. Decisões

**Hierarquia.** Uma coisa domina cada tela. Aperte os olhos sobre o print: o que sobra é a tarefa única do brief? Use tamanho, posição e espaço antes de cor e caixas.

**Tipografia.** Escolha a fonte pelo papel e pelo tom do produto. Duas famílias bastam, e uma com bons pesos costuma ser melhor. Defina uma escala curta com saltos claros. Corpo com 16px em leitura e no mínimo 13px em interface densa; linha de leitura até cerca de 70 caracteres; números de tabela com `tabular-nums`.

**Cor.** Comece pela marca ou pelo mundo do assunto. Os neutros também têm temperatura, e ela é escolha sua. Reserve o acento para ação e estado, e as cores de status para status. O tema escuro é outra composição: superfícies mais claras à medida que sobem, acento reajustado, nada de inverter valores.

**Espaço e forma.** O espaço agrupa: dentro do grupo é menor que entre grupos. Crie borda, fundo ou sombra só quando o espaço não resolver. Varie o raio conforme o papel do elemento.

**Texto.** Escreva o texto final, com as palavras de quem usa. O botão diz o que acontece ("Separar pedido", não "Continuar"). Erro diz o que houve e como sair dele. Tela vazia diz o que fazer primeiro.

**Interação.** O que parece clicável funciona: abas filtram, busca busca, a linha abre o detalhe. Inclua hover, foco visível, carregando, vazio e erro na parte principal. Animação só para explicar uma mudança, e respeite `prefers-reduced-motion`.

**Por tipo de tela.** App interno, painel e fila: densidade, varredura rápida e ação ao lado do dado; sem hero. Site e landing page: a primeira dobra mostra o produto ou o trabalho de verdade, com uma ação principal. Monitor em TV: poucos dados, legíveis a distância, sem depender de hover.

**Celular.** Reorganize pela prioridade, não apenas empilhe. Alvos de toque com 44px. Nada de rolagem horizontal na página.

## 5. Contrato técnico do HTML

O Studio lê o próprio arquivo. Isto é obrigatório:

```html
<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Linha do turno</title>  <!-- nome da direção no Studio -->
  <meta name="description" content="Pedidos ao longo do turno; o atraso salta aos olhos." />
  <style id="ds-tokens">
    :root {
      --bg-canvas: …;  --bg-surface: …;
      --text-primary: …;  --text-secondary: …;
      --border-subtle: …;
      --accent: …;  --on-accent: …;   /* texto sobre o acento */
      --radius: …;
      --font-heading: …;  --font-body: …;
      /* crie os outros que o design pedir: --status-late, --font-mono, --space-section… */
    }
    html.dark { /* só o que muda no escuro */ }
  </style>
  <style> /* o resto do CSS, sempre com var(--token) */ </style>
</head>
<body>
  <header data-section="topo" data-label="Topo">…</header>
  <main>
    <section data-section="fila" data-label="Fila de pedidos">…</section>
  </main>
</body>
</html>
```

- **Tokens de verdade:** todo valor de cor, fonte e raio do design vem de `var(--…)`. A aba Tokens edita esse bloco, e a exportação copia dele. Uma cor escrita direto no CSS não muda nem é exportada.
- **Cores em hexadecimal de 6 dígitos** nos tokens: é o formato que o Studio mede e edita com o seletor.
- **Tema:** o Studio liga e desliga a classe `dark` no `<html>`. Não use `prefers-color-scheme` para os tokens.
- **Seções:** `data-section` nos blocos de primeiro nível, com o **mesmo id** nas direções em que o papel for o mesmo. É o que permite o Mix. Não aninhe.
- **CSS e scripts:** prefira CSS próprio. Bibliotecas podem vir de `cdn.tailwindcss.com`, `cdn.jsdelivr.net` ou `unpkg.com`, com a tag `<script>` no arquivo; **nada é carregado automaticamente**, exceto as fontes do catálogo da aba Tokens. Com Tailwind, aponte as cores para os tokens (`bg-[var(--accent)]`).
- **Ícones:** SVG inline, de um conjunto só.
- **Imagens:** SVG inline, `data:` ou `https:`. Arquivos locais não carregam no preview.
- **Isolamento:** o preview não acessa rede (`fetch`), cookies nem o servidor do Studio. `localStorage` funciona só em memória.

## 6. Crítica antes de mostrar

Com os prints do `review` abertos, responda com honestidade:

1. Tirando o logo, alguém saberia de que produto é esta tela?
2. O que se vê primeiro é a tarefa única do brief?
3. Algum item da seção 3 entrou sem motivo?
4. As três direções são mesmo ideias diferentes?
5. O conteúdo é real, incluindo o caso difícil?
6. O tema escuro e o celular foram desenhados ou só sobreviveram?
7. O que eu tiraria? Tire.

Se alguma resposta incomodar, a direção ainda não está pronta.
