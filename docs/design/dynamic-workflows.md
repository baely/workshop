# Dynamic workflows

The `dynamic` pipeline shape replaces the fixed order of agents with a workflow planned for each ticket. This note says what that means in Workshop, what it was modelled on, and why it is built the way it is. The mechanics are in [workflow.md](workflow.md#dynamic-workflows).

## What it is

In the `staged` and `build` shapes, the route is decided before the ticket is read: size picks design or implementation, a setting picks the Design adversary, and the Code reviewer always comes last. In the `dynamic` shape a **Planner** agent reads the ticket and the repository and returns the route as data: an ordered list of steps, each naming one of the existing agents (Design, Design adversary, Implementation, Build, Code reviewer) and giving it a brief written for this ticket. Workshop checks the plan, stores it on the ticket (`tickets.workflow`), and runs the steps one at a time with the run machinery every other shape uses.

So one ticket may be a single Build step and a review, and the next a design, an adversarial pass on it, two implementation steps along a seam, a focused review of the risky part, and the closing review.

It is a per-repository setting (Connections → the repository → Pipeline shape), not a global flag. A ticket keeps the shape it was classified with, so turning it on or off never moves a ticket in flight, and the Usage page compares `dynamic` with the other shapes on cost, rework, change requests and time to PR.

## What it was modelled on

**Claude Code's dynamic workflows** ([docs](https://code.claude.com/docs/en/workflows)). There, Claude writes a JavaScript script that orchestrates subagents (`agent()`, `parallel()`, `pipeline()`, `phase()`), and a runtime runs it. The ideas Workshop takes from it:

- The plan is written by the model for the task at hand, and executed by something deterministic that holds the loop, the order and the intermediate results.
- Every agent call can return schema-checked output, and a result that fails the schema fails the call.
- Runs are bounded (agents per run, concurrency) and resumable: finished steps are not run again.
- The repeatable quality pattern is a reviewer that checks the work and a rule for what happens when it finds something.

**Anthropic's writing on agent design.**

- *Building effective agents*: use the simplest thing that works and add steps only when they pay for themselves; the patterns here are routing (the Classifier), orchestrator-workers (the Planner and the steps) and evaluator-optimizer (a review that sends work back).
- *How we built our multi-agent research system*: multi-agent work costs several times the tokens, pays off for work that parallelises, and fits coding poorly, because the parts share context. A subagent's brief needs an objective, an output, and boundaries, or the work is duplicated or missed.
- *Harness design for long-running application development*: a planner, a generator and an evaluator. The planner and the evaluator earned their place; scaffolding around the generator was removed as models improved.
- Cognition's *Don't build multi-agents*: decisions made in one context are invisible to another, so split work only where the hand-off carries everything the next agent needs.

## Decisions

**The plan is data, not code.** Claude Code runs a model-written script in a sandbox. Workshop takes a JSON list of steps and checks it in `workflow/plan.ts` (`parseWorkflow`). Workshop's steps are whole container runs that push to GitHub, so the plan has to survive restarts, be shown to the owner before and while it runs, and be provably bounded. A list of steps gives all three without a sandbox, and the Planner's result schema states the rules, so a plan that breaks them fails the Planner's run like any other invalid result.

**Workshop keeps the boundaries; the Planner chooses within them.** What the fixed pipeline guaranteed still holds, whatever the plan says:

- At least one step changes the code (Implementation or Build).
- A review only follows something to review, and a Design adversary only follows a design.
- The workflow ends with a code review. Workshop adds one if the Planner leaves it out, so nothing reaches a pull request unreviewed.
- At most 8 steps (`MAX_STEPS`), and at most 3 send-backs per review round (`MAX_REWORKS`), shared by every review in the workflow.
- Agents still never apply labels, hold git credentials, or open pull requests. The Planner and the Code reviewer push nothing.

**Steps run one at a time.** A ticket has one branch and one active run (`runs_one_active_per_ticket`). Steps that write would conflict, and the literature above says coding work gains little from parallel agents. Inside a step, the agent is free to use Claude Code's own subagents.

**Each step starts fresh, so the brief and the summaries carry the context.** A step sees the ticket, the branch, the plan with the latest summary of each earlier step, and its own brief. The Planner is told that nothing else crosses between steps, and to split building only along seams where the tests pass in between.

**Small tickets skip the Planner.** For XS and S tickets Workshop stores a default workflow (Build, then the review) without a Planner run. Planning a one-line change costs more than it saves.

**Reviews send work back to a step, not a stage.** Findings at or above the repository's threshold move the workflow's cursor back to the latest design step (when the design is at fault and there is one) or the latest Implementation or Build step before the review. The steps after it run again. A review in the middle that passes just moves on; only the closing review opens the pull request.

**Labels stay the state.** A dynamic ticket sits at `workshop/stage:plan` and then `workshop/stage:workflow` for the whole workflow; the cursor is in `tickets.workflow`. Moving the ticket to `stage:plan` by hand has it planned again, and moving it to any other stage runs that stage as before.

## Not done

- **Parallel steps.** Review steps with different lenses could run side by side, since they push nothing. It needs more than one active run per ticket.
- **Claude Code's Workflow tool inside a step.** The agent image turns background tasks off (`CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`), which the Workflow tool needs. Allowing it for chosen steps (a fan-out review with adversarial verification, say) means changing how the runner waits for a result while background work is listed, and testing that against a real `claude -p`.
- **Changing the plan mid-flight.** A step can't ask for the rest of the plan to be revised; the owner can, by moving the ticket to `stage:plan` with a comment.
- **Actual steps in the cost projection.** The backlog estimate costs a dynamic ticket as Planner, Build, Code reviewer and Merge, not as its stored steps.
