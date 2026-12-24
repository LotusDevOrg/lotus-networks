import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkFolder } from '../lib/check-tree.ts';
import { newNetwork } from '../lib/new-network.ts';
import { networkIds } from '../lib/tree.ts';
import { TREE, tree as known } from './tree.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const answered = (files: { network: string; vectors: string }, network: string, vectors: string) => ({
    network: files.network.replace('"post": "{number}" }', `"post": "{number}", ${network} }`),
    vectors: files.vectors.replace('"post": "42", ', `"post": "42", ${vectors}, `).replace('"address": "https://social.example/alice/42",\n', `"address": "https://social.example/alice/42",\n      ${vectors},\n`),
});

test('the new files leave one question open, and the check asks it', async () => {
    const { problems } = await checkFolder(newNetwork('social', 'social.example', known), known);
    assert.ok(problems.some((p) => /targets\.0\.claimed: missing.*does the site check/.test(p)), problems.join('\n'));
    assert.deepEqual(problems.filter((p) => !p.includes('claimed')), []);
});

test('with the answer, everything passes', async () => {
    const files = newNetwork('social', 'social.example', known);
    const { problems, cases } = await checkFolder(answered(files, '"claimed": [], "bound": "site_refuses"', '"claimed": []'), known);
    assert.deepEqual(problems, []);
    assert.ok(cases > 30, String(cases));
    const claims = await checkFolder(answered(files, '"claimed": ["profile"]', '"claimed": ["profile"]'), known);
    assert.deepEqual(claims.problems.filter((p) => !/the group "claimed" is missing/.test(p)), []);
    assert.equal(claims.problems.length, 1);
});

test('a network the register knows gets its number and its name', async () => {
    const { network } = newNetwork('facebook', 'social.example', known);
    const d = JSON.parse(network) as { rank: { byte: number; name: string }; status: string };
    assert.deepEqual([d.rank.byte, d.rank.name, d.status], [8, 'facebook', 'reserved']);
});

test('an id or a host that cannot be used is refused before anything is written', () => {
    assert.throws(() => newNetwork('twitter', 'social.example', known), /twitter is here already/);
    assert.throws(() => newNetwork('Social', 'social.example', known), /id: /);
    assert.throws(() => newNetwork('../social', 'social.example', known), /id: /);
    assert.throws(() => newNetwork('social', 'x.com', known), /the host x\.com/);
    for (const host of ['https://social.example', 'social.example/', '*.social.example', 'localhost', 'Social.example']) assert.throws(() => newNetwork('social', host, known), /hosts\.0: /, host);
});

test('the commands: two files, never over existing ones; and what to do without the packages', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lotus-networks-'));
    try {
        for (const part of ['resolver-ts', 'spec', 'tools', 'package.json']) cpSync(join(root, part), join(dir, part), { recursive: true });
        cpSync(fileURLToPath(TREE), dir, { recursive: true });
        const run = (tool: string, ...args: string[]) => spawnSync(process.execPath, [join(dir, 'tools', tool), ...args], { cwd: tmpdir(), encoding: 'utf8' });
        const made = run('new-network.ts', 'social', 'social.example');
        assert.equal(made.status, 0, made.stderr);
        assert.match(made.stdout, /Does the site check/);
        assert.deepEqual(readdirSync(join(dir, 'networks/social')).sort(), ['network.json', 'vectors.json']);
        const before = readFileSync(join(dir, 'networks/social/network.json'), 'utf8');
        for (const args of [['social', 'other.example'], ['social'], [], ['other', 'other.example', 'more']]) assert.equal(run('new-network.ts', ...args).status, 2, args.join(' '));
        assert.equal(readFileSync(join(dir, 'networks/social/network.json'), 'utf8'), before);
        assert.deepEqual(readdirSync(join(dir, 'networks')).sort(), [...networkIds(known), 'social'].sort());
        const check = run('check.ts');
        assert.equal(check.status, 2);
        assert.match(check.stderr, /npm ci --ignore-scripts/);
    } finally {
        rmSync(dir, { recursive: true });
    }
});
