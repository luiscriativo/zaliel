# Formato `.zal` — versão 1

Um arquivo `.zal` é texto **UTF-8 com JSON indentado**. Ele abre em qualquer editor de texto. Arquivos muito grandes (mais de 40 mil camadas) são gravados com o mesmo JSON, só que sem indentação, para caber no limite de tamanho de texto. O schema que valida a leitura fica em `packages/core/src/file.ts`, e os tipos em `packages/core/src/types.ts`.

## Topo

| Campo | Tipo | Descrição |
|---|---|---|
| `format` | `"zaliel"` | Identifica o arquivo. |
| `version` | número | Versão do formato. Uma versão maior que a suportada é recusada com um aviso para atualizar o app. |
| `id` | texto | Id do documento. Também identifica o arquivo quando ele é usado como biblioteca. |
| `name` | texto | Nome do documento. |
| `settings` | objeto | `currentPage` e `modes` (coleção de variáveis → modo exibido). |
| `pages` | lista | Páginas: `id`, `name`, `background` (`#rrggbb`), `children`, `guides` (guias: `{ "axis": "x" \| "y", "at": 120 }`) e `flowStart` (frame onde a apresentação do protótipo começa). |
| `variables` | lista | Coleções de variáveis (veja abaixo). |
| `styles` | lista | Estilos de cor, texto e efeito (veja abaixo). Opcional. |
| `libraries` | lista | Bibliotecas ligadas, com cópia dos componentes. |
| `meta` | objeto | Livre. O editor preserva sem interpretar (útil para outras ferramentas). |
| `features` | lista | Funcionalidades: grupos de telas e componentes (veja abaixo). Opcional. |
| `comments` | lista | Comentários (veja abaixo). Opcional. |
| `issues` | lista | Pendências para resolver depois (veja abaixo). Opcional. |
| `versions` | lista | Histórico de versões (veja abaixo). Opcional. |
| `assets` | objeto | Imagens em base64, por chave. Fica por último no arquivo para não atrapalhar a leitura. |

## Nós

Campos comuns: `id`, `type`, `name`, `x`, `y`, `width`, `height` (relativos ao pai), `rotation` (graus, em torno do centro), `flipX`/`flipY` (espelhado em torno do centro, antes da rotação), `opacity`, `visible`, `locked`, `blendMode`, `fills`, `strokes`, `effects`, `cornerRadius` (número ou `[se, sd, id, ie]`), `sizing` (`{ horizontal, vertical }` com `fixed`/`hug`/`fill`), `absolute`, `constraints`, `mask` (veja Máscaras), `styles` (estilos ligados, veja abaixo), `propRefs` (propriedades de componente que controlam o nó), `bindings` (variáveis ligadas, veja Variáveis), `interactions` (protótipo), `meta`.

| `type` | Campos próprios |
|---|---|
| `frame`, `component` | `children`, `clip`, `layout` (auto layout), `grids` (grades de layout), `description`, `properties` e `variant` (componente) |
| `component-set` | Conjunto de variantes: `children` (só componentes), `properties`, `layout` |
| `boolean` | Operação booleana: `children` (as formas combinadas) e `booleanOp` (`union`, `subtract`, `intersect`, `exclude`) |
| `group` | `children` (a caixa sempre envolve os filhos) |
| `rect`, `ellipse`, `line` | — (a linha usa `width` como comprimento e `rotation` como ângulo) |
| `polygon`, `star` | `points`, `innerRadius` (estrela, 0–1) |
| `path` | `d` (caminho SVG em coordenadas locais), `fillRule` |
| `text` | `text`, `style` (`family`, `weight`, `italic`, `size`, `lineHeight`, `letterSpacing`, `align`, `verticalAlign`, `decoration`, `case`, `maxLines` — corta com reticências depois de N linhas), `autoResize` (`width`/`height`/`none`), `textPath` (texto em caminho: `{ "d": "M0 100 Q100 0 200 100", "start": 10, "flip": false }`, com `d` nas coordenadas do texto e `start` em % do comprimento) |
| `instance` | `componentId`, `library` (opcional), `props` (valor de cada propriedade do componente, por id), `overrides` (por id de nó do componente: `text`, `fills`, `strokes`, `visible`, `opacity`, `componentId` e `library` (troca de componente; `library` vazio procura no arquivo e em todas as bibliotecas), `sizing`, `width`, `height`, `autoResize`, `style` (campos do estilo do texto), `layout` (campos do auto layout), `cornerRadius`, `bindings` (variáveis ligadas só nesta instância)) |

