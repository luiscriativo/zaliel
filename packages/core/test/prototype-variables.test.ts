import { describe, expect, it } from 'vitest';
import {
  applyBindings,
  bindTree,
  componentFinder,
  convertMessage,
  evaluate,
  exportSvg,
  paintOrder,
  describeExpr,
  hotspots,
  parse,
  resolveInstance,
  resolveVariable,
  serialize,
  withValues,
  type ContainerNode,
  type Expr,
  type FindComponent,
  type InstanceNode,
  type SceneNode,
  type TextNode,
  type ZalDocument,
} from '@zaliel/core';

const doc = (): ZalDocument => ({
  format: 'zaliel', version: 1, id: 'd', name: 'd', libraries: [], assets: {},
  pages: [{ id: 'p', name: 'P', background: '#ffffff', children: [] }],
  variables: [{
    id: 'c', name: 'Estado', defaultMode: 'm1', modes: [{ id: 'm1', name: 'Claro' }, { id: 'm2', name: 'Escuro' }],
    variables: [
      { id: 'aberto', name: 'aberto', type: 'boolean', values: { m1: false, m2: false } },
      { id: 'etapa', name: 'etapa', type: 'number', values: { m1: 1, m2: 1 } },
      { id: 'rotulo', name: 'rótulo', type: 'string', values: { m1: 'Olá', m2: 'Oi' } },
      { id: 'cor', name: 'cor', type: 'color', values: { m1: '#FF0000', m2: '#000000' } },
      { id: 'apelido', name: 'apelido', type: 'number', values: { m1: { alias: 'etapa' }, m2: { alias: 'etapa' } } },
    ],
  }],
});

describe('expressões das variáveis', () => {
  const vals: Record<string, string | number | boolean> = { a: true, b: false, n: 4, s: 'Ana', c: '#ff0000' };
  const get = (id: string) => vals[id];
  const v = (id: string): Expr => ({ variable: id });
  const lit = (value: string | number | boolean): Expr => ({ value });

  it('inverte booleano, soma, subtrai e junta textos', () => {
    expect(evaluate({ op: 'not', args: [v('a')] }, get)).toBe(false);
    expect(evaluate({ op: 'add', args: [v('n'), lit(1)] }, get)).toBe(5);
    expect(evaluate({ op: 'subtract', args: [v('n'), lit(10)] }, get)).toBe(-6);
    expect(evaluate({ op: 'add', args: [lit('Oi, '), v('s')] }, get)).toBe('Oi, Ana');
    expect(evaluate({ op: 'divide', args: [v('n'), lit(0)] }, get)).toBe(0);
    expect(evaluate({ op: 'text', args: [lit(31.600000381)] }, get)).toBe('31.6');
  });

  it('compara com igual, diferente, maior, menor, e/ou', () => {
    expect(evaluate({ op: 'equals', args: [v('c'), lit('#FF0000')] }, get)).toBe(true);
    expect(evaluate({ op: 'not-equals', args: [v('s'), lit('Ana')] }, get)).toBe(false);
    expect(evaluate({ op: 'greater', args: [v('n'), lit(3)] }, get)).toBe(true);
    expect(evaluate({ op: 'less-equal', args: [v('n'), lit(3)] }, get)).toBe(false);
    expect(evaluate({ op: 'and', args: [v('a'), { op: 'greater', args: [v('n'), lit(3)] }] }, get)).toBe(true);
    expect(evaluate({ op: 'or', args: [v('b'), { op: 'less', args: [v('n'), lit(3)] }] }, get)).toBe(false);
  });

  it('descreve a expressão em português', () => {
    const name = (id: string) => ({ n: 'etapa', a: 'aberto' })[id] ?? id;
    expect(describeExpr({ op: 'add', args: [v('n'), lit(1)] }, name)).toBe('etapa + 1');
    expect(describeExpr({ op: 'and', args: [{ op: 'equals', args: [v('a'), lit(true)] }, { op: 'greater', args: [v('n'), lit(2)] }] }, name)).toBe('(aberto = verdadeiro) e (etapa > 2)');
  });
});

describe('estado das variáveis na apresentação', () => {
  it('vale o mesmo em todos os modos e quem segue alias vê o valor novo', () => {
    const d = doc();
    const live = withValues(d, { etapa: 7 });
    expect(resolveVariable(live, 'etapa', { c: 'm2' })).toBe(7);
    expect(resolveVariable(live, 'apelido', { c: 'm1' })).toBe(7);
    // o documento original não muda
    expect(resolveVariable(d, 'etapa')).toBe(1);
    expect(withValues(d, {})).toBe(d);
  });
});

