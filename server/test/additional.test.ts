import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ALSO_PREPARE, ALSO_PUBLISH } from '../src/additional.ts';

const hasGit = spawnSync('git', ['--version']).status === 0;
const SCRIPT = path.resolve(import.meta.dirname, '../../agent/entrypoint.sh');
const BRANCH = 'workshop/1-test';

describe.skipIf(!hasGit)('additional repositories: prepare and publish (real git)', () => {
  let dir: string;
  let work: string;
  const git = (cwd: string, ...args: string[]) => {
    const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
    return r.stdout.trim();
  };
  const remote = (name: string) => path.join(dir, `${name}.git`);
  const also = (name: string) => path.join(work, 'also', name);
  /** Runs a step the way the runner does: `bash -c <script> <step>`, with the image's entrypoint standing in for workshop-agent. */
  const step = (script: string, name: string, env: Record<string, string>) =>
    spawnSync('bash', ['-c', script, name], {
      encoding: 'utf8',
      env: { ...process.env, WORKSHOP_AGENT: path.join(dir, 'agent'), WORKSHOP_DIR: work, REPO_URL: remote('app'), CLEAN_URL: 'https://example.invalid/me/app.git', PUSH_URL: remote('app'), BRANCH, BASE_BRANCH: 'main', MERGE_BASE: '1', GIT_NAME: 't', GIT_EMAIL: 't@t', ...env },
    });
  const prepare = () =>
    step(ALSO_PREPARE, 'prepare', { ALSO: [`lib\t${remote('lib')}\thttps://example.invalid/me/lib.git\tmain\t1`, `docs\t${remote('docs')}\thttps://example.invalid/me/docs.git\ttrunk\t0`].join('\n') });
  const publish = () => step(ALSO_PUBLISH, 'publish', { ALSO_PUSH: `lib\tme/lib\t${remote('lib')}\tmain` });
  const reports = (out: string) => out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const commit = (cwd: string, file: string, text: string) => {
    fs.writeFileSync(path.join(cwd, file), text);
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '-m', `edit ${file}`);
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'also-'));
    work = path.join(dir, 'work');
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(dir, 'agent'), `#!/usr/bin/env bash\nexec bash "${SCRIPT}" "$@"\n`, { mode: 0o755 });
    for (const [name, base] of [['app', 'main'], ['lib', 'main'], ['docs', 'trunk']]) {
      git(dir, 'init', '-q', '--bare', '-b', base, remote(name));
      const seed = path.join(dir, `seed-${name}`);
      git(dir, 'clone', '-q', remote(name), seed);
      git(seed, 'checkout', '-q', '-B', base);
      commit(seed, 'README.md', name);
      git(seed, 'push', '-q', 'origin', base);
    }
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('checks each one out beside the repository: the ticket branch where agents may change it, the default branch otherwise', () => {
    const r = prepare();
    expect(r.status, r.stderr).toBe(0);
    expect(git(path.join(work, 'repo'), 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(BRANCH);
    expect(git(also('lib'), 'rev-parse', '--abbrev-ref', 'HEAD')).toBe(BRANCH);
    expect(git(also('docs'), 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('HEAD'); // detached at its default branch
    expect(fs.readFileSync(path.join(also('docs'), 'README.md'), 'utf8')).toBe('docs');
    // No token is left in the workspace: the remote is the clean URL.
    expect(git(also('lib'), 'remote', 'get-url', 'origin')).toBe('https://example.invalid/me/lib.git');
  });

  it('pushes only a repository the agent changed, and reports each', () => {
    prepare();
    commit(path.join(work, 'repo'), 'a.txt', 'a');
    let r = publish();
    expect(r.status, r.stderr).toBe(0);
    expect(reports(r.stdout)).toEqual([{ also: 'me/lib', ahead: 0 }, expect.objectContaining({ ahead: 1 })]);
    expect(spawnSync('git', ['rev-parse', '--verify', '-q', `refs/heads/${BRANCH}`], { cwd: remote('lib') }).status).not.toBe(0);

    commit(also('lib'), 'b.txt', 'b');
    fs.writeFileSync(path.join(also('lib'), 'left.txt'), 'uncommitted'); // kept, as in the repository itself
    commit(also('docs'), 'c.txt', 'never pushed');
    r = publish();
    expect(r.status, r.stderr).toBe(0);
    const tip = git(remote('lib'), 'rev-parse', `refs/heads/${BRANCH}`);
    expect(reports(r.stdout)[0]).toEqual({ also: 'me/lib', ahead: 2, after: tip });
    expect(git(remote('lib'), 'show', `${BRANCH}:left.txt`)).toBe('uncommitted');
    expect(git(remote('docs'), 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/trunk');

    // A later run starts from the pushed branch and adds to it.
    fs.rmSync(work, { recursive: true });
    fs.mkdirSync(work);
    prepare();
    expect(git(also('lib'), 'rev-parse', 'HEAD')).toBe(tip);
    commit(also('lib'), 'd.txt', 'd');
    r = publish();
    expect(reports(r.stdout)[0]).toMatchObject({ also: 'me/lib', ahead: 3 });
  });

  it("a repository that can't be pushed is reported and doesn't stop the ticket's own push", () => {
    prepare();
    commit(path.join(work, 'repo'), 'a.txt', 'a');
    commit(also('lib'), 'b.txt', 'b');
    const r = step(ALSO_PUBLISH, 'publish', { ALSO_PUSH: `lib\tme/lib\t${path.join(dir, 'missing.git')}\tmain` });
    expect(r.status, r.stderr).toBe(0);
    expect(reports(r.stdout)).toEqual([{ also: 'me/lib', failed: true }, expect.objectContaining({ ahead: 1 })]);
  });
});
