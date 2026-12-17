# Dynamic workflows

The `dynamic` pipeline shape has no pipeline. This note says what it is, what it was modelled on, and why it is built the way it is. The mechanics are in [workflow.md](workflow.md#dynamic-workflows).

## What it is

In the `staged` and `build` shapes, the route is decided before anyone reads the ticket: a Classifier sizes it, the size picks the stages, and each stage is an agent Workshop defines. In the `dynamic` shape none of that exists. There is one agent, the **Orchestrator**, and it owns the ticket from the moment it arrives:

1. It reads the ticket and the repository and decides what the work needs.
2. It creates the agents for it. An agent is whatever the Orchestrator writes: a name, a system prompt (`role`), a task (`brief`), and whether its commits are pushed (`writes`). An explorer, a migration author, someone who reproduces the bug first, a reviewer hunting one class of defect: they exist only for this ticket.
3. Workshop runs those agents and hands their reports back.
4. The Orchestrator decides again: more agents, different ones, or finish with a pull request it describes.

There is no Classifier, no size, no Design or Implementation agent, and no step that always runs. The Orchestrator also does what the Classifier's gate did: it can decline a ticket, ask you a question, or wait for another ticket.

It is a per-repository setting (Connections → the repository → Pipeline shape), not a global flag, so it can be tried on one repository. A ticket keeps its shape once an agent has worked on it, so switching never moves a ticket in flight, and the Usage page compares `dynamic` with the other shapes.

## What it was modelled on

**Claude Code's dynamic workflows** ([docs](https://code.claude.com/docs/en/workflows)). There, Claude writes a script for the task at hand that spawns subagents with `agent(prompt, opts)`: each agent is a prompt written for that one job, not a role chosen from a list, and the script holds the loop, the branching and the results. Workshop takes the same shape one level up: the Orchestrator writes each agent, and Workshop holds the loop.

**Anthropic's writing on agent design.**

- *Building effective agents* separates workflows, where "LLMs and tools are orchestrated through predefined code paths", from the orchestrator-workers pattern, where subtasks "aren't pre-defined, but determined by the orchestrator based on the specific input". The staged shape is the first; this is the second. It also says to use the simplest thing that works, which the Orchestrator is told too.
- *How we built our multi-agent research system*: a lead agent creates subagents and gives each an objective, an output format and boundaries; vague briefs cause duplicated and missing work. Multi-agent work costs several times the tokens, and parallel agents fit coding poorly because the parts share context.
- *Harness design for long-running application development*: fixed scaffolding around the generator was removed as models improved; a separate evaluator kept earning its place.
- Cognition's *Don't build multi-agents*: decisions made in one context are invisible to another, so a hand-off has to carry them.

## Decisions

**Agents are data the Orchestrator writes, and Workshop validates only that they can run.** `parseAgents` checks that each has a name, a role, a brief and `writes`. It has no list of roles and no rules about order.

**The loop is Workshop's, the decisions are the Orchestrator's.** Each Orchestrator decision and each agent is a container run with the machinery every shape uses, so pausing, usage limits, restarts, retries, rescued pushes and the run views all work unchanged. The state is `tickets.workflow`: the agents queued, a cursor, and the reports. The ticket's label is `workshop/stage:workflow` throughout.

**The Orchestrator decides again after every batch.** It may queue several agents when the later ones don't depend on what the earlier ones find, and one at a time when they do. Its plan is never fixed: it sees every report before the next decision.

**Agents run one at a time.** A ticket has one branch and one active run. Agents that write would conflict, and the literature above says coding gains little from parallel agents. Inside its run an agent may use Claude Code's own subagents.

**Reports carry the context.** Each agent starts fresh with the ticket, the branch, the earlier agents' reports and its brief. Its own report is all the Orchestrator sees of its work besides the branch, and the Orchestrator's prompt says to ask for what it will need.

**Workshop holds four lines, whatever the Orchestrator decides.**

- *Credentials and side effects.* Agents never apply labels, hold git credentials or open pull requests. The Orchestrator pushes nothing.
- *Something was built.* A finish with no writing agent and no pull request is refused.
- *The last change was checked.* A finish is refused when the last agent in the round wrote: some agent that only reads has to run after it. What that agent checks, and whether its findings matter, is the Orchestrator's call.
- *The loop ends.* After 6 run decisions or 16 agents without finishing, Workshop stops and asks you; removing the label lets it carry on.

**One settings row for every created agent.** The agents have no names known in advance, so the Agents page has one **Workflow agent** entry whose model, effort, limits and standing instructions apply to all of them, and one for the Orchestrator.

## Not done

- **A model or effort per agent.** The Orchestrator can't put a cheap model on an explorer and a strong one on a reviewer; every agent it creates uses the Workflow agent's settings.
- **Parallel agents.** Read-only agents could run side by side. It needs more than one active run per ticket.
- **Claude Code's Workflow tool inside a run.** The agent image turns background tasks off (`CLAUDE_CODE_DISABLE_BACKGROUND_TASKS`), which that tool needs.
- **Telling a refused finish why.** A refused finish fails the Orchestrator's run, and the retry isn't told the reason; the rules are in its instructions instead.
- **Cost projection.** The backlog estimate costs a dynamic ticket from what finished dynamic tickets spent, with no size to refine it.