### Auto layout (`layout`)

```json
{ "direction": "horizontal", "gap": 8, "padding": [12, 16, 12, 16], "justify": "space-between", "align": "center", "wrap": false }
```

As posições dos filhos ficam gravadas no arquivo já calculadas. Quem lê o arquivo sem o motor de layout vê o resultado certo.

Opcionais: `wrap` (quebra linha), `crossGap` (espaço entre linhas com quebra) e `reverseZIndex` (empilhamento “primeira camada por cima”: os filhos são desenhados de trás para a frente — o primeiro da lista fica por cima — sem mudar a ordem da lista nem o layout; vale também para o clique no canvas e para as áreas do protótipo).

### Pinturas (`fills`, `strokes[].paint`)

- `{ "type": "solid", "color": "#rrggbb[aa]", "opacity": 1, "variable": "id-opcional" }`
- `{ "type": "linear" | "radial" | "angular", "stops": [{ "offset": 0, "color": "#..." }], "handles": { "from": {x,y}, "to": {x,y} } }` (alças normalizadas de 0 a 1)
- `{ "type": "image", "asset": "chave", "scaleMode": "fill" | "fit" | "stretch" | "tile", "crop": { "x": 0, "y": 0.2, "width": 1, "height": 0.6 } }` (`crop`, opcional e só com `stretch`: a parte da imagem, de 0 a 1, que aparece esticada na caixa)

### Efeitos

`drop-shadow` e `inner-shadow` (`color`, `x`, `y`, `blur`, `spread`); `layer-blur` e `background-blur` (`radius`).

### Variantes e propriedades de componente

Um `component-set` agrupa componentes que são variantes uns dos outros. Cada variante tem `variant` com o valor de cada eixo, e o nome segue o padrão `Eixo=Valor, Outro=Valor`:

```json
{ "type": "component", "name": "Estado=Hover", "variant": { "Estado": "Hover" } }
```

As propriedades ficam no conjunto (ou no componente solto):

```json
"properties": [
  { "id": "p1", "name": "Rótulo", "type": "text", "default": "Enviar" },
  { "id": "p2", "name": "Mostrar ícone", "type": "boolean", "default": true },
  { "id": "p3", "name": "Ícone", "type": "swap", "default": "id-de-um-componente" }
]
```

Os nós de dentro ligam-se a elas com `propRefs`: `{ "visible": "p2" }`, `{ "text": "p1" }` (texto) ou `{ "component": "p3" }` (instância aninhada). A instância guarda só o que mudou em `props`: `{ "p1": "Comprar", "p2": false }`. Os overrides valem por cima das propriedades.

### Operações booleanas

O nó `boolean` guarda as formas originais (continuam editáveis). O desenho é calculado ao abrir, com as operações de caminho do Skia; "Subtrair" tira da forma de baixo todas as outras.

### Grades de layout (`grids`)

```json
{ "type": "columns", "count": 12, "gutter": 20, "margin": 24, "alignment": "stretch", "size": 64, "color": "#d9583b1a" }
```

`type` pode ser `columns`, `rows` ou `grid` (grade quadrada com células de `size`). Com `alignment` diferente de `stretch`, `size` é a largura de cada coluna/linha. `visible: false` oculta a grade.

### Protótipo (`interactions`)

```json
[
  { "trigger": "click", "action": "navigate", "target": "id-do-frame", "transition": "slide-left", "duration": 300 },
  { "trigger": "hover", "action": "change-to", "target": "id-da-variante-hover" },
  { "trigger": "after-delay", "delay": 2000, "action": "url", "url": "https://exemplo.com" }
]
```

