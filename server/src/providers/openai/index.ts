import fs from 'node:fs';
import type { AgentName, Billing, ProviderInfo } from '../../api-types.ts';
import type { ModelInfo, ModelProvider, StepOverride } from '../types.ts';

/**
 * Codex on a ChatGPT plan, as a side lane: a few agents at a time, for the roles the connection names, whenever
 * it has room. The plan's sign-in is a file Codex rewrites as its tokens refresh, so copies of it go stale; it
 * lives in one Docker volume on the agent host that every Codex run mounts, and they share it under Codex's own lock.
 * Codex itself is installed into that volume the first time, so the agent images stay as they are.
 */
export interface CodexConfig {
  /** The Docker volume on the agent host that holds the sign-in (`codex login` with CODEX_HOME there). */
  volume?: string;
  model?: string;
  effort?: string;
  /** Comma-separated agent names it takes work from. */
  roles?: string;
  /** How many agents it runs at once (1 to 8). */
  slots?: string;
  /** API list prices in US dollars per million tokens, for the cost shown beside a run: the plan itself charges nothing per run. */
  priceInput?: string;
  priceCached?: string;
  priceOutput?: string;
}

export const CODEX_VERSION = '0.172.0';
const DEFAULT_VOLUME = 'workshop-codex-home';
const DEFAULT_MODEL = 'gpt-6.2-sol';
const DEFAULT_ROLES = 'code-review';
/** gpt-6.2-sol's API list prices per million tokens as price trackers gave them in November 2026; edit them on the connection. */
const DEFAULT_PRICES = { input: 2, cached: 0.2, output: 10 };
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const ROLES: AgentName[] = ['classifier', 'design', 'design-review', 'implement', 'code-review', 'merge'];

export const codexInfo: ProviderInfo = {
  id: 'openai',
  kind: 'model',
  name: 'Codex',
  description: 'Runs agents with Codex on your ChatGPT plan, beside your Claude agents: it takes the roles you name whenever it has room.',
  fields: [
    {
      key: 'volume',
      label: 'Sign-in volume',
      type: 'text',
      placeholder: DEFAULT_VOLUME,
      help: `A Docker volume on the agent host that holds the Codex sign-in. Create it by running "codex login --device-auth" in a container with the volume mounted at /codex and CODEX_HOME=/codex.`,
    },
    { key: 'model', label: 'Model', type: 'text', placeholder: DEFAULT_MODEL },
    { key: 'effort', label: 'Reasoning effort', type: 'text', placeholder: 'high', help: `One of ${EFFORTS.join(', ')}.` },
    { key: 'slots', label: 'Agents at once', type: 'text', placeholder: '1', help: 'Each still takes a slot on the agent host. They share the one sign-in, as agents in the Codex app do.' },
    { key: 'priceInput', label: 'List price: input ($ per million tokens)', type: 'text', placeholder: String(DEFAULT_PRICES.input), help: 'Codex reports tokens but no cost, so Workshop works out what each run would cost at API list prices, as it shows for Claude. Your plan is not charged per run.' },
    { key: 'priceCached', label: 'List price: cached input', type: 'text', placeholder: String(DEFAULT_PRICES.cached) },
    { key: 'priceOutput', label: 'List price: output', type: 'text', placeholder: String(DEFAULT_PRICES.output) },
    { key: 'roles', label: 'Takes work from', type: 'text', placeholder: DEFAULT_ROLES, help: `Comma-separated agents: ${ROLES.join(', ')}. Each of their runs goes to Codex when it is free, and to the agent's own model otherwise.` },
  ],
};

const ADAPTER = fs.readFileSync(new URL('./codex-run.mjs', import.meta.url), 'utf8');

export class CodexProvider implements ModelProvider {
  private cfg: CodexConfig;

  constructor(cfg: CodexConfig) {
    this.cfg = cfg;
  }

  /** How many agents it runs at once. They share the one sign-in file in the volume, as agents in the Codex app do. */
  limit(): number {
    const n = Math.floor(Number(this.cfg.slots));
    return n >= 1 ? Math.min(n, 8) : 1;
  }

  model(): string {
    return this.cfg.model?.trim() || DEFAULT_MODEL;
  }

  models(): ModelInfo[] {
    return [{ id: this.model(), label: this.model() }];
  }

  billing(): Billing[] {
    return ['subscription'];
  }

  /** The agents whose runs it takes when it is free. */
  roles(): AgentName[] {
    const named = (this.cfg.roles?.trim() || DEFAULT_ROLES).split(',').map((r) => r.trim());
    return ROLES.filter((r) => named.includes(r));
  }

  launchEnv(): Record<string, string> {
    const effort = this.cfg.effort?.trim() || 'high';
    // Codex's own names; an agent's Claude effort setting doesn't carry over.
    const price = (v: string | undefined, fallback: number) => String(Number.isFinite(Number(v)) && v?.trim() ? Math.max(0, Number(v)) : fallback);
    return {
      CODEX_HOME: '/codex',
      CODEX_BIN: '/codex/cli/node_modules/.bin/codex',
      CODEX_EFFORT: EFFORTS.includes(effort) ? effort : 'high',
      CODEX_PRICE_INPUT: price(this.cfg.priceInput, DEFAULT_PRICES.input),
      CODEX_PRICE_CACHED: price(this.cfg.priceCached, DEFAULT_PRICES.cached),
      CODEX_PRICE_OUTPUT: price(this.cfg.priceOutput, DEFAULT_PRICES.output),
    };
  }

  /** The agent image's entrypoint only knows Claude Code, so a Codex step brings its own. */
  step(kind: 'run' | 'probe'): StepOverride {
    const install = `[ -x "$CODEX_BIN" ] || npm install --silent --no-audit --no-fund --prefix /codex/cli @openai/codex@${CODEX_VERSION} >&2`;
    const go = kind === 'run' ? 'cd /work/repo && EFFORT="$CODEX_EFFORT" exec node /tmp/codex-run.mjs' : 'exec node /tmp/codex-run.mjs probe';
    return {
      entrypoint: ['bash', '-c'],
      // The adapter is passed in the environment: a probe has no volume to put a file on.
      cmd: [`set -e; printf '%s' "$CODEX_ADAPTER" > /tmp/codex-run.mjs; unset CODEX_ADAPTER; ${install}; ${go}`],
      env: { CODEX_ADAPTER: ADAPTER },
      mounts: [{ volume: this.cfg.volume?.trim() || DEFAULT_VOLUME, target: '/codex' }],
    };
  }
}
