// Remonta o arquivo .zal a partir do que foi publicado: o documento vem sem as imagens
// (cada uma num arquivo de `imagens/`), então elas voltam para dentro em base64.
// O resultado abre no Zaliel como qualquer outro arquivo.

type Json = Record<string, unknown>;
type Asset = { mime?: string; data?: string; src?: string; [k: string]: unknown };

export function toBase64(buf: Uint8Array): string {
  let s = '';
  for (let k = 0; k < buf.length; k += 0x8000) s += String.fromCharCode(...buf.subarray(k, k + 0x8000));
  return btoa(s);
}

/**
 * `json`: o texto publicado (arquivos/<id>.json). `image`: devolve o base64 de um `src`
 * (ex.: "imagens/abc.png"). Imagens que não chegarem ficam de fora (a camada aparece sem a imagem).
 */
export async function rebuildZal(json: string, image: (src: string) => Promise<string | null>): Promise<{ text: string; missing: number }> {
  const doc = JSON.parse(json) as Json;
  let missing = 0;
  const cache = new Map<string, Promise<string | null>>();
  const fill = async (assets: unknown): Promise<void> => {
    if (!assets || typeof assets !== 'object') return;
    const list = assets as Record<string, Asset>;
    await Promise.all(
      Object.entries(list).map(async ([key, a]) => {
        if (!a?.src) return;
        let p = cache.get(a.src);
        if (!p) cache.set(a.src, (p = image(a.src).catch(() => null)));
        const data = a.data || (await p);
        if (!data) {
          missing++;
          delete list[key];
          return;
        }
        const { src: _s, ...rest } = a;
        list[key] = { ...rest, data };
      }),
    );
  };
  await fill(doc.assets);
  for (const lib of Array.isArray(doc.libraries) ? (doc.libraries as Json[]) : []) await fill(lib.assets);
  return { text: JSON.stringify(doc, null, 2), missing };
}
