import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkFolder } from '../lib/check-tree.ts';
import { readsLike, type NameGroup } from '../lib/names.ts';
import { tree as known } from './tree.ts';

const root = new URL('../../', import.meta.url);
interface Files { network: string; vectors: string }

/** YouTube's two files under another name, as a definition of someone else's repository. */
function folder(...edits: [string, string][]): Files {
    const own = (file: string): string => (known.files.get(`networks/youtube/${file}`) ?? '')
        .replaceAll('youtube.com', 'videos.example').replaceAll('YOUTUBE.COM', 'VIDEOS.EXAMPLE').replaceAll('youtu.be', 'v.example').replaceAll('"youtube"', '"videos"').replace('"YouTube"', '"Videos"').replace('"byte": 10', '"byte": 240')
        .replaceAll('01010a', '0101f0').replaceAll('51010a', '5101f0').replaceAll('00010a', '0001f0');
    let network = own('network.json');
    for (const [from, to] of edits) {
        assert.ok(network.includes(from), from);
        network = network.replace(from, to);
    }
    return { network, vectors: own('vectors.json') };
}
async function finds(files: Files, ...expected: RegExp[]): Promise<void> {
    const { problems } = await checkFolder(files, known);
    for (const e of expected) assert.ok(problems.some((p) => e.test(p)), `no problem like ${e} in:\n${problems.join('\n') || '(none)'}`);
}

test('a definition of another repository passes with a number for tests, or without a number', async () => {
    assert.deepEqual((await checkFolder(folder(), known)).problems, []);
    const { network, vectors } = folder(['"byte": 240', '"byte": null']);
    const without = JSON.parse(vectors) as Record<string, unknown>;
    delete without['chain'];
    const { problems, cases } = await checkFolder({ network, vectors: JSON.stringify(without) }, known);
    assert.deepEqual(problems, []);
    assert.ok(cases > 50, String(cases));
});

test('it takes nothing of a known network: id, names, host', async () => {
    for (const id of ['twitter', 'nostr', 'lotus', 'poker', 'localbusiness', 'entity', 'facebook', 'fr-president-2027']) await finds(folder(['"id": "videos"', `"id": "${id}"`]), new RegExp(`network\\.json: id "${id}" is the network`));
    for (const id of ['nostr', 'facebook', 'entity']) await finds(folder(['"name": "videos"', `"name": "${id}"`]), new RegExp(`network\\.json: rank\\.name "${id}" is the network ${id}`));
    for (const name of ['You Tube', 'youtube.', 'NOSTR', 'Face-book', 'telegram']) await finds(folder(['"name": "Videos"', `"name": "${name}"`]), /network\.json: name ".*" is the name of (youtube|nostr|facebook|telegram)/);
    // An id and a RANK name are names too.
    for (const id of ['you-tube', 'yout-ube', 'te1egram']) await finds(folder(['"id": "videos"', `"id": "${id}"`]), new RegExp(`network\\.json: id "${id}" is the name of (youtube|telegram)`));
    await finds(folder(['"name": "videos"', '"name": "you-tube"']), /network\.json: rank\.name "you-tube" is the name of youtube/);
    for (const name of ['Y0uTube', 'TeIegram', 'Twltter', 'X.com', 'twitter.com', 't.me', '...']) await finds(folder(['"name": "Videos"', `"name": "${name}"`]), /network\.json: name ".*" (is the name of (youtube|twitter|telegram)|has no letter)/);
    for (const name of ['Y\u043euTube', '\u0425', 'Vid\u00e9os', 'Videos\u3164']) await finds(folder(['"name": "Videos"', `"name": "${name}"`]), /network\.json: name .* ASCII/);
    await finds(folder(['"name": "Videos"', '"name": "Videos of everybody and for everyone"']), /network\.json: name .* at most 32 characters/);
    await finds(folder(['"v.example"]', `"v.example", ${Array.from({ length: 6 }, (_, i) => `"h${i}.example"`).join(', ')}]`]), /network\.json: hosts: at most 8/);
});

test('its names are read as people read them (conformance/names.json)', async () => {
    const { taken, free, no_name, beside } = JSON.parse(readFileSync(new URL('conformance/names.json', root), 'utf8')) as { taken: [string, string][]; free: string[]; no_name: string[]; beside: { known: string; is: NameGroup; taken: string[]; free: string[] }[] };
    const named = (name: string): Files => folder(['"name": "Videos"', `"name": ${JSON.stringify(name)}`]);
    for (const [name, network] of taken) await finds(named(name), new RegExp(`^network\\.json: name ".*" (is|holds) the name of ${network}$`));
    for (const name of free) assert.deepEqual((await checkFolder(named(name), known)).problems, [], name);
    for (const name of no_name) await finds(named(name), /^network\.json: (schema: |name[ :])/);
    for (const { known, is, ...names } of beside) {
        for (const name of names.taken) assert.notEqual(readsLike(name, known, is), null, name);
        for (const name of names.free) assert.equal(readsLike(name, known, is), null, name);
    }
    for (const id of ['te1egram', 'tvvitter', 'you-tube-official', 'the-x']) await finds(folder(['"id": "videos"', `"id": "${id}"`]), new RegExp(`network\\.json: id "${id}" (is|holds) the name of (telegram|twitter|youtube)`));
});

