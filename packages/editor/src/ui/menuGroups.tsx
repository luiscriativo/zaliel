// Submenus compartilhados pelo menu Objeto (barra de cima) e pelo botão direito numa camada:
// o mesmo grupo, com o mesmo nome e na mesma ordem, nos dois lugares.
import { AlignHorizontalJustifyCenter, ArrowUpDown, Component, FlipHorizontal2, Spline } from 'lucide-react';
import type { MenuEntry } from './Menu';

export const SUB_COMPONENT: MenuEntry = { label: 'Componente', icon: <Component size={14} />, submenu: ['obj.component', 'obj.variants', 'obj.addVariant', 'obj.slot', '-', 'obj.detach', 'obj.main'] };
export const SUB_SHAPE: MenuEntry = { label: 'Forma e vetor', icon: <Spline size={14} />, submenu: ['obj.union', 'obj.subtract', 'obj.intersect', 'obj.exclude', '-', 'obj.flatten', 'obj.editPoints', 'obj.textOnPath', '-', 'obj.mask'] };
export const SUB_ORDER: MenuEntry = { label: 'Ordem', icon: <ArrowUpDown size={14} />, submenu: ['obj.front', 'obj.forward', 'obj.backward', 'obj.back'] };
export const SUB_ALIGN: MenuEntry = { label: 'Alinhar', icon: <AlignHorizontalJustifyCenter size={14} />, submenu: ['obj.alignLeft', 'obj.alignH', 'obj.alignRight', '-', 'obj.alignTop', 'obj.alignV', 'obj.alignBottom'] };
export const SUB_FLIP: MenuEntry = { label: 'Espelhar', icon: <FlipHorizontal2 size={14} />, submenu: ['obj.flipH', 'obj.flipV'] };
