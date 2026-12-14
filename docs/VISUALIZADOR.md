# Visualizador para devs

Um site estático, só leitura, com as telas de um ou mais arquivos `.zal`. Ele vai numa pasta do
próprio projeto (por exemplo `public/zaliel` de um app React) e sobe junto com o projeto: quem abre
`http://servidor/zaliel/` vê as telas sem instalar nada e sem poder editar.

## O que os devs conseguem fazer

- Navegar pelas páginas e pelas telas (painel da esquerda, como no app: as páginas no topo, as telas com busca embaixo) e pelas camadas de cada tela.
- Clicar numa camada (a mais de dentro; **Shift+Enter** sobe para a de fora) e ver:
  medidas em relação à tela, auto layout, texto (fonte, peso, tamanho, altura da linha),
  cores com o nome da variável ou do estilo, o componente de onde a camada veio e o **CSS**.
- Com uma camada escolhida, passar o mouse sobre outra para ver a **distância** entre elas.
- Clicar em qualquer valor para copiar; baixar a camada em PNG (1×, 2×) ou SVG.
- Escolher uma **funcionalidade** (na aba Funcionalidades do painel da esquerda, como no app, com busca por nome ou código): a lista passa a mostrar só as telas e os componentes dela, de todas as páginas, e no canvas o resto fica apagado. A lista separa ativas e entregues; as arquivadas ficam num canto, no rodapé do painel. Nas entregues, as telas que mudaram depois da entrega aparecem marcadas.
- **Baixar o arquivo .zal** (botão no topo) para abrir no Zaliel do próprio computador. O arquivo é
  remontado no navegador com as imagens de volta dentro dele; vêm só as páginas publicadas, sem o
  histórico de versões nem os comentários.
- **Copiar o link** de uma tela ou camada (botão no topo, no ícone de link da lista ou no painel).
  O link abre o visualizador já com o foco nela — bom para colar em cards. A barra de endereço também
  acompanha o que está aberto, então copiar de lá funciona igual.

## Formato do link

Tudo vai depois do `#`, então funciona em qualquer servidor de arquivos:

```
http://servidor/zaliel/#arquivo=loja-exemplo&pagina=<id>&tela=<id>&camada=<id>
```

Com `&funcionalidade=<id>` o visualizador abre já mostrando só o que é daquela funcionalidade — é o link para colar no card. Sem `pagina=`, ele abre na primeira página que tem algo dela.

Os ids são os das camadas no `.zal`: renomear ou mover uma tela não quebra o link; apagar e
recriar, sim. Mantenha o mesmo **nome no link** (`arquivo=`) ao publicar de novo.

## Como publicar

No Zaliel: **Arquivo → Publicar para o visualizador…** (Ctrl+Alt+P). Escolha a pasta, as páginas e,
se quiser, o endereço onde a pasta fica no ar. Com o endereço, o botão direito numa camada ganha
**Copiar link do visualizador**, direto do editor. Depois é só fazer o commit da pasta.

Pelo terminal (sem abrir o app):

```bash
npm run build:viewer      # uma vez, ou depois de atualizar o Zaliel
npm run publicar -- <pasta> <arquivo.zal> [--titulo "Projeto"] [--endereco http://servidor/zaliel/] [--paginas "Telas,Fluxos"] [--id nome-no-link]
```

Vários arquivos podem ir para a mesma pasta: o visualizador mostra um seletor de arquivo.

## O que vai na pasta

| | |
|---|---|
| `index.html`, `app/` | o visualizador (trocado a cada publicação, sempre a versão de quem publicou) |
| `zaliel.json` | a lista dos arquivos publicados |
| `arquivos/<id>.json` | cada documento, sem histórico de versões, comentários e imagens (as funcionalidades vão só com as telas das páginas publicadas) |
| `imagens/` | as imagens, com o nome do próprio conteúdo (as iguais não repetem e o Git não cresce à toa) |
| `fontes/` | as fontes usadas nos textos, copiadas do computador de quem publica (a Inter já vem no visualizador). Uma fonte que já está na pasta continua a mesma ao publicar de outro computador, mesmo que lá ela não esteja instalada ou seja de outra versão — o visualizador desenha igual não importa quem publicou |

Imagens e fontes que nenhum arquivo usa mais são apagadas a cada publicação. Para tirar um arquivo
do visualizador, apague a entrada dele em `zaliel.json` e publique qualquer arquivo de novo.

O Zaliel só publica numa pasta vazia ou numa pasta que já é do visualizador, para não misturar com o
código do projeto.

## Servidores

Qualquer servidor de arquivos estáticos serve. Precisa entregar `.wasm` (o motor de desenho) — nginx e
o servidor de desenvolvimento do React já entregam. Em endereços `http` da rede interna o navegador não
libera a área de transferência moderna; o visualizador usa o jeito antigo e, se nem assim der, mostra o
link selecionado para copiar com Ctrl+C.
