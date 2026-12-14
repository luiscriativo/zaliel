// Links do visualizador: tudo vai depois do "#", então funciona em qualquer servidor de arquivos
// (o servidor nunca vê essa parte) e o endereço continua o mesmo da pasta publicada.
//   …/zaliel/#arquivo=loja-exemplo&pagina=<id>&tela=<id>&camada=<id>
// Com &funcionalidade=<id>, abre mostrando só as telas e os componentes daquela funcionalidade.

export interface LinkState {
  arquivo?: string;
  pagina?: string;
  tela?: string;
  camada?: string;
  funcionalidade?: string;
}

const KEYS: (keyof LinkState)[] = ['arquivo', 'pagina', 'tela', 'camada', 'funcionalidade'];

export function readLink(hash = location.hash): LinkState {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const out: LinkState = {};
  for (const k of KEYS) {
    const v = q.get(k);
    if (v) out[k] = v;
  }
  return out;
}

export function hashFor(s: LinkState): string {
  const q = new URLSearchParams();
  for (const k of KEYS) if (s[k]) q.set(k, s[k]!);
  return `#${q.toString()}`;
}

/** Endereço completo (o da página atual, sem o "#" antigo). */
export function linkFor(s: LinkState): string {
  return `${location.origin}${location.pathname}${location.search}${hashFor(s)}`;
}

/** Atualiza a barra de endereço sem criar um passo no "voltar" do navegador. */
export function writeLink(s: LinkState): void {
  const h = hashFor(s);
  if (h !== location.hash) history.replaceState(null, '', h);
}

/**
 * Copia um texto. Em endereços http da rede interna o navegador não libera a área de
 * transferência moderna (só em https/localhost), então cai para o jeito antigo.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (window.isSecureContext && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* tenta o jeito antigo */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  const prev = document.activeElement as HTMLElement | null;
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  prev?.focus?.();
  return ok;
}