describe('propriedades ligadas a variáveis', () => {
  const vals: Record<string, string | number | boolean> = { aberto: true, rotulo: 'Pronto', largura: 180, estado: 'true' };
  const value = (id: string) => vals[id];

  function variants() {
    const off: ContainerNode = { id: 'v-off', type: 'component', name: 'Ativo=False', x: 0, y: 0, width: 50, height: 20, variant: { Ativo: 'False' }, children: [] };
    const on: ContainerNode = { id: 'v-on', type: 'component', name: 'Ativo=True', x: 60, y: 0, width: 50, height: 20, variant: { Ativo: 'True' }, children: [] };
    const set: ContainerNode = { id: 'set', type: 'component-set', name: 'Chave', x: 0, y: 0, width: 120, height: 20, children: [off, on] };
    const find = componentFinder(doc(), () => [set, off, on], (id) => (id === 'v-off' || id === 'v-on' ? set : undefined));
    return { set, find };
  }

  it('visibilidade, texto, largura e variante seguem a variável', () => {
    const { find } = variants();
    const box: SceneNode = { id: 'b', type: 'rect', name: 'b', x: 0, y: 0, width: 10, height: 10, visible: false, bindings: { visible: 'aberto', width: 'largura' } } as SceneNode;
    const label = { id: 't', type: 'text', name: 't', x: 0, y: 0, width: 10, height: 10, text: 'x', runs: [{ start: 0, end: 1, weight: 700 }], style: { family: 'Inter', weight: 400, size: 12 }, autoResize: 'none', bindings: { text: 'rotulo' } } as unknown as TextNode;
    const inst: InstanceNode = { id: 'i', type: 'instance', name: 'i', x: 0, y: 0, width: 50, height: 20, componentId: 'v-off', bindings: { 'variant:ativo': 'estado' } };
    expect(applyBindings(box, value)).toBe(true);
    expect(box).toMatchObject({ visible: true, width: 180 });
    applyBindings(label, value);
    expect(label.text).toBe('Pronto');
    expect(label.runs).toBeUndefined();
    applyBindings(inst, value, find);
    expect(inst.componentId).toBe('v-on');
    // variável sem valor (ou ligação desfeita): nada muda
    expect(applyBindings({ ...box, bindings: { visible: '' } } as SceneNode, value)).toBe(false);
  });

  it('a tela só é copiada quando tem ligações, e o auto layout se refaz', () => {
    const a: SceneNode = { id: 'a', type: 'rect', name: 'a', x: 0, y: 0, width: 40, height: 10, bindings: { visible: 'fechado' } } as SceneNode;
    const b: SceneNode = { id: 'b', type: 'rect', name: 'b', x: 50, y: 0, width: 40, height: 10 } as SceneNode;
    const row: ContainerNode = { id: 'row', type: 'frame', name: 'row', x: 0, y: 0, width: 200, height: 10, layout: { direction: 'horizontal', gap: 10, padding: [0, 0, 0, 0], justify: 'start', align: 'start' }, children: [a, b] };
    const plain: ContainerNode = { ...row, id: 'plain', children: [b] };
    const bind = (n: SceneNode) => applyBindings(n, (id) => (id === 'fechado' ? false : undefined));
    expect(bindTree(plain, bind, { changes: [] })).toBe(plain);
    const out = bindTree(row, bind, { changes: [] }) as ContainerNode;
    expect(out).not.toBe(row);
    expect(out.children[0].visible).toBe(false);
    expect(out.children[1].x).toBe(0); // "b" ocupa o lugar do que sumiu
    expect(row.children[0].visible).toBeUndefined();
  });

  it('dentro das instâncias: ligações do componente e dos overrides', () => {
    const titulo = { id: 'tt', type: 'text', name: 'Título', x: 0, y: 0, width: 80, height: 16, text: 'Antes', style: { family: 'Inter', weight: 400, size: 12 }, autoResize: 'none', bindings: { text: 'rotulo' } } as unknown as TextNode;
    const selo: SceneNode = { id: 'selo', type: 'rect', name: 'Selo', x: 0, y: 20, width: 10, height: 10, visible: false } as SceneNode;
    const comp: ContainerNode = { id: 'card', type: 'component', name: 'Card', x: 0, y: 0, width: 100, height: 40, children: [titulo, selo] };
    const inst: InstanceNode = { id: 'i', type: 'instance', name: 'i', x: 0, y: 0, width: 100, height: 40, componentId: 'card', overrides: { selo: { bindings: { visible: 'aberto' } } } };
    const base = componentFinder(doc(), () => [comp]);
    // fora da apresentação, nada muda
    const still = resolveInstance(inst, base)!;
    expect((still.children[0] as TextNode).text).toBe('Antes');
    const find: FindComponent = Object.assign((id: string, lib?: string) => base(id, lib), { setOf: base.setOf, bind: (n: SceneNode) => applyBindings(n, value, base) });
    const r = resolveInstance(inst, find)!;
    expect((r.children[0] as TextNode).text).toBe('Pronto');
    expect(r.children[1].visible).toBe(true);
    // a área de interação de dentro aparece quando a camada fica visível
    const withClick: ContainerNode = { ...comp, children: [titulo, { ...selo, interactions: [{ trigger: 'click', action: 'back' }] }] };
    const screen: ContainerNode = { id: 's', type: 'frame', name: 's', x: 0, y: 0, width: 300, height: 300, children: [inst] };
    const f2 = componentFinder(doc(), () => [withClick]);
    expect(hotspots(screen, (n) => (n.type === 'instance' ? resolveInstance(n, f2)! : n))).toHaveLength(0);
    const f3: FindComponent = Object.assign((id: string, lib?: string) => f2(id, lib), { bind: (n: SceneNode) => applyBindings(n, value) });
    expect(hotspots(screen, (n) => (n.type === 'instance' ? resolveInstance(n, f3)! : n)).map((h) => h.id)).toEqual(['i/selo']);
  });

  it('as ações e ligações novas passam pelo arquivo .zal', () => {
    const d = doc();
    d.pages[0].children.push({
      id: 'r', type: 'rect', name: 'r', x: 0, y: 0, width: 10, height: 10, bindings: { visible: 'aberto' },
      interactions: [
        { trigger: 'click', action: 'set-variable', variable: 'aberto', value: { op: 'not', args: [{ variable: 'aberto' }] } },
        { trigger: 'drag', action: 'conditional', condition: { op: 'greater', args: [{ variable: 'etapa' }, { value: 2 }] }, then: [{ action: 'back' }], else: [{ action: 'set-variable', variable: 'etapa', value: { op: 'add', args: [{ variable: 'etapa' }, { value: 1 }] } }] },
      ],
    } as SceneNode);
    const back = parse(serialize(d));
    expect(back.pages[0].children[0]).toEqual(d.pages[0].children[0]);
  });
});