Uma camada pode ter várias interações; as que têm o mesmo gatilho acontecem em ordem, de cima para baixo (como as várias ações de uma interação no Figma). `trigger`: `click` (ao clicar), `hover` (enquanto o mouse está em cima: desfaz ao sair), `press` (enquanto pressiona: desfaz ao soltar), `drag` (ao arrastar a camada; o clique de quando solta não conta), `mouse-enter` / `mouse-leave` (ao entrar / sair com o mouse) e `after-delay` (`delay` ms depois que a camada aparece — na tela, numa sobreposição ou porque uma variável a mostrou).

`action`: `navigate` (com `target`, um frame do topo da página), `overlay` (abre o frame `target` por cima da tela, como um modal), `swap-overlay` (troca a sobreposição de cima pelo frame `target`), `close` (fecha a sobreposição de cima), `back` (fecha a sobreposição aberta ou volta para a tela anterior), `url` (abre `url` no navegador; só `http`, `https` e `mailto`), `change-to` (componente interativo: a instância passa a mostrar a variante `target` do mesmo conjunto), `set-variable` e `conditional` (veja abaixo). Transições: `instant`, `dissolve`, `slide-left`, `slide-right`, `slide-up`, `slide-down`.

Uma sobreposição pode ter `overlay`:

```json
{ "position": "bottom", "background": "#00000066", "closeOutside": true }
```

`position`: `center`, `top`, `bottom`, `left`, `right`, `top-left`, `top-right`, `bottom-left`, `bottom-right` ou `manual` (com `offset: { "x", "y" }`: distância do canto da camada que abriu a sobreposição). `background` vazio deixa a tela de baixo sem escurecer.

#### Variáveis e condições

A apresentação tem um estado próprio das variáveis: começa com os valores do modo que está sendo exibido (`settings.modes`), muda com as interações, continua ao trocar de tela, volta ao início com “Recomeçar” e é descartado ao sair. O arquivo não muda.

`set-variable` muda `variable` (id) para `value`, uma expressão:

```json
{ "trigger": "click", "action": "set-variable", "variable": "v-aberto", "value": { "op": "not", "args": [{ "variable": "v-aberto" }] } }
{ "trigger": "click", "action": "set-variable", "variable": "v-etapa", "value": { "op": "add", "args": [{ "variable": "v-etapa" }, { "value": 1 }] } }
{ "trigger": "hover", "action": "set-variable", "variable": "v-dica", "value": { "value": "Exportar" } }
```

Uma expressão é `{ "value": … }` (texto, número, sim/não ou cor `#rrggbb[aa]`), `{ "variable": "id" }` (o valor atual) ou `{ "op": …, "args": [ … ] }`. Operações: `not` (inverte), `negate`, `truthy`, `text` (como texto), `add` (soma números; com texto, junta), `subtract`, `multiply`, `divide`, `equals`, `not-equals`, `less`, `less-equal`, `greater`, `greater-equal`, `and`, `or`. O resultado entra no tipo da variável (um número numa variável de texto vira texto). Com `hover` e `press`, a variável volta ao valor anterior quando o mouse sai ou o botão é solto.

`conditional` testa `condition` na hora e faz as ações de `then` (se valer) ou de `else` (senão). Cada ação é uma interação sem `trigger` e sem `delay`, e pode ser outra condição (“senão, se…”):

```json
{
  "trigger": "click", "action": "conditional",
  "condition": { "op": "and", "args": [
    { "op": "equals", "args": [{ "variable": "v-aberto" }, { "value": false }] },
    { "op": "less", "args": [{ "variable": "v-etapa" }, { "value": 3 }] }
  ] },
  "then": [{ "action": "set-variable", "variable": "v-aberto", "value": { "value": true } }],
  "else": [{ "action": "navigate", "target": "id-do-frame" }]
}
```

### Máscaras (`mask`)

Um nó com `mask` não aparece: ele recorta as camadas acima dele no mesmo pai (até a próxima máscara). `alpha` recorta pela transparência do desenho, `outline` só pela forma e `luminance` pelo claro e escuro (branco mostra, preto esconde). Máscara oculta (`visible: false`) não recorta.

## Comentários

```json
{ "id": "c1", "pageId": "p1", "nodeId": "frame-1", "x": 120, "y": 48, "author": "Ana", "text": "Aumentar o contraste", "createdAt": 1760000000000, "resolved": false,
  "replies": [{ "id": "r1", "author": "Bruno", "text": "Feito", "createdAt": 1760000100000 }] }
```

