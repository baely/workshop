# Plan: realign the agent harness with "Unhobbling agent harnesses"

Source: https://claude.dev/blog/unhobbling-agent-harnesses/

## Goal

Keep structure that enforces real boundaries, sets goals and gives accurate resource signals. Remove structure that compensates for older models' limits.

## Keep (don't touch)

No git credentials in the run container; JSON-schema results with Workshop applying every label; the Code reviewer's changes discarded; the full Claude Code toolset; per-agent effort; bounded rework (`MAX_REWORKS`); `needs_info` / `blocked` / `noticed`; the Classifier as a cheap gate; Code reviewer's severity rubric; event-driven Merge. Limits stay as hard backstops.

## Findings (from the repo)

- `server/src/workflow/prompts.ts`: `AGENT_INFO` holds `maxTurns` and `timeoutMin` per agent (overridable in `agent_classes`); `protocolText` / `environmentText` never mention them. `MAX_TURNS` and `MAX_BUDGET_USD` (API billing only, `connections.api_run_cap_usd`) reach the container as env vars set in `scheduler/runner.ts`.
- `runner.ts` `fail(..., limitReached)` calls `sendBackToSplit`, which labels L/XL tickets `workshop/too-big` so the Classifier splits them.
- Pipeline stages are `design → design-review → implement → code-review`; `transitions.ts` (`stageAfterDesign`, `stageForRework`, `NEXT_TEXT`) routes by size. Design adversary is automatic for L and XL.
- Repo-level settings already exist (`repos.rework_on`, `raise_tickets`), editable in the web UI.
- `agents.ts` stores per-agent `prompt` / `prompt_base` and raises the `prompt-default` alert through `alerts.ts`.
- `spend` records cost per run, ticket and agent; runs and tickets record rework and timing; no stat compares pipeline variants yet.

## Design

Order the user gave: 1 first; 2 after 1; 5 before 3 and 4; 6–8 independent.

1. **BUDGET-01** budget section in the protocol text: turn limit, absolute deadline (UTC clock time), per-run dollar cap when one applies, and "finish promptly / use what is available" guidance.
2. **CONTINUE-01** a limit hit no longer implies too big. The run resumes or continues from its progress with notes; `workshop/too-big` stays for the Classifier's size policy (reviewable PRs), and the Classifier prompt gives that reason.
3. **SHAPE-01** per-repository `pipelineShape` (`staged` default, `build`) and `designAdversary` setting (`large` default = today, `label`, `off`), stored on the ticket when classified so in-flight tickets finish on their own shape.
4. **COMPARE-01** compare shapes with existing data: cost per merged PR, rework count, owner change requests, time to PR. An API endpoint and a section on the Usage page.
5. **BUILD-01** the Build agent: definition, prompt, settings migration (seeded from Implementation's row), usable on tasks.
6. **BUILD-02** route the `build` shape through Build → Code reviewer, rework back to Build, and the migration of tickets already partway through (they keep their shape).
7. **ADVERSARY-01** make the Design adversary opt-in per repository or by a `workshop/adversary` label in the staged shape.
8. **PROMPTS-01** trim method prescriptions from the role prompts; replace Design's ban on prototyping and running tests with the budget. Waits on BUDGET-01 (it needs the budget text, and both edit `prompts.ts`).
9. **HARNESS-01** a structured `harness_problems` field in agent results that becomes a `harness-problem` alert.
10. **DRIFT-01** record the model and Claude Code version each agent was reviewed for; alert when either changes.

Shared files: `prompts.ts` (1, 2, 5, 8), `transitions.ts` / `runner.ts` (2, 6, 7), `schemas.ts` (9), `agents.ts` (5, 10). The dependency edges serialise the heavy overlaps.

## Out of scope

Making `build` the default shape (decided later from COMPARE-01 data); changing Merge or Classifier mechanics; new git credentials or tool restrictions.

## Definition of done

Each ticket: tests at the layer AGENTS.md names, `docs/api.md` / design docs updated where behaviour changes, `npm run typecheck` and `npm test` pass.
