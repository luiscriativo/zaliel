import { describe, expect, it } from 'vitest';
import { applyOp, convertMessage, DocIndex, fontUsage, issuesFromImport, parse, replaceFontOps, serialize, type InstanceNode, type TextNode, type ZalDocument } from '@zaliel/core';

const g = (s: number, l: number) => ({ sessionID: s, localID: l });
const at = (x: number, y: number) => ({ m00: 1, m01: 0, m02: x, m10: 0, m11: 1, m12: y });

describe('pendências da importação', () => {
  const msg = {
    nodeChanges: [
      { guid: g(0, 0), type: 'DOCUMENT', name: 'Documento' },
      { guid: g(0, 1), parentIndex: { guid: g(0, 0), position: '!' }, type: 'CANVAS', name: 'Telas' },
      { guid: g(2, 1), parentIndex: { guid: g(0, 1), position: '!' }, type: 'RECTANGLE', name: 'Botão', size: { x: 10, y: 10 }, transform: at(0, 0), prototypeInteractions: [{ event: { interactionType: 'ON_KEY_DOWN' }, actions: [] }] },
      { guid: g(2, 2), parentIndex: { guid: g(0, 1), position: '"' }, type: 'RECTANGLE', name: 'Outro', size: { x: 10, y: 10 }, transform: at(20, 0), prototypeInteractions: [{ event: { interactionType: 'ON_KEY_DOWN' }, actions: [] }] },
    ],
  };
  const { report } = convertMessage(msg, {}, 'A');

  it('cada aviso guarda as camadas onde aconteceu', () => {
    expect(report.details).toEqual([{ text: 'Interações de teclado e controle ficaram de fora', count: 2, nodes: ['2:1', '2:2'] }]);
  });

  it('vira pendências do arquivo (fontes que faltam e avisos) e fica gravada no .zal', () => {
    const issues = issuesFromImport(report, ['Roboto'], 'Arquivo.fig', (id) => id !== '2:2');
    expect(issues.map((i) => [i.kind, i.family ?? i.title, i.nodes, i.count])).toEqual([
      ['font', 'Roboto', undefined, undefined],
      ['import', 'Interações de teclado e controle ficaram de fora', ['2:1'], 2],
    ]);
    const { doc } = convertMessage(msg, {}, 'A');
    doc.issues = issues;
    expect(parse(serialize(doc)).issues).toHaveLength(2);
  });
});

describe('trocar fonte', () => {
  const doc = {
    format: 'zaliel', version: 1, id: 'd', name: 'd', variables: [], libraries: [], assets: {},
    styles: [{ id: 's', name: 'Título', type: 'text', text: { family: 'Roboto', weight: 700, size: 20 } }],
    pages: [{
      id: 'p', name: 'P', background: '#ffffff', children: [
        { id: 't1', type: 'text', name: 't1', x: 0, y: 0, width: 10, height: 10, text: 'Olá mundo', style: { family: 'Roboto', weight: 400, size: 12 }, autoResize: 'none', runs: [{ start: 0, end: 3, family: 'Roboto', weight: 700 }] },
        { id: 't2', type: 'text', name: 't2', x: 0, y: 0, width: 10, height: 10, text: 'x', style: { family: 'Inter', weight: 400, size: 12 }, autoResize: 'none' },
        { id: 'i', type: 'instance', name: 'i', x: 0, y: 0, width: 10, height: 10, componentId: 'c', overrides: { t: { text: 'a', style: { family: 'Roboto' } }, u: { visible: false } } },
      ],
    }],
  } as unknown as ZalDocument;

  it('troca em textos, trechos, overrides e estilos', () => {
    expect(fontUsage(doc, 'Roboto')).toBe(2);
    const index = new DocIndex(doc);
    for (const op of replaceFontOps(doc, 'Roboto', 'Arial')) applyOp(doc, index, op);
    const [t1, t2, inst] = doc.pages[0].children as [TextNode, TextNode, InstanceNode];
    expect(t1.style.family).toBe('Arial');
    expect(t1.runs?.[0].family).toBe('Arial');
    expect(t2.style.family).toBe('Inter');
    expect(inst.overrides).toEqual({ t: { text: 'a', style: { family: 'Arial' } }, u: { visible: false } });
    expect(doc.styles?.[0]).toMatchObject({ text: { family: 'Arial' } });
    expect(fontUsage(doc, 'Roboto')).toBe(0);
  });
});
