import type { TicketWorkflow, WorkflowAgent } from '../api-types.ts';

// A ticket's workflow in the dynamic shape. Nothing about it is fixed in advance: an Orchestrator reads the ticket and
// makes up the agents it needs (a name, a system prompt, a brief, and whether the agent's commits are pushed).
// Workshop runs them one at a time, hands their reports back to the Orchestrator, and the Orchestrator starts more
// agents or finishes. This file holds the rules Workshop enforces on that loop. All of it is pure.

/** At most this many agents are queued by one Orchestrator decision. */
export const MAX_BATCH = 6;
/** At most this many agents run between two finishes without you letting the workflow carry on. */
export const MAX_AGENTS = 16;
/** At most this many Orchestrator decisions that queue agents, on the same terms. */
export const MAX_ROUNDS = 6;
export const MAX_NAME = 60;
export const MAX_ROLE = 6000;
export const MAX_BRIEF = 8000;
/** How much of an agent's report is kept on the ticket for the Orchestrator and later agents. */
export const MAX_REPORT = 6000;

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/** Checks the agents an Orchestrator wants to start. Returns them, or an error message its run fails with. */
export function parseAgents(value: unknown): WorkflowAgent[] | string {
  if (!Array.isArray(value) || !value.length) return 'agents must list at least one agent to run.';
  if (value.length > MAX_BATCH) return `At most ${MAX_BATCH} agents can be queued at once. Queue the first ones; you decide again when they have reported.`;
  const agents: WorkflowAgent[] = [];
  for (const [i, raw] of value.entries()) {
    const n = i + 1;
    if (!raw || typeof raw !== 'object') return `Agent ${n} must be { name, role, brief, writes }.`;
    const a = raw as Record<string, unknown>;
    const name = text(a.name).replace(/\s+/g, ' ');
    const role = text(a.role);
    const brief = text(a.brief);
    if (!name) return `Agent ${n} needs a name.`;
    if (name.length > MAX_NAME) return `Agent ${n}: the name is longer than ${MAX_NAME} characters.`;
    if (!role) return `Agent ${n} (${name}) needs a role: the system prompt that says who it is and how it works.`;
    if (role.length > MAX_ROLE) return `Agent ${n} (${name}): the role is longer than ${MAX_ROLE} characters.`;
    if (!brief) return `Agent ${n} (${name}) needs a brief: what it has to do and report.`;
    if (brief.length > MAX_BRIEF) return `Agent ${n} (${name}): the brief is longer than ${MAX_BRIEF} characters.`;
    if (typeof a.writes !== 'boolean') return `Agent ${n} (${name}): writes must be true (its commits are pushed) or false (it only reads and reports).`;
    if (a.browser !== undefined && typeof a.browser !== 'boolean') return `Agent ${n} (${name}): browser must be true or false.`;
    agents.push({ name, role, brief, writes: a.writes, ...(a.browser ? { browser: true } : {}) });
  }
  return agents;
}

export const emptyWorkflow = (): TicketWorkflow => ({ agents: [], cursor: 0, rounds: 0, finishedAt: 0, extendedAt: 0, note: '', reports: [] });

/** The agent that runs next, or null when it is the Orchestrator's turn. */
export const pendingAgent = (w: TicketWorkflow | null | undefined): WorkflowAgent | null => w?.agents[w.cursor] ?? null;

/** The agents queued since the workflow last finished: the current round of work. */
export const currentAgents = (w: TicketWorkflow) => w.agents.slice(w.finishedAt);

/** Why the Orchestrator can't queue `adding` more agents without you, or null when it can. */
export function overBudget(w: TicketWorkflow, adding: number): string | null {
  if (w.rounds >= MAX_ROUNDS) return `the Orchestrator has started agents ${w.rounds} times without finishing`;
  const total = w.agents.length - Math.max(w.finishedAt, w.extendedAt) + adding;
  if (total > MAX_AGENTS) return `it would take ${total} agents, more than the ${MAX_AGENTS} a workflow gets`;
  return null;
}

/** The workflow with `agents` added to the end of the queue. */
export function queueAgents(w: TicketWorkflow, agents: WorkflowAgent[], note: string): TicketWorkflow {
  return { ...w, agents: [...w.agents, ...agents], rounds: w.rounds + 1, note: note.trim() };
}

/** The workflow after its pending agent reported. */
export function recordReport(w: TicketWorkflow, runId: string, summary: string): TicketWorkflow {
  return { ...w, cursor: w.cursor + 1, reports: [...w.reports, { agent: w.cursor, runId, summary: summary.trim().slice(0, MAX_REPORT) }] };
}

/** Whether any agent in the current round pushed commits. */
export const wroteCode = (w: TicketWorkflow) => currentAgents(w).some((a) => a.writes);

/**
 * Why the Orchestrator can't finish yet, or null when it can. Two things hold whatever it decides: there is something
 * to open a pull request for, and the last agent to change the code was followed by one that only looked at it.
 */
export function finishRefusal(w: TicketWorkflow, hasPr: boolean): string | null {
  const round = currentAgents(w);
  if (!round.some((a) => a.writes) && !hasPr) return 'Nothing has been built yet: no agent that writes has run, so there is nothing to open a pull request for. Start one, or reject the ticket.';
  if (round.at(-1)?.writes) return `The last agent (${round.at(-1)!.name}) changed the code and nothing has checked it since. Start a read-only agent to verify the change, then finish.`;
  return null;
}

/** The workflow once its work is handed over (a pull request, or a push to the default branch). A later round starts with a fresh budget. */
export const finishWorkflow = (w: TicketWorkflow, note: string): TicketWorkflow => ({ ...w, finishedAt: w.agents.length, rounds: 0, note: note.trim() });

/** The workflow with a fresh budget, after you let it carry on past a limit. */
export const extendWorkflow = (w: TicketWorkflow): TicketWorkflow => ({ ...w, rounds: 0, extendedAt: w.agents.length });
