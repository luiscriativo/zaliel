import { describe, expect, it } from 'vitest';
import { createNode, featureHealth } from '@zaliel/core';
import { Editor } from '../src/editor';
import type { Platform } from '../src/platform';
import { createAutomation } from '../src/automation';

function editor(): Editor {
  const platform = new Proxy({}, { get: () => () => Promise.resolve(undefined) }) as unknown as Platform;
  const ed = new Editor(platform);
  ed.home = false;
  ed.strict = true;
  return ed;
}

function screens(ed: Editor) {
  const botao = createNode('rect', { x: 10, y: 10, width: 20, height: 20 }, { name: 'Botão' });
  const lista = createNode('frame', { x: 0, y: 0, width: 100, height: 100 }, { name: 'Lista', children: [botao] });
  const modal = createNode('frame', { x: 200, y: 0, width: 50, height: 50 }, { name: 'Modal' });
  const solto = createNode('rect', { x: 0, y: 300, width: 10, height: 10 }, { name: 'Solto' });
  ed.run('Telas', [
    { op: 'insert', parent: ed.pageId, index: 0, node: lista },
    { op: 'insert', parent: ed.pageId, index: 1, node: modal },
    { op: 'insert', parent: ed.pageId, index: 2, node: solto },
  ]);
  return { lista, modal, botao, solto };
}

