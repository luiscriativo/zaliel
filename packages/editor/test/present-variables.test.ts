import { describe, expect, it } from 'vitest';
import { createNode, type ContainerNode, type Interaction, type TextNode, type VariableCollection } from '@zaliel/core';
import { Editor } from '../src/editor';
import type { Platform } from '../src/platform';

function editor(): Editor {
  const platform = new Proxy({}, { get: () => () => Promise.resolve(undefined) }) as unknown as Platform;
  const ed = new Editor(platform);
  ed.home = false;
  ed.strict = true;
  return ed;
}

const vars: VariableCollection = {
  id: 'c', name: 'Estado', defaultMode: 'claro', modes: [{ id: 'claro', name: 'Claro' }, { id: 'escuro', name: 'Escuro' }],
  variables: [
    { id: 'aberto', name: 'aberto', type: 'boolean', values: { claro: false, escuro: true } },
    { id: 'etapa', name: 'etapa', type: 'number', values: { claro: 1, escuro: 1 } },
    { id: 'titulo', name: 'título', type: 'string', values: { claro: 'Início', escuro: 'Início' } },
  ],
};

/** Uma tela com um painel que aparece quando "aberto" é verdadeiro e um título ligado a "título". */
function setup() {
  const ed = editor();
  ed.run('Variáveis', [{ op: 'doc', key: 'variables', value: [vars] }]);
  const painel = createNode('rect', { x: 0, y: 0, width: 50, height: 50 }, { name: 'Painel', visible: false, bindings: { visible: 'aberto' } });
  const titulo = createNode('text', { x: 0, y: 60, width: 100, height: 20 }, { name: 'Título', text: 'x', bindings: { text: 'titulo' } }) as TextNode;
  const tela = createNode('frame', { x: 0, y: 0, width: 300, height: 300 }, { name: 'Tela', children: [painel, titulo] }) as ContainerNode;
  ed.insert(tela);
  ed.present();
  const shown = () => ed.presentView().bind(ed.model.index.get(tela.id)!) as ContainerNode;
  return { ed, shown };
}

describe('variáveis na apresentação', () => {
  it('começam com os valores do modo atual, mudam com set-variable e somem ao sair', () => {
    const { ed, shown } = setup();
    expect(shown().children[0].visible).toBe(false);
    ed.presentAct({ trigger: 'click', action: 'set-variable', variable: 'aberto', value: { op: 'not', args: [{ variable: 'aberto' }] } });
    ed.presentAct({ trigger: 'click', action: 'set-variable', variable: 'etapa', value: { op: 'add', args: [{ variable: 'etapa' }, { value: 2 }] } });
    ed.presentAct({ trigger: 'click', action: 'set-variable', variable: 'titulo', value: { op: 'add', args: [{ value: 'Etapa ' }, { variable: 'etapa' }] } });
    expect(ed.presenting?.vars).toEqual({ aberto: true, etapa: 3, titulo: 'Etapa 3' });
    expect(shown().children[0].visible).toBe(true);
    expect((shown().children[1] as TextNode).text).toBe('Etapa 3');
    // o arquivo não muda
    expect(ed.doc.variables[0].variables[1].values.claro).toBe(1);
    ed.stopPresenting();
    ed.present();
    expect(ed.presenting?.vars).toBeUndefined();
    expect(shown().children[0].visible).toBe(false);
  });

  it('o modo escolhido vale como ponto de partida', () => {
    const ed = editor();
    ed.run('Variáveis', [{ op: 'doc', key: 'variables', value: [vars] }]);
    ed.setMode('c', 'escuro');
    ed.insert(createNode('frame', { x: 0, y: 0, width: 100, height: 100 }, { name: 'Tela' }));
    ed.present();
    expect(ed.presentView().value('aberto')).toBe(true);
  });

  it('enquanto passa o mouse: ao sair, a variável volta', () => {
    const { ed } = setup();
    const undo = ed.presentAct({ trigger: 'hover', action: 'set-variable', variable: 'titulo', value: { value: 'Dica' } });
    expect(ed.presentView().value('titulo')).toBe('Dica');
    undo?.();
    expect(ed.presentView().value('titulo')).toBe('Início');
  });

  it('se… então… senão escolhe o ramo pela condição na hora', () => {
    const { ed } = setup();
    const it: Interaction = {
      trigger: 'click', action: 'conditional',
      condition: { op: 'and', args: [{ op: 'not', args: [{ variable: 'aberto' }] }, { op: 'less', args: [{ variable: 'etapa' }, { value: 3 }] }] },
      then: [{ action: 'set-variable', variable: 'aberto', value: { value: true } }, { action: 'set-variable', variable: 'titulo', value: { value: 'Aberto' } }],
      else: [{ action: 'set-variable', variable: 'titulo', value: { value: 'Já estava' } }],
    };
    ed.presentAct(it);
    expect(ed.presenting?.vars).toEqual({ aberto: true, titulo: 'Aberto' });
    ed.presentAct(it);
    expect(ed.presenting?.vars?.titulo).toBe('Já estava');
  });

  it('o valor entra no tipo da variável e navegar mantém as variáveis', () => {
    const { ed } = setup();
    ed.presentAct({ trigger: 'click', action: 'set-variable', variable: 'titulo', value: { value: 12.5 } });
    ed.presentAct({ trigger: 'click', action: 'set-variable', variable: 'etapa', value: { value: '7' } });
    expect(ed.presenting?.vars).toEqual({ titulo: '12.5', etapa: 7 });
    const outra = createNode('frame', { x: 400, y: 0, width: 100, height: 100 }, { name: 'Outra' });
    ed.insert(outra);
    ed.presentGo(outra.id);
    expect(ed.presenting?.screen).toBe(outra.id);
    expect(ed.presenting?.vars?.etapa).toBe(7);
  });
});
