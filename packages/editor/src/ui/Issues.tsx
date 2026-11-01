// Pendências do arquivo: fontes que faltam (trocar por outra) e o que a importação não trouxe
// igual (localizar as camadas, marcar como resolvido). Ficam gravadas no .zal.
import { useMemo, useState } from 'react';
import { Check, Crosshair, Type, TriangleAlert, Replace, X } from 'lucide-react';
import { fontUsage, type DocIssue } from '@zaliel/core';
import { useEditor } from './hooks';
import { IconBtn } from './controls';

export function IssuesPanel() {
  const ed = useEditor('doc', 'ui');
  const fonts = ed.issues.filter((i) => i.kind === 'font');
  const others = ed.issues.filter((i) => i.kind !== 'font');
  const close = () => {
    ed.leftTab = 'layers';
    ed.emit('ui');
  };
  const head = (
    <div className="issues-head">
      <span className="grow">Pendências{ed.issues.length ? ` (${ed.issues.length})` : ''}</span>
      <IconBtn icon={<X size={14} />} tip="Voltar para as camadas" onClick={close} />
    </div>
  );
  if (!ed.issues.length) {
    return (
      <div className="scroll">
        {head}
        <div className="empty-state">
          <div className="title">Nenhuma pendência</div>
          O que uma importação não trouxer igual (fontes que faltam, recursos sem equivalente) aparece aqui para você resolver quando quiser.
        </div>
      </div>
    );
  }
  return (
    <div className="scroll issues">
      {head}
      {fonts.length > 0 && (
        <section>
          <div className="section-title">Fontes</div>
          {fonts.map((i) => <FontIssue key={i.id} issue={i} />)}
        </section>
      )}
      {others.length > 0 && (
        <section>
          <div className="section-title">Da importação</div>
          {others.map((i) => <ImportIssue key={i.id} issue={i} />)}
        </section>
      )}
    </div>
  );
}

function Source({ issue, extra }: { issue: DocIssue; extra?: string }) {
  const text = [issue.source, extra].filter(Boolean).join(' · ');
  return text ? <div className="issue-source" title={text}>{text}</div> : null;
}

function FontIssue({ issue }: { issue: DocIssue }) {
  const ed = useEditor('doc', 'ui');
  const family = issue.family ?? '';
  const [to, setTo] = useState('');
  const installed = !!ed.host?.fonts.has(family);
  const rev = ed.version('doc');
  const used = useMemo(() => fontUsage(ed.doc, family), [ed, family, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const families = useMemo(() => (ed.host?.fonts.sortedFamilies() ?? []).map((f) => f.family), [ed.host]);
  const valid = families.includes(to) && to !== family;
  return (
    <div className="issue">
      <div className="issue-head">
        <Type size={13} className={installed ? 'ok' : 'warn'} />
        <span className="issue-title">{family}</span>
      </div>
      <Source issue={issue} extra={`${used} texto(s)`} />
      {installed ? (
        <div className="issue-note ok">Já está instalada: os textos aparecem com ela.</div>
      ) : (
        <div className="issue-note">Não está instalada: os textos aparecem com Inter. Instale a fonte ou troque por outra.</div>
      )}
      {!installed && (
        <div className="issue-replace">
          <label className="field text grow">
            <input list={`fonts-${issue.id}`} placeholder="Trocar por…" value={to} onChange={(e) => setTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && valid && ed.replaceFont(family, to)} />
          </label>
          <datalist id={`fonts-${issue.id}`}>{families.map((f) => <option key={f} value={f} />)}</datalist>
          <button className="btn small" disabled={!valid} title={valid ? `Trocar ${family} por ${to} em todo o arquivo` : 'Escolha uma fonte instalada'} onClick={() => ed.replaceFont(family, to)}>
            <Replace size={12} /> Trocar
          </button>
        </div>
      )}
      <div className="issue-actions">
        <button className="btn small ghost" onClick={() => ed.dismissIssue(issue.id)}>
          <Check size={12} /> {installed ? 'Resolvido' : 'Manter assim'}
        </button>
      </div>
    </div>
  );
}

function ImportIssue({ issue }: { issue: DocIssue }) {
  const ed = useEditor('doc');
  const [at, setAt] = useState(-1);
  const total = issue.nodes?.length ?? 0;
  return (
    <div className="issue">
      <div className="issue-head">
        <TriangleAlert size={13} className="warn" />
        <span className="issue-title">{issue.title}</span>
      </div>
      <Source issue={issue} extra={issue.count && issue.count > 1 ? `${issue.count} ocorrências` : undefined} />
      <div className="issue-actions">
        {total > 0 && (
          <button className="btn small" title="Selecionar e mostrar a próxima camada" onClick={() => setAt(ed.locateIssue(issue.id, at + 1))}>
            <Crosshair size={12} /> {at >= 0 ? `${at + 1} de ${total}` : 'Localizar'}
          </button>
        )}
        <span className="grow" />
        <button className="btn small ghost" onClick={() => ed.dismissIssue(issue.id)}>
          <Check size={12} /> Resolvido
        </button>
      </div>
    </div>
  );
}
