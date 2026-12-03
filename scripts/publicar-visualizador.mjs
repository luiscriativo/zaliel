// Publica arquivos .zal no visualizador web, sem abrir o app (o mesmo código do
// Arquivo → Publicar para o visualizador…).
//
//   npm run publicar -- <pasta-de-destino> <arquivo.zal> [mais arquivos .zal] [opções]
//
// Opções:
//   --titulo "Loja Exemplo"                 título do projeto no visualizador
//   --endereco http://servidor/zaliel/   endereço publicado (para o app montar links)
//   --id loja-exemplo                   id do arquivo nos links (só com um arquivo)
//   --paginas "Telas,Componentes"    nomes (ou ids) das páginas publicadas (padrão: todas)
//
// O visualizador precisa estar gerado: `npm run build:viewer`.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publish } from '../apps/desktop/src/main/publish.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opts = {};
const files = [];
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) opts[a.slice(2)] = args[++i] ?? '';
  else files.push(a);
}
const [folder, ...docs] = files;
if (!folder || !docs.length) {
  console.log('Uso: npm run publicar -- <pasta-de-destino> <arquivo.zal> [mais .zal] [--titulo X] [--endereco URL] [--id Y] [--paginas "A,B"]');
  process.exit(1);
}

for (const file of docs) {
  const text = await readFile(file, 'utf8');
  let pages = null;
  if (opts.paginas) {
    const wanted = opts.paginas.split(',').map((s) => s.trim().toLowerCase());
    const doc = JSON.parse(text);
    pages = doc.pages.filter((p) => wanted.includes(p.id.toLowerCase()) || wanted.includes(String(p.name).trim().toLowerCase())).map((p) => p.id);
  }
  const t0 = Date.now();
  const r = await publish({
    folder,
    viewerDir: path.join(root, 'apps/viewer/dist'),
    docText: text,
    // o id (que vai nos links) sai do nome do arquivo, que muda menos que o nome do documento
    id: (docs.length === 1 && opts.id) || path.basename(file, path.extname(file)),
    title: opts.titulo,
    url: opts.endereco,
    pages,
  });
  console.log(`✓ ${r.name} → ${path.join(r.folder, 'arquivos', `${r.id}.json`)}`);
  console.log(`  ${r.pages} página(s), ${r.screens} tela(s), ${r.images} imagem(ns), ${(r.bytes / 1024 / 1024).toFixed(1)} MB de documento, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (r.fonts.length) console.log(`  fontes junto: ${r.fonts.join(', ')}`);
  if (r.missingFonts.length) console.log(`  ⚠ fontes que não estão neste computador (vão aparecer com a Inter): ${r.missingFonts.join(', ')}`);
}
