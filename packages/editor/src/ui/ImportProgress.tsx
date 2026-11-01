// Janela de andamento da importação: etapas, tempo decorrido e cancelar (enquanto nada foi gravado).
import { useEffect, useState } from 'react';
import { Check, Loader2, FileInput } from 'lucide-react';
import { IMPORT_STAGES, type ImportStage } from '@zaliel/core';
import { useEditor } from './hooks';

const LABELS: Record<ImportStage, string> = {
  read: 'Lendo o arquivo',
  decode: 'Decodificando o conteúdo',
  convert: 'Convertendo páginas e camadas',
  libraries: 'Gravando as bibliotecas',
  open: 'Abrindo o documento',
};

// peso de cada etapa na barra (converter é a parte mais longa)
const WEIGHTS: Record<ImportStage, number> = { read: 0.15, decode: 0.15, convert: 0.5, libraries: 0.1, open: 0.1 };

export function ImportProgress() {
  const ed = useEditor('ui');
  const job = ed.importing;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!job) return;
    const t = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(t);
  }, [job]);
  // Esc cancela (quando ainda dá)
  useEffect(() => {
    if (!job) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      void ed.cancelImport();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [ed, job]);
  if (!job) return null;

  const current = IMPORT_STAGES.indexOf(job.stage);
  const within = job.total ? Math.min(1, (job.done ?? 0) / job.total) : 0;
  const ratio = IMPORT_STAGES.slice(0, current).reduce((s, k) => s + WEIGHTS[k], 0) + WEIGHTS[job.stage] * within;
  const seconds = Math.max(0, Math.floor((now - job.startedAt) / 1000));
  const elapsed = seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${String(seconds % 60).padStart(2, '0')} s`;
  const cancelable = ed.importCancelable;

  return (
    <div className="backdrop import-backdrop">
      <div className="dialog import-progress" role="dialog" aria-label="Importando arquivo" aria-busy="true">
        <header>
          <h2><FileInput size={18} /> Importando</h2>
          <span className="muted">{elapsed}</span>
        </header>
        <div className="body">
          <p className="import-name" title={job.name}>{job.name || 'Arquivo'}</p>
          <div className="import-bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ratio * 100)}>
            <span style={{ width: `${Math.max(3, ratio * 100)}%` }} />
          </div>
          <ol className="import-stages">
            {IMPORT_STAGES.map((s, i) => (
              <li key={s} className={i < current ? 'done' : i === current ? 'active' : ''}>
                {i < current ? <Check size={13} /> : i === current ? <Loader2 size={13} className="spin" /> : <span className="dot" />}
                <span className="label">{LABELS[s]}</span>
                {i === current && (job.detail || job.total) && (
                  <span className="detail">
                    {job.total && s === 'convert' ? `${Math.min((job.done ?? 0) + 1, job.total)} de ${job.total} · ` : ''}
                    {job.detail}
                  </span>
                )}
              </li>
            ))}
          </ol>
        </div>
        <footer>
          <span className="muted grow">
            {job.canceling ? 'Cancelando…' : cancelable ? 'Nada foi gravado ainda: cancelar não deixa sobras.' : 'Finalizando: não dá mais para cancelar.'}
          </span>
          <button className="btn" disabled={!cancelable} onClick={() => void ed.cancelImport()}>
            Cancelar
          </button>
        </footer>
      </div>
    </div>
  );
}