describe('funcionalidades no editor', () => {
  it('uma camada de dentro vale pela tela; forma solta não entra', () => {
    const ed = editor();
    const { lista, modal, botao, solto } = screens(ed);
    expect(ed.featureTargets([botao.id, modal.id, solto.id, lista.id])).toEqual([lista.id, modal.id]);
  });

  it('cria, marca, desmarca, troca a cor e apaga; tudo desfaz', () => {
    const ed = editor();
    const { lista, modal } = screens(ed);
    const id = ed.addFeature('Reprocessar', [lista.id])!;
    expect(ed.features).toMatchObject([{ id, name: 'Reprocessar', nodes: [lista.id] }]);
    expect(ed.leftTab).toBe('features');

    ed.toggleFeature(id, [lista.id, modal.id]); // falta o modal: entra
    expect(ed.features[0].nodes).toEqual([lista.id, modal.id]);
    ed.toggleFeature(id, [lista.id, modal.id]); // todas já estão: saem
    expect(ed.features[0].nodes).toEqual([]);
    ed.undo();
    expect(ed.features[0].nodes).toEqual([lista.id, modal.id]);

    ed.setFeatureColor(id, '#112233');
    ed.renameFeature(id, '  Reprocessar com Material Status ');
    expect(ed.features[0]).toMatchObject({ color: '#112233', name: 'Reprocessar com Material Status' });

    ed.focusFeature(id);
    expect(ed.focusedFeature?.id).toBe(id);
    // em andamento não pode ser apagada: precisa arquivar antes
    expect(ed.deleteFeature(id)).toBe(false);
    ed.archiveFeature(id);
    expect(ed.deleteFeature(id)).toBe(true);
    expect(ed.features).toEqual([]);
    expect(ed.featureFocus).toBeNull();
    ed.undo();
    expect(ed.features).toHaveLength(1);
  });

  it('entregar guarda as telas, avisa quando mudam e aceitar a mudança limpa o aviso', () => {
    const ed = editor();
    const { lista, modal } = screens(ed);
    const id = ed.addFeature('A', [lista.id, modal.id])!;
    expect(ed.activeFeatures).toHaveLength(1);
    ed.deliverFeature(id);
    const f = () => ed.features[0];
    expect(f().status).toBe('delivered');
    expect(ed.activeFeatures).toHaveLength(0);
    expect(featureHealth(ed.doc, f()).changed).toEqual([]);
    ed.setProp([modal.id], 'width', 80);
    expect(featureHealth(ed.doc, f()).changed).toEqual([modal.id]);
    ed.acceptFeatureChange(id, modal.id);
    expect(featureHealth(ed.doc, f()).changed).toEqual([]);
    // apagar a tela: a funcionalidade lembra o nome
    ed.run('Apagar', [{ op: 'remove', id: lista.id }]);
    expect(featureHealth(ed.doc, f()).missing).toEqual([{ id: lista.id, name: 'Lista' }]);
    // reabrir volta para em andamento e esquece as impressões da entrega
    ed.reopenFeature(id);
    expect(f().status).toBeUndefined();
    expect(f().items?.[modal.id]?.hash).toBeUndefined();
  });

  it('apaga várias arquivadas de uma vez e ignora as que não estão arquivadas', () => {
    const ed = editor();
    screens(ed);
    const a = ed.addFeature('A')!, b = ed.addFeature('B')!, c = ed.addFeature('C')!;
    ed.archiveFeature(a);
    ed.archiveFeature(b);
    expect(ed.deleteFeatures([a, b, c])).toBe(2);
    expect(ed.features.map((f) => f.name)).toEqual(['C']);
  });

  it('cada funcionalidade nova ganha um nome e uma cor diferentes', () => {
    const ed = editor();
    screens(ed);
    ed.addFeature();
    ed.addFeature();
    expect(ed.features.map((f) => f.name)).toEqual(['Funcionalidade 1', 'Funcionalidade 2']);
    expect(ed.features[0].color).not.toBe(ed.features[1].color);
  });

  it('o foco vai para a página que tem as telas da funcionalidade', () => {
    const ed = editor();
    const { lista } = screens(ed);
    const first = ed.pageId;
    const id = ed.addFeature('A', [lista.id])!;
    ed.addPage();
    expect(ed.pageId).not.toBe(first);
    ed.focusFeature(id);
    expect(ed.pageId).toBe(first);
    ed.focusFeature(id); // de novo: tira o foco
    expect(ed.featureFocus).toBeNull();
  });

  it('automação: cria, lista, marca pelo nome e apaga', async () => {
    const ed = editor();
    const { lista, modal, botao } = screens(ed);
    const auto = createAutomation(ed);
    const raw = async (args: Record<string, unknown>) => (await auto.handle({ kind: 'call', name: 'features', args })) as { content: { text: string }[]; isError?: boolean };
    const call = async (args: Record<string, unknown>) => {
      const r = await raw(args);
      expect(r.isError, r.content[0].text).toBeFalsy();
      return JSON.parse(r.content[0].text);
    };
    const made = await call({ action: 'create', name: 'Reprocessar', color: '#7F77DD', nodes: [botao.id] });
    expect(made).toMatchObject({ name: 'Reprocessar', color: '#7f77dd', screens: 1, components: 0 });
    expect(made.items.map((i: { id: string }) => i.id)).toEqual([lista.id]);

    await call({ action: 'add', id: 'reprocessar', nodes: [modal.id] });
    expect((await call({ action: 'list' }))[0].screens).toBe(2);
    await call({ action: 'remove', id: made.id, nodes: [lista.id] });
    expect(ed.features[0].nodes).toEqual([modal.id]);

    await call({ action: 'focus', id: made.id });
    expect(ed.featureFocus).toBe(made.id);
    await call({ action: 'focus' });
    expect(ed.featureFocus).toBeNull();

    // apagar só depois de arquivar
    expect((await raw({ action: 'delete', id: made.id })).isError).toBe(true);
    await call({ action: 'update', id: made.id, code: 'PM-7' });
    expect((await call({ action: 'list', query: 'pm-7' }))).toHaveLength(1);
    await call({ action: 'deliver', id: 'PM-7' });
    expect((await call({ action: 'list', status: 'active' }))).toHaveLength(0);
    expect((await raw({ action: 'add', id: made.id, nodes: [lista.id] })).isError).toBe(true);
    await call({ action: 'archive', id: made.id });
    await call({ action: 'delete', id: made.id });
    expect(ed.features).toEqual([]);
    expect((await raw({ action: 'add', id: 'nada', nodes: [] })).isError).toBe(true);
  });
});
