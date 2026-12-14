import { describe, expect, it } from 'vitest';
import { createDocument, createNode, serialize, parse, featureGroups, featureCounts, featuresOf, nextFeatureColor, canBeInFeature, contentHash, featureHashes, featureHealth, matchFeature, FEATURE_COLORS, Model, type DocFeature } from '../src';

function sample() {
  const doc = createDocument('App de tarefas');
  const lista = createNode('frame', { x: 0, y: 0, width: 100, height: 100 }, { name: 'Lista' });
  const modal = createNode('frame', { x: 200, y: 0, width: 50, height: 50 }, { name: 'Modal' });
  const botao = createNode('component', { x: 0, y: 200, width: 40, height: 20 }, { name: 'Botão' });
  const solto = createNode('rect', { x: 0, y: 300, width: 10, height: 10 });
  doc.pages[0].children.push(lista, modal, botao, solto);
  return { doc, lista, modal, botao, solto };
}

describe('funcionalidades', () => {
  it('ficam gravadas no arquivo e voltam iguais', () => {
    const { doc, lista, botao } = sample();
    doc.features = [{ id: 'f1', name: 'Filtros', color: '#7f77dd', nodes: [lista.id, botao.id], createdAt: 1 }];
    const back = parse(serialize(doc));
    expect(back.features).toEqual(doc.features);
    // sem funcionalidades, a chave nem aparece no arquivo
    doc.features = [];
    expect(serialize(doc)).not.toContain('"features"');
  });

  it('recusa cor inválida', () => {
    const { doc } = sample();
    doc.features = [{ id: 'f1', name: 'X', color: 'azul', nodes: [] }];
    expect(() => parse(serialize(doc))).toThrow();
  });

  it('agrupa por página, telas antes dos componentes, e ignora o que não existe mais', () => {
    const { doc, lista, modal, botao } = sample();
    const f: DocFeature = { id: 'f1', name: 'X', color: '#7f77dd', nodes: [botao.id, 'apagada', modal.id, lista.id] };
    const groups = featureGroups(doc, f);
    expect(groups).toHaveLength(1);
    expect(groups[0].screens.map((n) => n.name)).toEqual(['Lista', 'Modal']);
    expect(groups[0].components.map((n) => n.name)).toEqual(['Botão']);
    expect(featureCounts(doc, f)).toEqual({ screens: 2, components: 1 });
  });

  it('páginas com telas vêm antes das que só têm componentes', () => {
    const { doc, lista, botao } = sample();
    // a página de componentes fica antes da de telas no arquivo
    const comps = { id: 'pc', name: 'Componentes', background: '#ffffff', children: [doc.pages[0].children.splice(2, 1)[0]] };
    doc.pages.unshift(comps);
    const groups = featureGroups(doc, { nodes: [botao.id, lista.id] });
    expect(groups.map((g) => g.page.name)).toEqual([doc.pages[1].name, 'Componentes']);
  });

  it('uma tela pode estar em várias', () => {
    const { doc, lista, modal } = sample();
    doc.features = [
      { id: 'a', name: 'A', color: '#7f77dd', nodes: [lista.id] },
      { id: 'b', name: 'B', color: '#1d9e75', nodes: [lista.id, modal.id] },
    ];
    expect(featuresOf(doc, lista.id).map((f) => f.id)).toEqual(['a', 'b']);
    expect(featuresOf(doc, modal.id).map((f) => f.id)).toEqual(['b']);
  });

  it('só telas, componentes e conjuntos do topo da página podem ser marcados', () => {
    const { lista, botao, solto } = sample();
    expect(canBeInFeature(lista, true)).toBe(true);
    expect(canBeInFeature(botao, true)).toBe(true);
    expect(canBeInFeature(solto, true)).toBe(false);
    expect(canBeInFeature(lista, false)).toBe(false);
  });

  it('a cor nova é a primeira que ainda não está em uso', () => {
    expect(nextFeatureColor([])).toBe(FEATURE_COLORS[0]);
    expect(nextFeatureColor([{ id: 'a', name: 'A', color: FEATURE_COLORS[0].toUpperCase(), nodes: [] }])).toBe(FEATURE_COLORS[1]);
  });

  it('a impressão digital ignora mover a tela, mas muda com o conteúdo, e não depende da ordem das chaves', () => {
    const { lista } = sample();
    const h = contentHash(lista);
    expect(contentHash({ ...lista, x: 999, y: -5 })).toBe(h);
    const reordered = Object.fromEntries(Object.entries(lista).reverse()) as typeof lista;
    expect(contentHash(reordered)).toBe(h);
    expect(contentHash({ ...lista, name: 'Lista nova' })).not.toBe(h);
    expect(contentHash({ ...lista, width: 101 })).not.toBe(h);
  });

  it('avisa as telas apagadas (com o nome que tinham) e as que mudaram depois da entrega', () => {
    const { doc, lista, modal } = sample();
    const f: DocFeature = { id: 'a', name: 'A', color: '#7f77dd', nodes: [lista.id, modal.id, 'sumiu'], status: 'delivered', items: { sumiu: { name: 'Tela antiga' } } };
    f.items = { ...featureHashes(doc, f), sumiu: { name: 'Tela antiga' } };
    expect(featureHealth(doc, f)).toEqual({ missing: [{ id: 'sumiu', name: 'Tela antiga' }], changed: [] });
    lista.width = 140;
    modal.x = 500; // só mover não conta
    expect(featureHealth(doc, f).changed).toEqual([lista.id]);
    // em andamento, mudar é o trabalho normal: não avisa
    expect(featureHealth(doc, { ...f, status: 'active' }).changed).toEqual([]);
  });

  it('a busca acha pelo nome ou pelo código, sem acento nem maiúscula', () => {
    const f = { name: 'Revisão da lista', code: 'APP-123' };
    expect(matchFeature(f, 'REVISAO')).toBe(true);
    expect(matchFeature(f, '123')).toBe(true);
    expect(matchFeature(f, 'produtos')).toBe(false);
    expect(matchFeature(f, '  ')).toBe(true);
  });

  it('status e código ficam no arquivo; status inválido é recusado', () => {
    const { doc, lista } = sample();
    doc.features = [{ id: 'a', name: 'A', color: '#7f77dd', nodes: [lista.id], status: 'archived', code: '42', archivedAt: 5 }];
    expect(parse(serialize(doc)).features).toEqual(doc.features);
    (doc.features[0] as { status: string }).status = 'apagada';
    expect(() => parse(serialize(doc))).toThrow();
  });

  it('é uma operação do documento: dá para desfazer', () => {
    const { doc, lista } = sample();
    const model = new Model(doc);
    model.transact('Nova funcionalidade', [{ op: 'doc', key: 'features', value: [{ id: 'a', name: 'A', color: '#7f77dd', nodes: [lista.id] }] }]);
    expect(model.doc.features).toHaveLength(1);
    model.undo();
    expect(model.doc.features).toBeUndefined();
  });
});