describe('importação do .fig: variáveis, condições e arrastar', () => {
  const g = (s: number, l: number) => ({ sessionID: s, localID: l });
  const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
  const node = (gid: [number, number], parent: [number, number], pos: string, type: string, name: string, extra: Record<string, unknown> = {}) => ({
    guid: g(...gid), parentIndex: { guid: g(...parent), position: pos }, type, name, visible: true, opacity: 1, ...extra,
  });
  const alias = (s: number, l: number) => ({ value: { alias: { guid: g(s, l) } }, dataType: 'ALIAS' });
  const fn = (name: string, ...args: unknown[]) => ({ value: { expressionValue: { expressionFunction: name, expressionArguments: args } }, dataType: 'EXPRESSION' });
  const bool = (b: boolean) => ({ value: { boolValue: b }, dataType: 'BOOLEAN' });
  const float = (f: number) => ({ value: { floatValue: f }, dataType: 'FLOAT' });
  const setVar = (s: number, l: number, data: unknown) => ({ connectionType: 'SET_VARIABLE', targetVariable: { id: { guid: g(s, l) } }, targetVariableData: data });

  const msg = {
    nodeChanges: [
      { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
      node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
      node([9, 1], [0, 1], '~', 'VARIABLE_SET', 'Estado', { variableSetModes: [{ id: g(9, 0), name: 'Modo 1' }] }),
      node([9, 2], [0, 1], '~', 'VARIABLE', 'aberto', { variableSetID: { guid: g(9, 1) }, variableResolvedType: 'BOOLEAN', variableDataValues: { entries: [{ modeID: g(9, 0), variableData: { value: { boolValue: false } } }] } }),
      node([9, 3], [0, 1], '~', 'VARIABLE', 'etapa', { variableSetID: { guid: g(9, 1) }, variableResolvedType: 'FLOAT', variableDataValues: { entries: [{ modeID: g(9, 0), variableData: { value: { floatValue: 1 } } }] } }),
      node([9, 4], [0, 1], '~', 'VARIABLE', 'rótulo', { variableSetID: { guid: g(9, 1) }, variableResolvedType: 'STRING', variableDataValues: { entries: [{ modeID: g(9, 0), variableData: { value: { textValue: 'Olá' } } }] } }),
      // conjunto de variantes escolhido pela variável "aberto"
      node([3, 1], [0, 1], '!', 'FRAME', 'Chave', { size: { x: 300, y: 80 }, transform: at(0, 500), isStateGroup: true, componentPropDefs: [{ id: g(3, 10), name: 'state', type: 'VARIANT' }] }),
      node([3, 2], [3, 1], '!', 'SYMBOL', 'state=false', { size: { x: 100, y: 40 }, transform: at(0, 0) }),
      node([3, 3], [3, 1], '"', 'SYMBOL', 'state=true', { size: { x: 100, y: 40 }, transform: at(150, 0) }),
      node([3, 4], [3, 2], '!', 'TEXT', 'Rótulo', { size: { x: 60, y: 20 }, transform: at(0, 0), textData: { characters: 'x' }, fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, overrideKey: g(3, 4) }),
      node([2, 1], [0, 1], '"', 'FRAME', 'Tela', { size: { x: 400, y: 300 }, transform: at(0, 0) }),
      node([2, 2], [2, 1], '!', 'RECTANGLE', 'Botão', {
        size: { x: 80, y: 30 }, transform: at(10, 10),
        variableConsumptionMap: { entries: [{ variableField: 'VISIBLE', variableData: fn('IS_TRUTHY', alias(9, 2)) }, { variableField: 'WIDTH', variableData: alias(9, 3) }, { variableField: 'CORNER_RADIUS', variableData: alias(9, 3) }] },
        prototypeInteractions: [
          // várias ações numa interação: inverter, somar e navegar ("nenhum destino" fica de fora sem aviso)
          { event: { interactionType: 'ON_CLICK' }, actions: [
            setVar(9, 2, fn('NOT', alias(9, 2))),
            setVar(9, 3, fn('ADDITION', alias(9, 3), float(31.600000381469727))),
            { connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', transitionNodeID: g(4294967295, 4294967295) },
            { connectionType: 'CLOSE' },
          ] },
          // se / senão se / senão
          { event: { interactionType: 'AFTER_TIMEOUT', transitionTimeout: 1.5 }, actions: [{
            connectionType: 'CONDITIONAL',
            conditionalActions: [
              { condition: fn('EQUALS', alias(9, 2), bool(true)), actions: [setVar(9, 2, bool(false))] },
              { condition: fn('AND', fn('GREATER_THAN', alias(9, 3), float(2)), fn('LESS_THAN', alias(9, 3), float(5))), actions: [{ connectionType: 'BACK' }] },
              { actions: [setVar(9, 4, { value: { textValue: 'Fim' }, dataType: 'STRING' })] },
            ],
          }] },
          { event: { interactionType: 'DRAG' }, actions: [{ connectionType: 'BACK' }] },
          // variável que não veio no arquivo
          { event: { interactionType: 'ON_HOVER' }, actions: [setVar(77, 7, bool(true))] },
        ],
      }),
      node([2, 3], [2, 1], '"', 'INSTANCE', 'Chave', {
        size: { x: 100, y: 40 }, transform: at(10, 60), symbolData: {
          symbolID: g(3, 2),
          symbolOverrides: [{ guidPath: { guids: [g(3, 4)] }, variableConsumptionMap: { entries: [{ variableField: 'TEXT_DATA', variableData: alias(9, 4) }] } }],
        },
        variableConsumptionMap: { entries: [{ variableField: 'VARIANT_PROPERTIES', variableData: fn('RESOLVE_VARIANT', { value: { mapValue: { values: [{ key: 'state', value: fn('STRINGIFY', alias(9, 2)) }] } }, dataType: 'MAP' }) }] },
      }),
    ],
  };
  const { doc: out, report } = convertMessage(msg, {}, 'V');
  const tela = out.pages[0].children.find((n) => n.name === 'Tela') as ContainerNode;
  const botao = tela.children.find((n) => n.name === 'Botão')!;
  const chave = tela.children.find((n) => n.name === 'Chave') as InstanceNode;

  it('mudar variável vira set-variable, na ordem, com inverter e somar', () => {
    expect(botao.interactions!.filter((i) => i.trigger === 'click')).toEqual([
      { trigger: 'click', action: 'set-variable', variable: '9:2', value: { op: 'not', args: [{ variable: '9:2' }] } },
      { trigger: 'click', action: 'set-variable', variable: '9:3', value: { op: 'add', args: [{ variable: '9:3' }, { value: 31.6 }] } },
      { trigger: 'click', action: 'close' },
    ]);
  });

  it('condições viram "se… então… senão" encadeados; arrastar vira gatilho', () => {
    expect(botao.interactions!.find((i) => i.trigger === 'after-delay')).toEqual({
      trigger: 'after-delay', delay: 1500, action: 'conditional',
      condition: { op: 'equals', args: [{ variable: '9:2' }, { value: true }] },
      then: [{ action: 'set-variable', variable: '9:2', value: { value: false } }],
      else: [{
        action: 'conditional',
        condition: { op: 'and', args: [{ op: 'greater', args: [{ variable: '9:3' }, { value: 2 }] }, { op: 'less', args: [{ variable: '9:3' }, { value: 5 }] }] },
        then: [{ action: 'back' }],
        else: [{ action: 'set-variable', variable: '9:4', value: { value: 'Fim' } }],
      }],
    });
    expect(botao.interactions!.find((i) => i.trigger === 'drag')).toEqual({ trigger: 'drag', action: 'back' });
    expect(botao.interactions!.some((i) => i.trigger === 'hover')).toBe(false);
  });

  it('propriedades ligadas: visibilidade, largura, texto de override e variante', () => {
    expect(botao.bindings).toEqual({ visible: '9:2', width: '9:3' });
    expect(chave.bindings).toEqual({ 'variant:state': '9:2' });
    expect(chave.overrides?.['3:4']?.bindings).toEqual({ text: '9:4' });
  });

  it('só avisa o que ficou de fora de verdade', () => {
    expect(report.warnings).toEqual(['Ações com variáveis que não vieram no arquivo (ou com expressões sem equivalente) ficaram de fora']);
  });
});

describe('empilhamento "primeira camada por cima"', () => {
  const a: SceneNode = { id: 'a', type: 'rect', name: 'Menu', x: 0, y: 0, width: 100, height: 100, interactions: [{ trigger: 'click', action: 'back' }], fills: [{ type: 'solid', color: '#ff0000' }] } as SceneNode;
  const b: SceneNode = { id: 'b', type: 'rect', name: 'Conteúdo', x: 0, y: 0, width: 100, height: 100, interactions: [{ trigger: 'click', action: 'close' }], fills: [{ type: 'solid', color: '#0000ff' }] } as SceneNode;
  const frame = (reverseZIndex?: boolean): ContainerNode => ({
    id: 'f', type: 'frame', name: 'f', x: 0, y: 0, width: 100, height: 100, children: [a, b],
    layout: { direction: 'horizontal', gap: 0, padding: [0, 0, 0, 0], justify: 'start', align: 'start', ...(reverseZIndex ? { reverseZIndex } : {}) },
  });

  it('inverte a ordem do desenho sem mexer na lista', () => {
    expect(paintOrder(frame()).map((n) => n.id)).toEqual(['a', 'b']);
    const f = frame(true);
    expect(paintOrder(f).map((n) => n.id)).toEqual(['b', 'a']);
    expect(f.children.map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('a área de cima no protótipo e no SVG é a primeira camada', () => {
    expect(hotspots(frame())[0].id).toBe('b');
    expect(hotspots(frame(true))[0].id).toBe('a');
    const d = doc();
    d.pages[0].children = [frame(true)];
    const svg = exportSvg(d, frame(true));
    expect(svg.indexOf('rgb(0,0,255)')).toBeGreaterThan(0);
    expect(svg.indexOf('rgb(0,0,255)')).toBeLessThan(svg.indexOf('rgb(255,0,0)'));
  });

  it('vem do .fig (stackReverseZIndex)', () => {
    const g = (s: number, l: number) => ({ sessionID: s, localID: l });
    const { doc: out } = convertMessage({
      nodeChanges: [
        { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
        { guid: g(0, 1), parentIndex: { guid: g(0, 0), position: '!' }, type: 'CANVAS', name: 'Telas' },
        { guid: g(1, 1), parentIndex: { guid: g(0, 1), position: '!' }, type: 'FRAME', name: 'Tela', size: { x: 300, y: 200 }, transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }, stackMode: 'HORIZONTAL', stackReverseZIndex: true },
      ],
    }, {}, 'Z');
    expect((out.pages[0].children[0] as ContainerNode).layout?.reverseZIndex).toBe(true);
  });
});