test('its hosts are on no site of a known network', async () => {
    const { no_host } = JSON.parse(readFileSync(new URL('conformance/hosts.json', root), 'utf8')) as { no_host: string[] };
    for (const host of ['t.me', 'pro.x.com', 'ads.twitter.com', 'music.youtube.com', 'youtube.com', 'a.b.t.me']) await finds(folder(['"v.example"]', `"v.example", "${host}"]`]), new RegExp(`network\\.json: the host ${host.replaceAll('.', '\\.')} is on the site of (twitter|telegram|youtube)`));
    for (const host of no_host) await finds(folder(['"v.example"]', `"v.example", ${JSON.stringify(host)}]`]), /network\.json: (schema|hosts)/);
});

test('it has no number, or one for tests, whatever its id', async () => {
    for (const byte of [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 200, 239]) await finds(folder(['"byte": 240', `"byte": ${byte}`]), /network\.json: rank\.byte must be null, or a number for tests/);
    for (const status of ['active', 'frozen']) await finds(folder(['"status": "proposed"', `"status": "${status}"`]), new RegExp(`network\\.json: status is ${status}`));
    // The way in that was open: the id of a network of the register brought its number with it.
    const poll = folder(['"id": "videos"', '"id": "fr-president-2027"'], ['"name": "videos"', '"name": "fr-president-2027"'], ['"byte": 240', '"byte": 9'], ['"status": "proposed"', '"status": "active"']);
    await finds(poll, /id "fr-president-2027" is the network/, /rank\.byte must be null/, /status is active/);
});

test('mistakes inside the two files are found as in the repository', async () => {
    await finds(folder(['"spec": 1,', '"spec": 1, "note": 1,']), /^network\.json: schema/, /^network\.json: note: unknown field/);
    await finds({ ...folder(), vectors: '{' }, /^vectors\.json: not JSON/);
    await finds({ ...folder(), vectors: folder().vectors.replace('"network": "videos"', '"network": "x"') }, /^vectors\.json: network must be "videos"/);
    await finds({ ...folder(), vectors: folder().vectors.replace('"https://v.example/Example-idQ/"', '"https://v.example/Example-idA/"') }, /^vectors\.json: same https:\/\/v\.example\/Example-idA\/: /);
});

test('the command: a folder anywhere, other files in it ignored, nothing written', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lotus-networks-'));
    try {
        const { network, vectors } = folder();
        writeFileSync(join(dir, 'network.json'), network);
        writeFileSync(join(dir, 'vectors.json'), vectors);
        writeFileSync(join(dir, 'manifest.json'), '{}');
        const run = (...args: string[]) => spawnSync(process.execPath, [fileURLToPath(new URL('tools/check.ts', root)), ...args], { cwd: dir, encoding: 'utf8' });
        const good = run('.');
        assert.equal(good.status, 0, good.stderr);
        assert.match(good.stdout, /No problem found/);
        assert.deepEqual(readdirSync(dir).sort(), ['manifest.json', 'network.json', 'vectors.json']);
        writeFileSync(join(dir, 'network.json'), network.replace('"spec": 1', '"spec": 2'));
        assert.equal(run(dir).status, 1);
        rmSync(join(dir, 'vectors.json'));
        const missing = run(dir);
        assert.equal(missing.status, 2);
        assert.match(missing.stderr, /vectors\.json/);
        assert.notEqual(run('.', dir).status, 0);
    } finally {
        rmSync(dir, { recursive: true });
    }
});

test('a file that cannot be read is told once, with its name', async () => {
    for (const [to, says] of [['"spec": 1', /^network\.json: not JSON: /], ['"spec": 1, "sp\\u0065c": 1,', /^network\.json: "spec" stands twice in an object, at spec$/]] as const) {
        const { problems } = await checkFolder(folder(['"spec": 1,', to]), known);
        assert.equal(problems.length, 1, problems.join('\n'));
        assert.match(problems[0] ?? '', says);
    }
    const dir = mkdtempSync(join(tmpdir(), 'lotus-networks-'));
    try {
        const { network, vectors } = folder();
        for (const [files, says] of [
            [{ 'network.json': Buffer.from(network.replace('"Videos"', '"Vid\u00e9os"'), 'latin1'), 'vectors.json': vectors }, /network\.json: not UTF-8/],
            [{ 'network.json': network, 'vectors.json': `\ufeff${vectors}` }, /vectors\.json: not JSON: /],
        ] as const) {
            for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
            const { status, stdout, stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('tools/check.ts', root)), dir], { encoding: 'utf8' });
            assert.notEqual(status, 0, stdout);
            assert.match(stderr, says);
        }
    } finally {
        rmSync(dir, { recursive: true });
    }
});
