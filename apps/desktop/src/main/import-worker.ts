// Thread de importação: lê e converte arquivos .fig fora da thread principal,
// para a janela não travar com arquivos grandes. Avisa cada etapa e devolve o documento já pronto.
import { parentPort, workerData } from 'node:worker_threads';
import path from 'node:path';
import { readForImport } from './importer';
import { saveFigmaLibraries } from './figma-libraries';
import { figToDocument, type ImportProgress } from '@zaliel/core';

const progress = (p: ImportProgress) => parentPort?.postMessage({ type: 'progress', ...p });

async function run(file: string, libraryFolder: string | undefined) {
  const name = path.basename(file, path.extname(file));
  progress({ stage: 'read', name });
  const payload = await readForImport(file);
  if (payload.kind !== 'fig') return { ok: true, payload };
  const result = figToDocument(payload, payload.name, progress);
  // bibliotecas do Figma: viram arquivos .zal que vão se completando a cada importação
  if (libraryFolder) {
    try {
      await saveFigmaLibraries(result, libraryFolder, progress);
    } catch (e) {
      result.report.warnings.unshift(`As bibliotecas ficaram só dentro deste arquivo (não deu para gravar em ${libraryFolder}: ${String((e as Error)?.message ?? e)})`);
    }
  }
  progress({ stage: 'open' });
  // texto compacto: um objeto enorme passa mais rápido entre processos como JSON
  return { ok: true, payload: { kind: 'converted', name: payload.name, json: JSON.stringify(result.doc), report: result.report } };
}

run(workerData.file as string, workerData.libraryFolder as string | undefined)
  .then((res) => parentPort?.postMessage(res))
  .catch((err) => parentPort?.postMessage({ ok: false, error: String((err as Error)?.message ?? err) }));
