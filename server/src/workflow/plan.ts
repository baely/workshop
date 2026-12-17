import type { TicketWorkflow, WorkflowAgent, WorkflowStep, WorkflowStepResult } from '../api-types.ts';
import type { Finding } from './schemas.ts';

// A ticket's workflow in the dynamic shape: the Planner proposes the steps as data, Workshop checks them here and
// then runs them one at a time. Everything in this file is pure, so the rules are unit-tested.

export const WORKFLOW_AGENTS: WorkflowAgent[] = ['design', 'design-review', 'implement', 'build', 'code-review'];
/** At most this many steps, the closing code review included. */
export const MAX_STEPS = 8;
export const MAX_STEP_TITLE = 80;
export const MAX_STEP_INSTRUCTIONS = 4000;
export const MAX_RATIONALE = 2000;
/** At most this many finished step runs are kept on the ticket; the oldest go first. */
const MAX_HISTORY = 40;
const MAX_HISTORY_SUMMARY = 2000;

/** The agents whose steps change the code, and so can take a code review's findings back. */
const BUILDERS: WorkflowAgent[] = ['implement', 'build'];
export const isBuilder = (agent: WorkflowAgent) => BUILDERS.includes(agent);

/** The review every workflow ends with, added when the Planner leaves it out. */
export const CLOSING_REVIEW: WorkflowStep = {
  agent: 'code-review',
  title: 'Review the whole change',
  instructions: 'Review everything on the branch against the ticket before the pull request opens.',
};

/** What a small ticket gets without a Planner run: one Build step, then the review. */
export const DEFAULT_STEPS: WorkflowStep[] = [
  { agent: 'build', title: 'Build the change', instructions: 'Make the change the ticket asks for, with tests.' },
  CLOSING_REVIEW,
];

export interface PlannedWorkflow {
  steps: WorkflowStep[];
  rationale: string;
}

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

/**
 * Checks the workflow a Planner returned and returns it ready to run, or an error message the Planner's run fails with.
 * The rules keep what the fixed pipeline guaranteed: the code changes in at least one step, a review only follows
 * something to review, and nothing reaches a pull request without a closing code review.
 */
export function parseWorkflow(value: unknown): PlannedWorkflow | string {
  if (!value || typeof value !== 'object') return 'workflow is required: { rationale, steps }.';
  const v = value as Record<string, unknown>;
  if (!Array.isArray(v.steps) || !v.steps.length) return 'workflow.steps must list at least one step.';
  const steps: WorkflowStep[] = [];
  for (const [i, raw] of v.steps.entries()) {
    const n = i + 1;
    if (!raw || typeof raw !== 'object') return `Step ${n} must be { agent, title, instructions }.`;
    const s = raw as Record<string, unknown>;
    if (!WORKFLOW_AGENTS.includes(s.agent as WorkflowAgent)) return `Step ${n}: agent must be one of ${WORKFLOW_AGENTS.join(', ')}.`;
    const title = text(s.title);
    const instructions = text(s.instructions);
    if (!title) return `Step ${n} needs a title.`;
    if (!instructions) return `Step ${n} needs instructions.`;
    if (title.length > MAX_STEP_TITLE) return `Step ${n}: the title is longer than ${MAX_STEP_TITLE} characters.`;
    if (instructions.length > MAX_STEP_INSTRUCTIONS) return `Step ${n}: the instructions are longer than ${MAX_STEP_INSTRUCTIONS} characters.`;
    const agent = s.agent as WorkflowAgent;
    const before = steps.map((x) => x.agent);
    if (agent === 'design-review' && !before.includes('design')) return `Step ${n}: a design-review step needs a design step before it.`;
    if (agent === 'code-review' && !before.some(isBuilder)) return `Step ${n}: a code-review step needs an implement or build step before it.`;
    steps.push({ agent, title, instructions });
  }
  if (!steps.some((s) => isBuilder(s.agent))) return 'The workflow needs at least one implement or build step.';
  if (steps.at(-1)!.agent !== 'code-review') steps.push(CLOSING_REVIEW);
  if (steps.length > MAX_STEPS) return `A workflow has at most ${MAX_STEPS} steps, the closing code review included.`;
  return { steps, rationale: text(v.rationale).slice(0, MAX_RATIONALE) };
}

/** A workflow at its first step. `plannedBy` is the Planner's run, or null for Workshop's default. */
export function startWorkflow(planned: PlannedWorkflow, plannedBy: string | null): TicketWorkflow {
  return { steps: planned.steps, rationale: planned.rationale, cursor: 0, plannedBy, history: [] };
}

export const defaultWorkflow = (): TicketWorkflow =>
  startWorkflow({ steps: DEFAULT_STEPS, rationale: 'A small change: one Build step, then the code review.' }, null);

/** The step that runs next, or null once the workflow has finished. */
export const currentStep = (w: TicketWorkflow | null | undefined): WorkflowStep | null => w?.steps[w.cursor] ?? null;

/** The workflow after its current step's run, with the cursor at `next`. */
export function moveCursor(w: TicketWorkflow, next: number, result: Omit<WorkflowStepResult, 'step'>): TicketWorkflow {
  const entry: WorkflowStepResult = { ...result, step: w.cursor, summary: result.summary.trim().slice(0, MAX_HISTORY_SUMMARY) };
  return { ...w, cursor: next, history: [...w.history, entry].slice(-MAX_HISTORY) };
}

/**
 * The step a review at `at` sends the ticket back to for `findings`: the latest design step before it when the design is
 * at fault and the workflow has one, otherwise the latest implement or build step before it. The steps between run again.
 */
export function sendBackStep(w: TicketWorkflow, at: number, findings: Finding[]): number | null {
  const before = w.steps.slice(0, at).map((s) => s.agent);
  const design = findings.some((f) => f.cause === 'design') ? before.lastIndexOf('design') : -1;
  if (design >= 0) return design;
  const builder = Math.max(before.lastIndexOf('implement'), before.lastIndexOf('build'));
  return builder >= 0 ? builder : null;
}

/** "step 2 of 5", for comments and views. */
export const stepRef = (w: TicketWorkflow, index: number) => `step ${index + 1} of ${w.steps.length}`;
