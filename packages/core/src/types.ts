// Modelo do documento .zal — é exatamente o que vai para o arquivo em JSON.
// Coordenadas de cada nó são relativas ao nó pai.

export type NodeType =
  | 'frame'
  | 'group'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'polygon'
  | 'star'
  | 'path'
  | 'text'
  | 'component'
  | 'component-set'
  | 'boolean'
  | 'instance';

export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity';

/** Cor em hexadecimal `#rrggbb` ou `#rrggbbaa`. */
export type Hex = string;

export interface GradientStop {
  offset: number; // 0..1
  color: Hex;
}

/** Pontos do gradiente em coordenadas normalizadas da caixa do nó (0..1). */
export interface GradientHandles {
  from: { x: number; y: number };
  to: { x: number; y: number };
}

export type Paint =
  | { type: 'solid'; color: Hex; opacity?: number; visible?: boolean; variable?: string; blendMode?: BlendMode }
  | {
      type: 'linear' | 'radial' | 'angular';
      stops: GradientStop[];
      handles?: GradientHandles;
      opacity?: number;
      visible?: boolean;
      blendMode?: BlendMode;
    }
  | {
      type: 'image';
      asset: string; // chave em document.assets
      scaleMode: 'fill' | 'fit' | 'stretch' | 'tile';
      /** Com "stretch": parte da imagem (0..1) que aparece esticada na caixa (o "Crop" do Figma). */
      crop?: { x: number; y: number; width: number; height: number };
      opacity?: number;
      visible?: boolean;
      blendMode?: BlendMode;
    };

