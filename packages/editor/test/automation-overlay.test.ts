import { describe, expect, it } from 'vitest';
import { BuildContext, Converter, SpecError } from '../src/automation/spec';

const conv = new Converter({ id: (x: string) => x } as unknown as BuildContext);

describe('automação: posição da sobreposição', () => {
  it('aceita o nome da posição ou um ponto fixo {x, y} da tela', () => {
    expect(conv.interaction({ to: 'menu', action: 'overlay', position: 'top-right' }).overlay?.position).toBe('top-right');
    expect(conv.interaction({ to: 'menu', action: 'overlay', position: { x: 120, y: 80 } }).overlay?.position).toEqual({ x: 120, y: 80 });
    expect(conv.interaction({ to: 'menu', action: 'overlay' }).overlay?.position).toBe('center');
  });

  it('recusa posição que não existe', () => {
    expect(() => conv.interaction({ to: 'menu', action: 'overlay', position: 'meio' })).toThrow(SpecError);
    expect(() => conv.interaction({ to: 'menu', action: 'overlay', position: { x: 'a' } as never })).toThrow(SpecError);
  });
});
