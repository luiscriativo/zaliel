import { describe, expect, it } from 'vitest';
import {
  buildLibrary,
  componentFinder,
  convertMessage,
  exportSvg,
  hotspots,
  applyStates,
  overlayRect,
  linkFigmaLibrary,
  mergeFigmaLibrary,
  publishedComponents,
  resolveInstance,
  walk,
  type ContainerNode,
  type InstanceNode,
  type PathNode,
  type SceneNode,
  type TextNode,
  type ZalDocument,
} from '@zaliel/core';

const g = (s: number, l: number) => ({ sessionID: s, localID: l });
const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });
const solid = (r: number, gg: number, b: number) => ({ type: 'SOLID', color: { r, g: gg, b, a: 1 }, opacity: 1, visible: true });
const node = (gid: [number, number], parent: [number, number], pos: string, type: string, name: string, extra: Record<string, unknown> = {}) => ({
  guid: g(...gid), parentIndex: { guid: g(...parent), position: pos }, type, name, visible: true, opacity: 1, ...extra,
});
const LK = 'lk-aaaa1111bbbb2222cccc';
const text = (gid: [number, number], parent: [number, number], chars: string, extra: Record<string, unknown> = {}) =>
  node(gid, parent, '!', 'TEXT', 'Rótulo', { size: { x: 60, y: 20 }, transform: at(10, 10), textData: { characters: chars }, fontName: { family: 'Inter', style: 'Regular' }, fontSize: 14, fillPaints: [solid(0, 0, 0)], ...extra });