Com `nodeId`, `x`/`y` são relativos ao canto da camada (o comentário acompanha a tela quando ela muda de lugar).

## Funcionalidades

Grupos de telas e componentes que são entregues juntos (um card, uma história):

```json
[{
  "id": "f1", "name": "Filtrar tarefas por data", "color": "#7f77dd", "code": "APP-123",
  "nodes": ["frame-1", "frame-2", "componente-9"],
  "status": "delivered", "createdAt": 1760000000000, "deliveredAt": 1760500000000,
  "items": { "frame-1": { "name": "Lista de tarefas", "hash": "9a1c03fe" }, "frame-2": { "name": "Detalhe da tarefa", "hash": "41d2b7aa" } }
}]
```

- `nodes`: ids de telas (frames), componentes e conjuntos de variantes do topo de uma página. A mesma tela pode estar em várias. Como a ligação é pelo id, renomear ou mover a tela não desfaz a marcação.
- `status`: `active` (em andamento, o padrão quando não vem), `delivered` (entregue) ou `archived` (arquivada). Só as em andamento marcam as telas no canvas. Só as arquivadas podem ser apagadas (apagar tira a marcação; as telas continuam no arquivo).
- `items`: o nome de cada tela (para dizer qual era, se ela for apagada) e, depois da entrega, `hash`: a impressão digital do conteúdo, para avisar quando a tela muda. Ela não muda quando a tela só é movida no canvas, bloqueada ou trocada de página, e não depende da ordem das chaves no arquivo. Os componentes usados pela tela entram pelo id: editar o componente não conta como mudança da tela (o componente marcado na funcionalidade tem a própria impressão).
- `code`: texto livre para achar a funcionalidade (o número do card, por exemplo). Não liga com nenhum outro sistema.
- `color` (`#rrggbb`): a cor da bolinha antes do nome das telas, no canvas e no visualizador.

## Pendências

O que ficou para resolver depois (criadas pela importação; somem quando resolvidas ou dispensadas):

```json
[
  { "id": "a1", "kind": "font", "title": "Fonte “Roboto” não está instalada", "family": "Roboto", "source": "App de tarefas", "createdAt": 1760000000000 },
  { "id": "a2", "kind": "import", "title": "Sobreposições em posição manual abrem centralizadas", "nodes": ["12:345"], "count": 3, "source": "App de tarefas", "createdAt": 1760000000000 }
]
```

`font`: dá para trocar a fonte por outra em todo o arquivo. `import`: `nodes` são as camadas envolvidas (para localizar) e `count`, quantas vezes aconteceu.

## Histórico de versões

Cada item de `versions` guarda o documento daquele momento: `id`, `name`, `createdAt`, `auto` (versão automática, criada ao salvar), `size`, `pages` e `data` — o JSON do documento sem `versions` e sem `assets`, comprimido com gzip e em base64. As imagens não são repetidas em cada versão: elas ficam uma vez só em `assets`. As versões automáticas mais antigas são descartadas (ficam as 20 mais recentes); as com nome ficam sempre.

## Estilos

```json
[
  { "id": "s1", "name": "Marca/Primária", "type": "color", "paints": [{ "type": "solid", "color": "#b5822f" }] },
  { "id": "s2", "name": "Título", "type": "text", "text": { "family": "Inter", "weight": 700, "size": 32, "lineHeight": 40 } },
  { "id": "s3", "name": "Sombra", "type": "effect", "effects": [{ "type": "drop-shadow", "color": "#00000040", "x": 0, "y": 2, "blur": 8 }] }
]
```

O nó aponta para o estilo em `styles` (`fill`, `stroke`, `text`, `effect`) e também guarda uma cópia do valor, para o arquivo continuar legível sem conhecer estilos. Editar um estilo reescreve os nós ligados; mudar o valor do nó à mão desfaz a ligação.

## Variáveis

```json
{
  "id": "c1", "name": "Tema", "defaultMode": "m1",
  "modes": [{ "id": "m1", "name": "Claro" }, { "id": "m2", "name": "Escuro" }],
  "variables": [{ "id": "v1", "name": "cores/fundo", "type": "color", "values": { "m1": "#ffffff", "m2": "#111111" } }]
}
```