/** Espessura de cada lado de um contorno (0 = lado sem contorno). */
export interface StrokeSides {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface Stroke {
  paint: Paint;
  /** Espessura uniforme (e a referência quando `sides` existe). */
  width: number;
  align: 'inside' | 'center' | 'outside';
  /** Espessura por lado, como border-top/right/bottom/left do CSS. Só vale em caixas (frame, retângulo, componente, instância). */
  sides?: StrokeSides;
  dash?: number[];
  cap?: 'butt' | 'round' | 'square';
  join?: 'miter' | 'round' | 'bevel';
  visible?: boolean;
}

export type Effect =
  | {
      type: 'drop-shadow' | 'inner-shadow';
      color: Hex;
      x: number;
      y: number;
      blur: number;
      spread?: number;
      visible?: boolean;
    }
  | { type: 'layer-blur' | 'background-blur'; radius: number; visible?: boolean };

/** Auto layout (flexbox) de um container. */
export interface AutoLayout {
  direction: 'horizontal' | 'vertical';
  gap: number;
  padding: [number, number, number, number]; // top, right, bottom, left
  /** Alinhamento no eixo principal. */
  justify: 'start' | 'center' | 'end' | 'space-between';
  /** Alinhamento no eixo cruzado. */
  align: 'start' | 'center' | 'end' | 'stretch' | 'baseline';
  wrap?: boolean;
  /** Espaço entre linhas quando há quebra. */
  crossGap?: number;
  /** Empilhamento: a primeira camada fica por cima das seguintes (“primeiro por cima” do Figma). */
  reverseZIndex?: boolean;
}

export type SizingMode = 'fixed' | 'hug' | 'fill';

export interface Sizing {
  horizontal: SizingMode;
  vertical: SizingMode;
}

export interface Constraints {
  horizontal: 'left' | 'right' | 'left-right' | 'center' | 'scale';
  vertical: 'top' | 'bottom' | 'top-bottom' | 'center' | 'scale';
}

export interface TextStyle {
  family: string;
  weight: number; // 100..900
  italic?: boolean;
  size: number;
  lineHeight?: number | 'auto'; // em px
  letterSpacing?: number; // em px
  align?: 'left' | 'center' | 'right' | 'justify';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  decoration?: 'none' | 'underline' | 'strikethrough';
  case?: 'none' | 'upper' | 'lower' | 'title';
  /** Corta o texto com reticências depois desta quantidade de linhas (0 ou vazio = sem limite). */
  maxLines?: number;
}

export interface BaseNode {
  id: string;
  type: NodeType;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number; // graus, em torno do centro
  /** Espelhado na horizontal / vertical (em torno do centro, antes da rotação). */
  flipX?: boolean;
  flipY?: boolean;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
  blendMode?: BlendMode;
  fills?: Paint[];
  strokes?: Stroke[];
  effects?: Effect[];
  /** Raio uniforme ou [sup-esq, sup-dir, inf-dir, inf-esq]. */
  cornerRadius?: number | [number, number, number, number];
  /** Tamanho do filho dentro de um auto layout. */
  sizing?: Sizing;
  /** Ignora o auto layout do pai e fica em posição absoluta. */
  absolute?: boolean;
  /**
   * Máscara: o nó não aparece e recorta as camadas acima dele no mesmo pai (até a próxima máscara).
   * alpha: pela transparência do desenho · outline: só pela forma · luminance: pelo claro/escuro (branco mostra).
   */
  mask?: 'alpha' | 'outline' | 'luminance';
  constraints?: Constraints;
  /**
   * Variáveis ligadas a propriedades (ex.: { "opacity": "var-id" }). Valem na apresentação do protótipo:
   * `visible`, `text`, `width`, `height`, `opacity`, `rotation`, `cornerRadius` e `variant:<Eixo>` (instâncias).
   */
  bindings?: Record<string, string>;
  /** Estilos ligados (o valor também fica gravado no nó). */
  styles?: NodeStyles;
  /** Dentro de um componente: propriedades do componente que controlam este nó. */
  propRefs?: PropRefs;
  /** Protótipo: o que acontece ao interagir com o nó. */
  interactions?: Interaction[];
  /** Campo livre para plugins e outras ferramentas; o editor preserva sem interpretar. */
  meta?: Record<string, unknown>;
}

export type BooleanOp = 'union' | 'subtract' | 'intersect' | 'exclude';

export interface ContainerNode extends BaseNode {
  type: 'frame' | 'group' | 'component' | 'component-set' | 'boolean';
  children: SceneNode[];
  clip?: boolean;
  layout?: AutoLayout;
  /** Componente: descrição mostrada na biblioteca. */
  description?: string;
  /** Componente dentro de um conjunto: valor de cada propriedade de variante (ex.: { Estado: "Hover" }). */
  variant?: Record<string, string>;
  /** Componente ou conjunto de variantes: propriedades que as instâncias podem mudar. */
  properties?: ComponentProperty[];
  /** Operação booleana: como os filhos se combinam. */
  booleanOp?: BooleanOp;
  /** Frames: grades de layout (colunas, linhas ou grade quadrada). */
  grids?: LayoutGrid[];
  /** Frame dentro de um componente: área livre onde cada instância coloca o próprio conteúdo. */
  slot?: SlotDef;
  /** Só em árvores resolvidas (não vai para o arquivo): o componente que esta instância mostra. */
  instanceOf?: string;
  /** Conteúdo de um slot guardado na instância: id do frame-slot dentro do componente. */
  slotOf?: string;
}

// ── Slots ────────────────────────────────────────────────────────────────────

/** Componente sugerido para um slot. */
export interface SlotPreferred {
  componentId: string;
  library?: string;
}

/** Configuração de um slot (frame dentro de um componente). */
export interface SlotDef {
  /** Componentes sugeridos para inserir com um clique (não impede outros). */
  preferred?: SlotPreferred[];
  description?: string;
  /** Orientação da quantidade de camadas (só avisa, não impede). */
  min?: number;
  max?: number;
}

// ── Propriedades de componente ───────────────────────────────────────────────

export type ComponentProperty =
  | { id: string; name: string; type: 'boolean'; default: boolean }
  | { id: string; name: string; type: 'text'; default: string }
  | { id: string; name: string; type: 'swap'; default: string; library?: string };

/** Propriedades do componente ligadas a um nó interno. */
export interface PropRefs {
  /** Booleana que mostra/oculta o nó. */
  visible?: string;
  /** Texto que substitui o conteúdo (só em nós de texto). */
  text?: string;
  /** Troca de instância (só em instâncias aninhadas). */
  component?: string;
}

// ── Grades de layout ─────────────────────────────────────────────────────────

export interface LayoutGrid {
  type: 'columns' | 'rows' | 'grid';
  /** Colunas/linhas: quantidade. */
  count: number;
  /** Grade quadrada: tamanho da célula. Colunas/linhas com alinhamento diferente de "stretch": largura de cada uma. */
  size: number;
  gutter: number;
  margin: number;
  alignment: 'stretch' | 'start' | 'center' | 'end';
  color: Hex;
  visible?: boolean;
}

// ── Estilos ──────────────────────────────────────────────────────────────────

export interface NodeStyles {
  fill?: string;
  stroke?: string;
  text?: string;
  effect?: string;
}

export type Style =
  | { id: string; name: string; type: 'color'; paints: Paint[]; description?: string }
  | { id: string; name: string; type: 'text'; text: TextStyle; description?: string }
  | { id: string; name: string; type: 'effect'; effects: Effect[]; description?: string };

// ── Protótipo ────────────────────────────────────────────────────────────────

export type Transition = 'instant' | 'dissolve' | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down';

export type OverlayPosition = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'manual';

/** Sobreposição num ponto fixo da tela: canto superior esquerdo, em px do frame. */
export interface OverlayPoint {
  x: number;
  y: number;
}

/**
 * Quando a interação acontece. click: ao clicar · hover: enquanto o mouse está em cima (desfaz ao sair) ·
 * press: enquanto o botão está apertado (desfaz ao soltar) · mouse-enter / mouse-leave: ao entrar / sair com o mouse ·
 * after-delay: `delay` ms depois que a tela (ou sobreposição) aparece · drag: ao arrastar a camada.
 * Várias interações com o mesmo gatilho acontecem em ordem (como as várias ações de uma interação no Figma).
 */
export type InteractionTrigger = 'click' | 'hover' | 'press' | 'mouse-enter' | 'mouse-leave' | 'after-delay' | 'drag';

/** Operações das expressões: `not`, `negate`, `truthy` e `text` têm um argumento; as outras, dois ou mais. */
export type ExprOp =
  | 'not' | 'negate' | 'truthy' | 'text'
  | 'add' | 'subtract' | 'multiply' | 'divide'
  | 'equals' | 'not-equals' | 'less' | 'less-equal' | 'greater' | 'greater-equal'
  | 'and' | 'or';

/** Valor calculado na apresentação: um literal, o valor atual de uma variável ou uma operação. */
export type Expr = { value: string | number | boolean } | { variable: string } | { op: ExprOp; args: Expr[] };

/** Uma ação sem o gatilho (passo de uma condição). */
export type InteractionStep = Omit<Interaction, 'trigger' | 'delay'>;

export interface Interaction {
  trigger: InteractionTrigger;
  /** after-delay: espera em ms. */
  delay?: number;
  /**
   * navigate: troca de tela · overlay: abre um frame por cima (modal) · swap-overlay: troca a sobreposição de cima por outra ·
   * close: fecha a sobreposição · back: volta · url: abre um link no navegador ·
   * change-to: a instância (componente interativo) passa a mostrar outra variante do mesmo conjunto ·
   * set-variable: muda o valor de `variable` para `value` · conditional: se `condition`, faz `then`; senão, `else`.
   */
  action: 'navigate' | 'back' | 'overlay' | 'swap-overlay' | 'close' | 'url' | 'change-to' | 'set-variable' | 'conditional';
  /** Frame de destino (navigate/overlay/swap-overlay) ou variante (change-to). */
  target?: string;
  /** Endereço (só com action "url"). */
  url?: string;
  transition?: Transition;
  /** Duração da transição em ms. */
  duration?: number;
  /** Como a sobreposição aparece (com action "overlay" e "swap-overlay"). */
  overlay?: {
    /** Nome da posição, ou um ponto fixo {x, y} da tela. */
    position?: OverlayPosition | OverlayPoint;
    /** Posição "manual": deslocamento em relação ao canto da camada que abriu a sobreposição. */
    offset?: { x: number; y: number };
    /** Cor do fundo atrás da sobreposição (#rrggbbaa). Vazio = sem fundo. */
    background?: string;
    /** Fechar ao clicar fora dela. */
    closeOutside?: boolean;
  };
  /** set-variable: variável que muda. */
  variable?: string;
  /** set-variable: novo valor (pode usar o valor atual, como em "inverter" ou "somar 1"). */
  value?: Expr;
  /** conditional: condição testada na hora. */
  condition?: Expr;
  /** conditional: ações quando a condição vale (em ordem). */
  then?: InteractionStep[];
  /** conditional: ações quando não vale. */
  else?: InteractionStep[];
}

export interface Guide {
  /** "x": linha vertical na posição x; "y": linha horizontal na posição y. */
  axis: 'x' | 'y';
  at: number;
}

export interface ShapeNode extends BaseNode {
  type: 'rect' | 'ellipse' | 'line' | 'polygon' | 'star';
  /** polygon/star: número de pontas. */
  points?: number;
  /** star: raio interno 0..1. */
  innerRadius?: number;
}

export interface PathNode extends BaseNode {
  type: 'path';
  /** Caminho SVG em coordenadas locais (0..width, 0..height). */
  d: string;
  fillRule?: 'nonzero' | 'evenodd';
}

export interface TextNode extends BaseNode {
  type: 'text';
  text: string;
  style: TextStyle;
  autoResize: 'width' | 'height' | 'none';
  /** Trechos com estilo próprio (negrito, cor…) por cima do estilo do texto. */
  runs?: TextRun[];
  /** Texto que segue um caminho (em vez de linhas). */
  textPath?: TextPath;
}

/**
 * Trecho de um texto com estilo diferente do resto. `start`/`end` são posições no texto
 * (unidades UTF-16, como em JavaScript; `end` não entra). Só os campos que mudam ficam gravados.
 */
export interface TextRun {
  start: number;
  end: number;
  family?: string;
  weight?: number;
  italic?: boolean;
  size?: number;
  letterSpacing?: number;
  decoration?: TextStyle['decoration'];
  /** Cor do trecho (no lugar do preenchimento do texto). */
  color?: Hex;
}

export interface TextPath {
  /** Caminho SVG no espaço do próprio texto (0..largura, 0..altura). */
  d: string;
  /** Onde o texto começa, em % do comprimento do caminho. */
  start?: number;
  /** Letras do outro lado do caminho (por dentro de um círculo, por exemplo). */
  flip?: boolean;
}

export interface InstanceOverride {
  text?: string;
  /** Trechos de estilo do texto trocado (só valem junto com `text`). */
  runs?: TextRun[];
  fills?: Paint[];
  strokes?: Stroke[];
  visible?: boolean;
  opacity?: number;
  /** Troca de componente aninhado (instance swap). */
  componentId?: string;
  /** Biblioteca do componente trocado. Vazio procura no arquivo e em todas as bibliotecas; sem o campo, fica a da instância aninhada. */
  library?: string;
  /** Tamanho e comportamento dentro do auto layout, só nesta instância. */
  sizing?: Sizing;
  width?: number;
  height?: number;
  /** Textos: como a caixa acompanha o conteúdo. */
  autoResize?: TextNode['autoResize'];
  /** Textos: campos do estilo trocados só nesta instância (fonte, tamanho, alinhamento…). */
  style?: Partial<TextStyle>;
  /** Containers com auto layout: campos do layout trocados só nesta instância. */
  layout?: Partial<AutoLayout>;
  cornerRadius?: BaseNode['cornerRadius'];
  /** Variáveis ligadas a propriedades do nó, só nesta instância (como `bindings` dos nós). */
  bindings?: Record<string, string>;
}

export interface InstanceNode extends BaseNode {
  type: 'instance';
  componentId: string;
  /** Valores das propriedades do componente (id da propriedade → valor). */
  props?: Record<string, boolean | string>;
  /** Id da biblioteca quando o componente vem de outro arquivo. */
  library?: string;
  /** Overrides por id do nó dentro do componente. */
  overrides?: Record<string, InstanceOverride>;
  /**
   * Conteúdo próprio dos slots: um frame por slot alterado (`slotOf` = id do slot no componente).
   * São camadas de verdade (editáveis como qualquer outra); a posição de cada frame é a do slot.
   */
  slots?: ContainerNode[];
}

export type SceneNode = ContainerNode | ShapeNode | PathNode | TextNode | InstanceNode;

export interface Page {
  id: string;
  name: string;
  background: Hex;
  children: SceneNode[];
  /** Guias arrastadas das réguas. */
  guides?: Guide[];
  /** Protótipo: frame onde a apresentação começa. */
  flowStart?: string;
}

export type VariableType = 'color' | 'number' | 'string' | 'boolean';
export type VariableValue = string | number | boolean | { alias: string };

export interface Variable {
  id: string;
  name: string; // aceita grupos com "/" (ex.: "cores/primária")
  type: VariableType;
  values: Record<string, VariableValue>; // modeId → valor
}

export interface VariableCollection {
  id: string;
  name: string;
  modes: { id: string; name: string }[];
  defaultMode: string;
  variables: Variable[];
}

export interface Asset {
  mime: string;
  /** Conteúdo em base64. */
  data: string;
  width?: number;
  height?: number;
}

/** Biblioteca ligada: cópia dos componentes publicados para o arquivo abrir offline e sozinho. */
export interface LinkedLibrary {
  id: string;
  name: string;
  /** Caminho do arquivo .zal de origem na máquina de quem ligou. */
  path: string;
  /** Hash do conteúdo publicado, para detectar atualizações. */
  hash: string;
  /** Componentes e conjuntos de variantes publicados. */
  components: ContainerNode[];
  variables?: VariableCollection[];
  styles?: Style[];
  assets?: Record<string, Asset>;
}

export interface ZalDocument {
  format: 'zaliel';
  version: number;
  id: string;
  name: string;
  pages: Page[];
  variables: VariableCollection[];
  /** Estilos de cor, texto e efeito. */
  styles?: Style[];
  libraries: LinkedLibrary[];
  assets: Record<string, Asset>;
  /** Preferências do arquivo (grade, página atual, etc.). */
  settings?: {
    currentPage?: string;
    /** Modo de visualização por coleção de variáveis (coleção → modo). */
    modes?: Record<string, string>;
  };
  meta?: Record<string, unknown>;
  /** Comentários deixados no canvas. */
  comments?: DocComment[];
  /** Versões guardadas dentro do arquivo (o histórico). */
  versions?: DocVersion[];
  /** Pendências para resolver depois (o que a importação não trouxe igual, fontes que faltam…). */
  issues?: DocIssue[];
  /** Funcionalidades: grupos de telas e componentes que são entregues juntos. */
  features?: DocFeature[];
}

/**
 * Funcionalidade (um card, uma história): as telas e os componentes que fazem parte dela.
 * A mesma tela pode estar em várias. A cor marca as telas no canvas e no visualizador.
 */
export interface DocFeature {
  id: string;
  name: string;
  color: Hex;
  /** Ids das telas, componentes e conjuntos de variantes (do topo de uma página). */
  nodes: string[];
  /** Em andamento (padrão), entregue ou arquivada. Só as em andamento marcam as telas no canvas. */
  status?: FeatureStatus;
  /** Código livre para achar a funcionalidade (ex.: o número do card). Sem ligação com outro sistema. */
  code?: string;
  /**
   * O que se sabe de cada tela, por id: o nome (para dizer qual era, se ela for apagada) e, depois
   * da entrega, a impressão digital do conteúdo (para avisar quando ela muda).
   */
  items?: Record<string, FeatureItem>;
  createdAt?: number;
  deliveredAt?: number;
  archivedAt?: number;
}

export type FeatureStatus = 'active' | 'delivered' | 'archived';

export interface FeatureItem {
  name: string;
  /** Impressão digital do conteúdo na entrega (sem a posição no canvas). */
  hash?: string;
}

/**
 * Pendência do arquivo. `font`: uma fonte que não está instalada (dá para trocar por outra);
 * `import`: algo que a importação não converteu igual (dá para localizar as camadas e marcar como visto).
 */
export interface DocIssue {
  id: string;
  kind: 'font' | 'import';
  title: string;
  /** Fonte que falta (kind "font"). */
  family?: string;
  /** Camadas envolvidas (para localizar no canvas). */
  nodes?: string[];
  /** Quantas vezes aconteceu (pode ser mais que as camadas guardadas). */
  count?: number;
  /** De onde veio (nome do arquivo importado). */
  source?: string;
  createdAt: number;
}

/** Resposta dentro de um comentário. */
export interface CommentReply {
  id: string;
  author: string;
  text: string;
  createdAt: number;
}

/** Comentário preso a um ponto de uma página (ou a uma camada, para acompanhar quando ela muda de lugar). */
export interface DocComment {
  id: string;
  pageId: string;
  /** Posição no canvas; com `nodeId`, relativa ao canto da camada. */
  x: number;
  y: number;
  nodeId?: string;
  author: string;
  text: string;
  createdAt: number;
  resolved?: boolean;
  replies?: CommentReply[];
}

/** Uma versão do arquivo: o documento inteiro daquele momento, comprimido (sem imagens e sem o próprio histórico). */
export interface DocVersion {
  id: string;
  name: string;
  createdAt: number;
  /** Criada sozinha ao salvar (as automáticas antigas são descartadas; as com nome ficam). */
  auto?: boolean;
  /** JSON do documento comprimido com gzip, em base64. */
  data: string;
  /** Tamanho do JSON antes de comprimir (bytes). */
  size: number;
  pages: number;
}

export const FORMAT_VERSION = 1;
