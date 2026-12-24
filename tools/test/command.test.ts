import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { readTree } from '../lib/tree.ts';
import { TREE } from './tree.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));

/** A copy of the repository in a folder of its own, thrown away after `use`. */
function copy(use: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), 'lotus-networks-'));
    try {
        for (const part of ['resolver-ts', 'spec', 'tools', 'package.json']) cpSync(join(root, part), join(dir, part), { recursive: true });
        cpSync(fileURLToPath(TREE), dir, { recursive: true });
        symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
        use(dir);
    } finally {
        rmSync(dir, { recursive: true });
    }
}
const run = (program: string, args: string[], cwd: string, env: NodeJS.ProcessEnv = {}) => spawnSync(program, args, { cwd, encoding: 'utf8', env: { ...process.env, ...env } });

test('the check says what it compared with, and why when it compared with nothing', () => copy((dir) => {
    const check = (env?: NodeJS.ProcessEnv, ...args: string[]) => run(process.execPath, ['tools/check.ts', ...args], dir, env);
    const none = check({ GIT_CEILING_DIRECTORIES: tmpdir() });
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /NOT compared with an earlier state: .*not a git repository/);
    assert.match(check({ PATH: dir }).stdout, /NOT compared with an earlier state: .*git.*ENOENT/);

    const git = (...args: string[]) => { const r = run('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', ...args], dir); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
    git('init', '-q');
    git('add', 'package.json');
    git('commit', '-q', '-m', 'without networks');
    const empty = git('rev-parse', 'HEAD');
    git('add', 'networks', 'register.json', 'REGISTER.md');
    git('commit', '-q', '-m', 'with networks');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    assert.match(check().stdout, new RegExp(`compared with ${git('rev-parse', 'HEAD').slice(0, 12)}, the commit you are on`));
    const moved = check({}, '--base', empty);
    assert.equal(moved.status, 1);
    assert.match(moved.stderr, /no networks/);
    // A case that is gone, an unknown commit.
    const file = join(dir, 'networks/twitter/vectors.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace(/ {4}\{ "address": "https:\/\/x\.com\/a", .*\n/, ''));
    for (const args of [[], ['--base', 'HEAD']]) {
        const gone = check({}, ...args);
        assert.equal(gone.status, 1);
        assert.match(gone.stderr, /https:\/\/x\.com\/a: the case was removed/);
    }
    assert.equal(check({}, '--base', 'nothing').status, 2);
}));

test('a folder of networks/ that is only a link is refused, with its path', () => copy((dir) => {
    mkdirSync(join(dir, 'elsewhere'));
    symlinkSync(join(dir, 'elsewhere'), join(dir, 'networks', 'linked'));
    assert.throws(() => readTree(new URL(`file://${dir}/`)), { message: /networks\/linked: must be a plain file or folder/ });
}));

test('on GitHub the notes for the reviewers are shown on the pull request, one line each', () => copy((dir) => {
    const check = (env: NodeJS.ProcessEnv) => run(process.execPath, ['tools/check.ts'], dir, { GIT_CEILING_DIRECTORIES: tmpdir(), ...env }).stdout.split('\n').filter((l) => l.startsWith('::'));
    assert.deepEqual(check({ GITHUB_ACTIONS: '' }), []);
    const notes = check({ GITHUB_ACTIONS: 'true' });
    assert.ok(notes.length > 0);
    for (const n of notes) assert.match(n, /^::warning file=networks\/[a-z-]+\/network\.json,title=For the reviewers::[^%]+$/);
}));

test('a text of a file cannot write a line of its own in the output', () => copy((dir) => {
    const file = join(dir, 'networks/twitter/network.json');
    writeFileSync(file, readFileSync(file, 'utf8').replace('"spec": 1,', '"spec": 1, "x\\n::error::y": 1,'));
    const { stdout, stderr } = run(process.execPath, ['tools/check.ts'], dir, { GIT_CEILING_DIRECTORIES: tmpdir(), GITHUB_ACTIONS: 'true' });
    assert.match(stderr, /unknown field/);
    assert.ok(!`${stdout}${stderr}`.split('\n').some((l) => l.startsWith('::error')), stderr);
}));

test('the first commit of a repository has nothing before it', () => copy((dir) => {
    const { status, stdout } = run(process.execPath, ['tools/check.ts', '--base', '0'.repeat(40)], dir);
    assert.equal(status, 0);
    assert.match(stdout, /NOT compared with an earlier state: there is none before this push/);
}));

test('a run without a test file is not a green one', () => copy((dir) => {
    for (const folder of ['resolver-ts/test', 'tools/test']) {
        rmSync(join(dir, folder), { recursive: true });
        mkdirSync(join(dir, folder));
    }
    const { status, stderr } = run(process.execPath, ['tools/test.ts'], dir);
    assert.equal(status, 1);
    assert.match(stderr, /resolver-ts\/test: no test file/);
}));