Um valor pode ser um alias: `{ "alias": "id-de-outra-variável" }`.

### Propriedades ligadas (`bindings`)

Um nó liga propriedades a variáveis por id: `{ "visible": "v-aberto", "text": "v-titulo", "width": "v-progresso" }`. Na apresentação do protótipo elas acompanham o estado das variáveis (no canvas fica o valor gravado no nó). Chaves: `visible` (verdadeiro mostra), `text` (só em textos; o número vira texto), `width`, `height`, `opacity` (0 a 1), `rotation`, `cornerRadius` e `variant:<Eixo>` (instâncias: o eixo de variante passa a valer o valor da variável como texto — `true` escolhe a variante `True`, sem diferença de maiúsculas). Um auto layout em volta de quem mudou se refaz. Dentro de um componente, as ligações dos nós internos valem em todas as instâncias; uma instância também pode ligar só para ela em `overrides.<id>.bindings` (id vazio desfaz a ligação do componente). As cores ligadas ficam na própria pintura (`variable`).

## Bibliotecas

Cada item de `libraries` guarda `id` (o `id` do arquivo de origem), `name`, `path`, `hash` (do conteúdo publicado), `components`, `variables` e os `assets` usados. Assim o arquivo abre completo mesmo sem acesso ao arquivo da biblioteca.

### Bibliotecas importadas do Figma

Um `.fig` guarda dentro dele uma cópia dos componentes e variáveis das bibliotecas que usa. Ao importar, cada biblioteca vira um arquivo `.zal` comum em `Documentos/Bibliotecas do Zaliel/Figma`, e o documento importado fica ligado a ele (com a cópia em `libraries`, como qualquer biblioteca).

- O `id` do arquivo é `figma-` + o começo da chave da biblioteca no Figma, e os ids dos componentes e das camadas de dentro são os do arquivo de origem (`aaaa1111~7:1`). Por isso a mesma biblioteca usada em arquivos diferentes cai sempre no mesmo arquivo `.zal`, que vai **ganhando os componentes que faltam** a cada importação.
- Cada componente guarda `meta.figmaVersion` (versão publicada). Ao juntar, fica no arquivo a versão mais nova; a cópia dentro do documento importado mostra a versão que o `.fig` usava — se o arquivo da biblioteca for mais novo, o Zaliel avisa que há atualização.
- O Figma não guarda o nome da biblioteca. Quando a biblioteca tem uma coleção de variáveis, o nome dela é usado; senão fica `Biblioteca do Figma xxxxxx` até aparecer o nome. Renomear a biblioteca à mão (o campo `name` do arquivo dela) não é desfeito por importações seguintes.
- Componentes do próprio arquivo que foram excluídos no Figma, mas continuam em uso, vão para a página “Componentes excluídos (em uso)”.

### Protótipo importado do Figma

As várias ações de uma interação viram interações com o mesmo gatilho, na mesma ordem. “Mudar variável” vira `set-variable` (com as expressões do Figma: inverter, somar, comparar…), “Condicional” vira `conditional` (os blocos “senão, se” viram condições dentro do `else`) e “Ao arrastar” vira o gatilho `drag`. O empilhamento “primeiro por cima” do auto layout vira `layout.reverseZIndex`. As propriedades ligadas a variáveis no Figma (visibilidade, texto, largura, altura e propriedades de variante) viram `bindings`, inclusive nos overrides das instâncias. Ações sem destino (“Nenhum”) são ignoradas; o que não tem equivalente vira pendência.

## Edição por operações

Toda mudança passa por operações aplicadas pelo `Model` de `@zaliel/core`:

```ts
{ op: 'set', id, key: 'style.size', value: 18 }
{ op: 'insert', parent, index, node }
{ op: 'remove', id }
{ op: 'move', id, parent, index }
{ op: 'doc', key: 'variables', value: [...] }   // também 'styles', 'comments' e 'features'
{ op: 'asset', key, value }
```

Outras ferramentas podem usar o mesmo `@zaliel/core` para gerar ou alterar arquivos `.zal`, que abrem normalmente no Zaliel.