/** Mensagem .fig já decodificada: uma página e a página interna com cópias de uma biblioteca. */
function message() {
  return {
    nodeChanges: [
      { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
      node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
      node([0, 2], [0, 0], '~', 'CANVAS', 'Internal Only Canvas', { internalOnly: true }),
      // variáveis da biblioteca: duas cópias da mesma variável (versões diferentes)
      node([10, 1], [0, 2], '!', 'VARIABLE_SET', 'UI Kit', { sourceLibraryKey: LK, publishID: g(1, 1), variableSetModes: [{ id: g(1, 0), name: 'Modo 1' }] }),
      node([10, 2], [0, 2], '"', 'VARIABLE', 'cor/primária', { sourceLibraryKey: LK, publishID: g(1, 2), version: '15:3', variableSetID: { guid: g(10, 1) }, variableResolvedType: 'COLOR', variableDataValues: { entries: [{ modeID: g(1, 0), variableData: { value: { colorValue: { r: 1, g: 0, b: 0, a: 1 } } } }] } }),
      node([10, 3], [0, 2], '#', 'VARIABLE', 'cor/primária', { sourceLibraryKey: LK, publishID: g(1, 2), version: '15:9', variableSetID: { guid: g(10, 1) }, variableResolvedType: 'COLOR', variableDataValues: { entries: [{ modeID: g(1, 0), variableData: { value: { colorValue: { r: 0, g: 0, b: 1, a: 1 } } } }] } }),
      // componente da biblioteca: a cópia nova e uma antiga
      node([50, 1], [0, 2], '$', 'SYMBOL', 'Botão', { sourceLibraryKey: LK, publishID: g(7, 1), sharedSymbolVersion: '5:1', size: { x: 120, y: 40 }, transform: at(0, 0), fillPaints: [{ ...solid(0.5, 0.5, 0.5), colorVar: { value: { alias: { guid: g(10, 3) } } } }] }),
      text([50, 2], [50, 1], 'Enviar', { overrideKey: g(7, 2) }),
      node([40, 1], [0, 2], '%', 'SYMBOL', 'Botão', { sourceLibraryKey: LK, publishID: g(7, 1), sharedSymbolVersion: '3:1', size: { x: 120, y: 40 }, transform: at(0, 0) }),
      text([40, 2], [40, 1], 'Velho', { overrideKey: g(7, 2) }),
      // componente excluído do próprio arquivo, ainda em uso
      node([60, 1], [0, 2], '&', 'SYMBOL', 'Excluído', { size: { x: 50, y: 50 }, transform: at(0, 0), ancestorPathBeforeDeletion: [] }),
      // telas
      node([2, 1], [0, 1], '!', 'INSTANCE', 'Comprar', {
        size: { x: 120, y: 40 }, transform: at(0, 0),
        symbolData: { symbolID: g(50, 1), symbolOverrides: [{ guidPath: { guids: [g(7, 2)] }, textData: { characters: 'Comprar' }, fontSize: 20, textAlignHorizontal: 'CENTER' }] },
        prototypeInteractions: [{ event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', transitionNodeID: g(2, 6), transitionType: 'DISSOLVE', transitionDuration: 0.2 }] }],
      }),
      node([2, 2], [0, 1], '"', 'INSTANCE', 'Antigo', { size: { x: 120, y: 40 }, transform: at(0, 100), symbolData: { symbolID: g(40, 1) } }),
      node([2, 3], [0, 1], '#', 'INSTANCE', 'Usa excluído', { size: { x: 50, y: 50 }, transform: at(0, 200), symbolData: { symbolID: g(60, 1) } }),
      node([2, 4], [0, 1], '$', 'RECTANGLE', 'Espelhado', { size: { x: 40, y: 20 }, transform: { m00: -1, m01: 0, m02: 140, m10: 0, m11: 1, m12: 300 } }),
      node([2, 5], [0, 1], '%', 'VECTOR', 'Sem geometria', { size: { x: 10, y: 10 }, transform: at(0, 400), vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 10, y: 10 } } }),
      node([2, 6], [0, 1], '&', 'FRAME', 'Menu', { size: { x: 200, y: 100 }, transform: at(500, 0), overlayPositionType: 'BOTTOM_CENTER', overlayBackgroundInteraction: 'CLOSE_ON_CLICK_OUTSIDE', overlayBackgroundAppearance: { backgroundType: 'SOLID_COLOR', backgroundColor: { r: 0, g: 0, b: 0, a: 0.4 } } }),
      node([2, 7], [2, 6], '!', 'RECTANGLE', 'Fechar', { size: { x: 20, y: 20 }, transform: at(0, 0), prototypeInteractions: [{ event: { interactionType: 'ON_CLICK' }, actions: [{ connectionType: 'CLOSE' }] }] }),
    ],
    blobs: [{ bytes: network() }],
  };
}

/** Rede de vetores com um segmento reto de (0,0) a (10,10). */
function network(): Uint8Array {
  const b = new Uint8Array(12 + 2 * 12 + 28);
  const v = new DataView(b.buffer);
  v.setUint32(0, 2, true);
  v.setUint32(4, 1, true);
  v.setFloat32(24 + 4, 10, true);
  v.setFloat32(24 + 8, 10, true);
  v.setUint32(36 + 16, 1, true);
  return b;
}

const byName = (list: SceneNode[], name: string): SceneNode => {
  let out: SceneNode | undefined;
  walk(list, (n) => void (n.name === name && !out && (out = n)));
  if (!out) throw new Error(`sem ${name}`);
  return out;
};

describe('bibliotecas do Figma na importação', () => {
  const { doc, figmaLibraries, report } = convertMessage(message(), {}, 'Arquivo');
  const page = doc.pages[0];
  const lib = doc.libraries[0];

  it('componentes de bibliotecas viram uma biblioteca ligada, com ids do arquivo de origem', () => {
    expect(doc.libraries).toHaveLength(1);
    expect(lib).toMatchObject({ id: 'figma-aaaa1111bbbb2222', name: 'UI Kit' });
    expect(figmaLibraries).toEqual([{ id: 'figma-aaaa1111bbbb2222', key: LK, name: 'UI Kit', named: true }]);
    expect(lib.components.map((c) => c.id)).toEqual(['aaaa1111~7:1']);
    // da cópia antiga e da nova fica só a mais nova
    expect((lib.components[0].children[0] as TextNode).text).toBe('Enviar');
    expect(lib.components[0].meta).toEqual({ figmaVersion: '5:1' });
    expect(report.warnings.some((w) => /versões antigas/.test(w))).toBe(true);
  });

  it('instâncias apontam para a biblioteca, inclusive as da cópia antiga', () => {
    const a = byName(page.children, 'Comprar') as InstanceNode;
    const b = byName(page.children, 'Antigo') as InstanceNode;
    expect(a).toMatchObject({ componentId: 'aaaa1111~7:1', library: lib.id });
    expect(b).toMatchObject({ componentId: 'aaaa1111~7:1', library: lib.id });
    expect(a.overrides).toEqual({ 'aaaa1111~7:2': { text: 'Comprar', style: { size: 20, align: 'center' } } });
  });

  it('a instância resolve com o componente da biblioteca e os overrides de estilo', () => {
    const finder = componentFinder(doc, () => []);
    const r = resolveInstance(byName(page.children, 'Comprar') as InstanceNode, finder)!;
    const t = r.children[0] as TextNode;
    expect(t.text).toBe('Comprar');
    expect(t.style).toMatchObject({ size: 20, align: 'center' });
  });

  it('variáveis da biblioteca vão junto com ela (a versão mais nova)', () => {
    expect(doc.variables).toEqual([]);
    expect(lib.variables).toHaveLength(1);
    expect(lib.variables![0].variables).toEqual([{ id: 'aaaa1111~1:2', name: 'cor/primária', type: 'color', values: { '1:0': '#0000ff' } }]);
    expect(lib.components[0].fills?.[0]).toMatchObject({ variable: 'aaaa1111~1:2' });
  });

  it('componentes excluídos que continuam em uso ficam numa página própria', () => {
    const extra = doc.pages.find((p) => p.name === 'Componentes excluídos (em uso)')!;
    expect(extra.children.map((c) => c.name)).toEqual(['Excluído']);
    expect(byName(page.children, 'Usa excluído')).toMatchObject({ componentId: '60:1' });
    expect((byName(page.children, 'Usa excluído') as InstanceNode).library).toBeUndefined();
  });

  it('espelhamento, vetor sem geometria e sobreposições do protótipo', () => {
    // espelhado em x: a caixa ocupa 100..140
    expect(byName(page.children, 'Espelhado')).toMatchObject({ x: 100, y: 300, flipX: true });
    expect((byName(page.children, 'Sem geometria') as PathNode).d).toBe('M0 0 L10 10');
    expect(byName(page.children, 'Comprar').interactions).toEqual([
      { trigger: 'click', action: 'overlay', target: '2:6', transition: 'dissolve', duration: 200, overlay: { position: 'bottom', background: '#00000066', closeOutside: true } },
    ]);
    expect(byName(page.children, 'Fechar').interactions).toEqual([{ trigger: 'click', action: 'close' }]);
  });
});

describe('imagens recortadas (Crop do Figma)', () => {
  it('STRETCH com matriz vira crop', () => {
    // cabeçalho PNG de 4×4 (basta para o tipo e o tamanho)
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 4, 0, 0, 0, 4]);
    const msg = {
      nodeChanges: [
        { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
        node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
        node([2, 1], [0, 1], '!', 'RECTANGLE', 'Foto', {
          size: { x: 100, y: 50 }, transform: at(0, 0),
          fillPaints: [{ type: 'IMAGE', visible: true, opacity: 1, imageScaleMode: 'STRETCH', image: { hash: new Uint8Array([0xab]) }, transform: { m00: 1, m01: 0, m02: 0, m10: 0, m11: 0.5, m12: 0.25 } }],
        }),
      ],
    };
    const { doc } = convertMessage(msg, { ab: png }, 'Imagens');
    const foto = doc.pages[0].children[0];
    expect(foto.fills).toEqual([{ type: 'image', asset: 'ab', scaleMode: 'stretch', crop: { x: 0, y: 0.25, width: 1, height: 0.5 } }]);
  });
});

