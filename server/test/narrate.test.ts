import { describe, expect, it } from 'vitest';
import { narratePrompt, parseNarration } from '../src/scheduler/narrate.ts';

describe('summarising what agents are doing', () => {
  it('numbers the agents from 1 and shows each one its ticket, its last line and its steps', () => {
    const prompt = narratePrompt([
      { label: 'Implementation', ticket: '#7 Add a dark mode', minutes: 12, steps: ['Read: src/theme.css', 'says: The toggle is wired; running the tests.'] },
      { label: 'Design', ticket: '#9 Search', minutes: 3, before: 'Reading how the index is built.', steps: ['Bash: List the indexers (ls src/index)'] },
    ]);
    expect(prompt).toContain('## Agent 1: Implementation, 12 min in\nTicket: #7 Add a dark mode\nLatest steps:\n- Read: src/theme.css');
    expect(prompt).toContain('## Agent 2: Design, 3 min in\nTicket: #9 Search\nYour last line for it: Reading how the index is built.\nLatest steps:');
  });

  it('reads one sentence per numbered line and ignores anything else', () => {
    const said = parseNarration('Here you go:\n1: Wiring the dark mode toggle and running the tests.\n\nAgent 2. Working out how search should index tickets.\nnot a line');
    expect([...said]).toEqual([
      [1, 'Wiring the dark mode toggle and running the tests.'],
      [2, 'Working out how search should index tickets.'],
    ]);
  });
});
