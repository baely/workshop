import { useCallback, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { MediaItem, RunView, TicketLifecycle, TicketRefView, TicketWorkflow } from '../../../server/src/api-types.ts';
import { useApi, useNow } from '../api.ts';
import { Gallery, plainClick } from '../components/Gallery.tsx';
import { Markdown } from '../components/Markdown.tsx';
import { ErrorNote, Panel, Status } from '../components/ui.tsx';
import { clock, duration, runAgent, runStatus, SHAPE_TEXT, STAGE_TEXT } from '../format.ts';
import { PrioritisedForTag, TicketStatus } from './Tickets.tsx';

const stageText = (r: RunView) => runAgent(r) + (r.mode === 'delta' ? ', requested changes' : '') + (r.attempt > 1 ? `, attempt ${r.attempt}` : '');

/** Ticket refs, each linked to its page when Workshop tracks it. */
function Refs({ refs }: { refs: TicketRefView[] }) {
  return refs.map((r, i) => (
    <span key={r.ref}>
      {i > 0 && ', '}
      {r.ticketId === null ? r.ref : <Link to={`/tickets/${r.ticketId}`}>{r.ref}</Link>}
    </span>
  ));
}

function Thumbs({ items }: { items: MediaItem[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <div className="media-grid thumbs">
      {items.map((m) => (
        <figure key={m.name}>
          <a
            href={m.url}
            target="_blank"
            rel="noreferrer"
            onClick={(e) => {
              if (plainClick(e)) {
                e.preventDefault();
                setOpen(m.name);
              }
            }}
          >
            <img src={m.url} alt={m.caption ?? m.name} loading="lazy" />
          </a>
          <figcaption className="small muted clamp">{m.caption ?? m.name}</figcaption>
        </figure>
      ))}
      {open && <Gallery items={items} name={open} onSelect={setOpen} onClose={close} />}
    </div>
  );
}

/** The agents the Orchestrator has created for a dynamic ticket, and what each reported. */
function Workflow({ workflow: w, active }: { workflow: TicketWorkflow; active: boolean }) {
  const reports = new Map(w.reports.map((r) => [r.agent, r]));
  return (
    <Panel title="Workflow">
      <div className="panel-body stack" style={{ gap: 8 }}>
        <p className="small muted">
          The Orchestrator creates these agents for this ticket as it goes.
          {w.note ? ` Its latest note: ${w.note}` : ''}
        </p>
        <ol className="list">
          {w.agents.map((a, i) => {
            const done = i < w.cursor;
            const current = active && i === w.cursor;
            const report = reports.get(i);
            return (
              <li key={i} className="stack" style={{ gap: 2 }}>
                <div className="spread">
                  <span>
                    {i + 1}. <strong>{a.name}</strong> <span className="muted">({a.writes ? 'writes' : 'read-only'})</span>
                  </span>
                  <Status tone={done ? 'ok' : current ? 'running' : 'idle'}>{done ? 'Done' : current ? 'Next' : 'Waiting'}</Status>
                </div>
                <span className="small muted clamp" title={a.brief}>
                  {a.brief}
                </span>
                {report && <Link className="small" to={`/runs/${report.runId}`}>Open its run and report</Link>}
              </li>
            );
          })}
        </ol>
        {active && w.cursor >= w.agents.length && <p className="small muted">Every agent has reported. The Orchestrator decides what happens next.</p>}
      </div>
    </Panel>
  );
}

export function Ticket() {
  const { id } = useParams();
  const { data, error } = useApi<TicketLifecycle>(`/tickets/${id}`, ['tickets', 'runs', 'activity', 'media']);
  const now = useNow();
  if (error) return <ErrorNote error={error} />;
  if (!data) return null;
  const { ticket: t, runs, media } = data;
  const runIds = new Set(runs.map((r) => r.id));
  const loose = media.filter((m) => !m.runId || !runIds.has(m.runId));
  return (
    <div className="stack">
      <div className="stack" style={{ gap: 4 }}>
        <h1>
          {t.repo}#{t.number}
        </h1>
        <a href={t.url} target="_blank" rel="noreferrer">
          {t.title}
        </a>
        <div className="row small">
          <span className="tag">{t.stage ? STAGE_TEXT[t.stage] : 'To classify'}</span>
          {t.size && <span className="tag">{t.size.toUpperCase()}</span>}
          {t.pipelineShape && <span className="tag">{SHAPE_TEXT[t.pipelineShape]}</span>}
          {t.prioritised && <span className="tag">Prioritised</span>}
          <PrioritisedForTag t={t} />
          {t.bypassLimits && <span className="tag">Ignores limits</span>}
          {t.state === 'closed' && <span className="muted">Closed</span>}
          <TicketStatus t={t} />
          {t.prUrl && (
            <a href={t.prUrl} target="_blank" rel="noreferrer">
              Pull request #{t.prNumber}
            </a>
          )}
          {media.length > 0 && <Link to={`/tickets/${t.id}/media`}>Screenshots ({media.length})</Link>}
        </div>
        {t.dependsOn.length > 0 && (
          <p className="small muted">
            Depends on <Refs refs={t.dependsOn} />
          </p>
        )}
        {!t.prioritised && t.prioritisedFor.length > 0 && (
          <p className="small muted">
            Prioritised because <Refs refs={t.prioritisedFor} /> {t.prioritisedFor.length > 1 ? 'depend' : 'depends'} on it
          </p>
        )}
      </div>
      {t.workflow && t.workflow.agents.length > 0 && <Workflow workflow={t.workflow} active={t.stage === 'workflow'} />}
      <Panel title="Lifecycle">
        {runs.length || loose.length ? (
          <ol className="list lifecycle">
            {loose.length > 0 && (
              <li className="stack" style={{ gap: 4 }}>
                <strong>From the issue and earlier runs</strong>
                <Thumbs items={loose} />
              </li>
            )}
            {runs.map((r) => {
              const status = runStatus(r);
              const shots = media.filter((m) => m.runId === r.id);
              return (
                <li key={r.id} className="stack" style={{ gap: 4 }}>
                  <div className="spread">
                    <Link to={`/runs/${r.id}`}>{stageText(r)}</Link>
                    <Status tone={status.tone}>{status.label}</Status>
                  </div>
                  <div className="row small muted">
                    <span>{clock(r.startedAt)}</span>
                    <span>for {duration(r.startedAt, r.endedAt ?? now)}</span>
                    <span>{r.model}</span>
                    <span>on {r.environment ?? 'a removed host'}</span>
                  </div>
                  {r.activity && <span className="mono muted">{r.activity}</span>}
                  {r.summary && <Markdown text={r.summary} />}
                  {r.error && <span style={{ color: 'var(--error-text)', overflowWrap: 'anywhere' }}>{r.error}</span>}
                  {shots.length > 0 && (
                    <>
                      <Thumbs items={shots} />
                      <Link className="small" to={`/tickets/${t.id}/media?run=${r.id}`}>
                        Open this run's screenshots
                      </Link>
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="empty">No agent has worked on this ticket yet. It starts when Workshop's mode and the queue allow it, or push it from the Tickets page.</p>
        )}
      </Panel>
      <p className="small muted">Finished runs are removed after the retention period in Settings, and screenshots when the ticket finishes.</p>
    </div>
  );
}
