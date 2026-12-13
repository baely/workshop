# State: realign the agent harness

**Phase:** plan and DAG written; `publish.mjs check` run. Tickets handed to Workshop in `.workshop-tickets/` for the owner to review and create.

## Owner's words
"Realign Workshop's agent harness with 'Unhobbling agent harnesses' ... Order: 1 first; 2 depends on 1; 5 before 3 and 4; 6 to 8 are independent."

## Decisions (assumed, no mid-run questions possible)
- 10 tickets; item 3 split into BUILD-01/02, item 5 into SHAPE-01 + COMPARE-01.
- PROMPTS-01 waits on BUDGET-01 (shares prompts.ts and needs the budget text); HARNESS-01 and DRIFT-01 are free.
- No existing open issues are linked.
- Merge this branch's pull request before creating the tickets (bodies cite PLAN.md).

## Resume
Edit `tickets/`, run `node /work/.claude/skills/feature-planner/scripts/publish.mjs check docs/plans/harness-realign/tickets`, re-copy to `.workshop-tickets/`.