describe('máscaras', () => {
  it('a importação traz o tipo da máscara e o SVG recorta as camadas acima dela', () => {
    const msg = {
      nodeChanges: [
        { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
        node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
        node([2, 1], [0, 1], '!', 'FRAME', 'Mask group', { size: { x: 100, y: 100 }, transform: at(0, 0), frameMaskDisabled: true }),
        node([2, 2], [2, 1], '!', 'ELLIPSE', 'Círculo', { size: { x: 100, y: 100 }, transform: at(0, 0), mask: true, maskType: 'LUMINANCE', fillPaints: [solid(1, 1, 1)] }),
        node([2, 3], [2, 1], '"', 'RECTANGLE', 'Foto', { size: { x: 100, y: 100 }, transform: at(0, 0), fillPaints: [solid(1, 0, 0)] }),
        node([2, 4], [2, 1], '#', 'RECTANGLE', 'Contorno', { size: { x: 10, y: 10 }, transform: at(0, 0), mask: true, maskType: 'OUTLINE' }),
        node([2, 5], [2, 1], '$', 'VECTOR', 'Alfa', { size: { x: 10, y: 10 }, transform: at(0, 0), mask: true, vectorData: { vectorNetworkBlob: 0, normalizedSize: { x: 10, y: 10 } } }),
      ],
      blobs: [{ bytes: network() }],
    };
    const { doc, report } = convertMessage(msg, {}, 'M');
    const group = doc.pages[0].children[0] as ContainerNode;
    expect(group.children.map((c) => [c.name, c.mask, c.visible])).toEqual([['Círculo', 'luminance', undefined], ['Foto', undefined, undefined], ['Contorno', 'outline', undefined], ['Alfa', 'alpha', undefined]]);
    expect(report.warnings.some((w) => /Máscara/.test(w))).toBe(false);
    const svg = exportSvg(doc, group);
    expect(svg).toMatch(/<mask id="z\d+" maskUnits="userSpaceOnUse" style="mask-type:luminance">/);
    expect(svg).toMatch(/<g mask="url\(#z\d+\)"><g id="Foto"/);
  });
});

describe('protótipo completo', () => {
  const ev = (interactionType: string, action: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({ event: { interactionType, ...extra }, actions: [action] });
  const msg = {
    nodeChanges: [
      { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
      node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
      // conjunto com duas variantes: a padrão vira "hover" ao passar o mouse
      node([3, 1], [0, 1], '!', 'FRAME', 'Botão', { size: { x: 300, y: 80 }, transform: at(0, 500), isStateGroup: true, componentPropDefs: [{ id: g(3, 10), name: 'Estado', type: 'VARIANT' }] }),
      node([3, 2], [3, 1], '!', 'SYMBOL', 'Estado=Padrão', { size: { x: 100, y: 40 }, transform: at(0, 0), prototypeInteractions: [ev('ON_HOVER', { connectionType: 'INTERNAL_NODE', navigationType: 'SWAP_STATE', transitionNodeID: g(3, 3) })] }),
      node([3, 3], [3, 1], '"', 'SYMBOL', 'Estado=Hover', { size: { x: 100, y: 40 }, transform: at(150, 0) }),
      node([2, 1], [0, 1], '"', 'FRAME', 'Tela', { size: { x: 400, y: 300 }, transform: at(0, 0) }),
      node([2, 2], [2, 1], '!', 'INSTANCE', 'Botão', { size: { x: 100, y: 40 }, transform: at(10, 20), symbolData: { symbolID: g(3, 2) } }),
      node([2, 3], [2, 1], '"', 'RECTANGLE', 'Menu', {
        size: { x: 20, y: 20 }, transform: at(200, 10),
        prototypeInteractions: [
          ev('ON_CLICK', { connectionType: 'INTERNAL_NODE', navigationType: 'OVERLAY', transitionNodeID: g(2, 9), overlayRelativePosition: { x: -10, y: 30 } }),
          ev('AFTER_TIMEOUT', { connectionType: 'URL', connectionURL: 'https://exemplo.com' }, { transitionTimeout: 2 }),
          ev('ON_CLICK', { connectionType: 'SET_VARIABLE' }),
        ],
      }),
      node([2, 9], [0, 1], '#', 'FRAME', 'Menu aberto', { size: { x: 120, y: 80 }, transform: at(600, 0), overlayPositionType: 'MANUAL' }),
    ],
  };
  const { doc, report } = convertMessage(msg, {}, 'P');
  const tela = doc.pages[0].children.find((n) => n.name === 'Tela') as ContainerNode;

  it('gatilhos, ações, posição manual e avisos do que fica de fora', () => {
    const variant = (doc.pages[0].children[0] as ContainerNode).children[0];
    expect(variant.interactions).toEqual([{ trigger: 'hover', action: 'change-to', target: '3:3', transition: 'instant' }]);
    expect(byName(tela.children, 'Menu').interactions).toEqual([
      { trigger: 'click', action: 'overlay', target: '2:9', transition: 'instant', overlay: { position: 'manual', offset: { x: -10, y: 30 }, background: '', closeOutside: false } },
      { trigger: 'after-delay', delay: 2000, action: 'url', url: 'https://exemplo.com' },
    ]);
    expect(report.warnings).toEqual(['Ações com variáveis que não vieram no arquivo (ou com expressões sem equivalente) ficaram de fora']);
    expect(overlayRect(400, 300, 120, 80, 'manual', { x: 190, y: 40 })).toEqual({ x: 190, y: 40, width: 120, height: 80 });
  });

  it('áreas sabem em que instância estão e o estado troca a variante mostrada', () => {
    const comps: ContainerNode[] = [];
    walk(doc.pages[0].children, (n) => void (n.type === 'component' && comps.push(n)));
    const set = doc.pages[0].children[0] as ContainerNode;
    const finder = componentFinder(doc, () => comps, (id) => (set.children.some((c) => c.id === id) ? set : undefined));
    const resolve = (n: SceneNode) => (n.type === 'instance' ? resolveInstance(n, finder) ?? n : n);
    const spots = hotspots(tela, resolve);
    const btn = spots.find((h) => h.id === '2:2')!;
    expect(btn.interactions[0]).toMatchObject({ trigger: 'hover', action: 'change-to' });
    expect(btn.instances).toEqual([{ id: '2:2', componentId: '3:2' }]);
    const changed = applyStates(tela, { '2:2': '3:3' });
    expect((changed as ContainerNode).children.find((c) => c.id === '2:2')).toMatchObject({ componentId: '3:3' });
    expect((tela.children.find((c) => c.id === '2:2') as InstanceNode).componentId).toBe('3:2'); // o original não muda
  });
});

describe('fidelidade da importação', () => {
  const msg = {
    nodeChanges: [
      { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
      node([0, 1], [0, 0], '!', 'CANVAS', 'Telas'),
      node([0, 2], [0, 0], '~', 'CANVAS', 'Interna', { internalOnly: true }),
      node([1, 1], [0, 2], '!', 'RECTANGLE', 'dark', { styleType: 'FILL', fillPaints: [solid(0.2, 0.2, 0.3)] }),
      // a cópia da cor na camada está desatualizada (branca); vale o estilo
      node([2, 1], [0, 1], '!', 'FRAME', 'Card', { size: { x: 100, y: 40 }, transform: at(0, 0), fillPaints: [solid(1, 1, 1)], styleIdForFill: { guid: g(1, 1) } }),
      // auto layout sem o campo de tamanho no eixo principal: abraça
      node([2, 2], [0, 1], '"', 'FRAME', 'Linha', { size: { x: 100, y: 40 }, transform: at(0, 100), stackMode: 'HORIZONTAL' }),
      node([2, 3], [0, 1], '#', 'FRAME', 'Fixa', { size: { x: 100, y: 40 }, transform: at(0, 200), stackMode: 'HORIZONTAL', stackPrimarySizing: 'FIXED' }),
      // truncar sem limite de linhas: o que cabe na altura
      node([2, 4], [0, 1], '$', 'TEXT', 'Modelos', { size: { x: 60, y: 18 }, transform: at(0, 300), textData: { characters: 'Modelo 1/ Modelo 2/ Modelo 3' }, fontName: { family: 'Inter', style: 'Regular' }, fontSize: 12, textTruncation: 'ENDING' }),
    ],
  };
  const { doc } = convertMessage(msg, {}, 'F');
  const by = (name: string) => byName(doc.pages[0].children, name);

  it('o estilo ligado vale sobre a cópia guardada na camada', () => {
    expect(by('Card').fills).toEqual([{ type: 'solid', color: '#33334d' }]);
    expect(by('Card').styles).toEqual({ fill: '1:1' });
  });

  it('auto layout sem tamanho gravado abraça o conteúdo; "fixo" continua fixo', () => {
    expect(by('Linha').sizing).toEqual({ horizontal: 'hug', vertical: 'fixed' });
    expect(by('Fixa').sizing).toBeUndefined();
  });

  it('truncar sem limite corta no que cabe na altura da caixa', () => {
    expect((by('Modelos') as TextNode).style.maxLines).toBe(1);
  });
});

describe('arquivo da biblioteca', () => {
  const first = convertMessage(message(), {}, 'A');
  const info = first.figmaLibraries![0];
  const incoming = first.doc.libraries[0];

  it('cria o documento da biblioteca e junta componentes novos de outros arquivos', () => {
    const m1 = mergeFigmaLibrary(null, incoming, info);
    expect(m1).toMatchObject({ added: 1, updated: 0, total: 1 });
    expect(m1.doc.id).toBe(info.id);
    expect(m1.doc.variables[0].variables).toHaveLength(1);
    // outro arquivo usa um componente que ainda não estava na biblioteca
    const other = { ...incoming, components: [{ ...incoming.components[0], id: 'aaaa1111~7:9', name: 'Campo', children: [] } as ContainerNode] };
    const m2 = mergeFigmaLibrary(m1.doc, other, info);
    expect(m2).toMatchObject({ added: 1, updated: 0, total: 2 });
    expect(publishedComponents(m2.doc).map((c) => c.name).sort()).toEqual(['Botão', 'Campo']);
    // nada novo: não mexe
    expect(mergeFigmaLibrary(m2.doc, incoming, info)).toMatchObject({ added: 0, updated: 0 });
  });

  it('a versão mais nova fica no arquivo; a cópia no documento mostra a do .fig', () => {
    const lib = mergeFigmaLibrary(null, incoming, info).doc;
    const older = { ...incoming, components: [{ ...incoming.components[0], meta: { figmaVersion: '2:0' }, name: 'Botão velho' } as ContainerNode] };
    const kept = mergeFigmaLibrary(lib, older, info);
    expect(kept.updated).toBe(0);
    expect(publishedComponents(kept.doc)[0].name).toBe('Botão');
    const newer = { ...incoming, components: [{ ...incoming.components[0], meta: { figmaVersion: '9:0' }, name: 'Botão novo' } as ContainerNode] };
    expect(publishedComponents(mergeFigmaLibrary(lib, newer, info).doc)[0].name).toBe('Botão novo');
    // o documento importado com a versão antiga: a cópia guardada é a dele e o hash não bate (aviso de atualização)
    const linked = linkFigmaLibrary(lib, older, info, 'C:/libs/UI Kit.zal');
    expect(linked.components[0].name).toBe('Botão velho');
    expect(linked.hash).not.toBe(buildLibrary(lib, 'C:/libs/UI Kit.zal').hash);
    // mesma versão: hash igual (sem aviso falso)
    expect(linkFigmaLibrary(lib, incoming, info, 'x').hash).toBe(buildLibrary(lib, 'x').hash);
  });

  it('nome provisório troca pelo de verdade, nome dado à mão fica', () => {
    const provisional = { ...info, name: 'Biblioteca do Figma aaaa11', named: false };
    const doc = mergeFigmaLibrary(null, incoming, provisional).doc;
    expect(doc.name).toBe('Biblioteca do Figma aaaa11');
    expect(mergeFigmaLibrary(doc, incoming, info).doc.name).toBe('UI Kit');
    const renamed: ZalDocument = { ...doc, name: 'Meu kit' };
    expect(mergeFigmaLibrary(renamed, incoming, info).doc.name).toBe('Meu kit');
  });
});

describe('instâncias e constraints', () => {
  const rect = (id: string, extra: Partial<SceneNode> = {}) => ({ id, type: 'rect', name: id, x: 0, y: 0, width: 10, height: 10, ...extra }) as SceneNode;

  it('override de fora não apaga o texto trocado dentro do componente', () => {
    const a = { id: 'A', type: 'component', name: 'A', x: 0, y: 0, width: 50, height: 20, children: [{ id: 't', type: 'text', name: 't', x: 0, y: 0, width: 50, height: 20, text: 'padrão', style: { family: 'Inter', weight: 400, size: 12 }, autoResize: 'none' }] } as ContainerNode;
    const b = { id: 'B', type: 'component', name: 'B', x: 0, y: 0, width: 50, height: 20, children: [{ id: 'iA', type: 'instance', name: 'iA', x: 0, y: 0, width: 50, height: 20, componentId: 'A', overrides: { t: { text: 'Produtos' } } }] } as ContainerNode;
    const inst = { id: 'x', type: 'instance', name: 'x', x: 0, y: 0, width: 50, height: 20, componentId: 'B', overrides: { 'iA/t': { fills: [{ type: 'solid', color: '#ff0000' }] } } } as InstanceNode;
    const finder = componentFinder({ libraries: [] } as unknown as ZalDocument, () => [a, b]);
    const t = (resolveInstance(inst, finder)!.children[0] as ContainerNode).children[0] as TextNode;
    expect(t.text).toBe('Produtos');
    expect(t.fills).toEqual([{ type: 'solid', color: '#ff0000' }]);
  });

  it('filhos de grupos seguem as constraints em relação ao frame; linhas retas acompanham', () => {
    const logo = {
      id: 'L', type: 'component', name: 'logo', x: 0, y: 0, width: 100, height: 50,
      children: [
        { id: 'G', type: 'group', name: 'G', x: 0, y: 0, width: 100, height: 50, constraints: { horizontal: 'scale', vertical: 'top' }, children: [rect('R', { x: 50, y: 0, width: 50, height: 50, constraints: { horizontal: 'scale', vertical: 'scale' } })] },
        { id: 'P', type: 'path', name: 'linha', x: 0, y: 0, width: 100, height: 0, d: 'M0 0 L100 0', constraints: { horizontal: 'scale', vertical: 'scale' } },
      ],
    } as ContainerNode;
    const inst = { id: 'i', type: 'instance', name: 'i', x: 0, y: 0, width: 50, height: 25, componentId: 'L' } as InstanceNode;
    const r = resolveInstance(inst, componentFinder({ libraries: [] } as unknown as ZalDocument, () => [logo]))!;
    const grp = r.children[0] as ContainerNode;
    expect([grp.x + grp.children[0].x, grp.width, grp.height]).toEqual([25, 25, 25]);
    expect((r.children[1] as PathNode).d).toBe('M0 0 L50 0');
  });
});
