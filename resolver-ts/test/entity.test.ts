import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { checkKey, entityId, entityKey, entityTarget, loadDefinitions, permalink, readVote, resolve, toHex, voteScript, type Direction, type KeyProblem } from '../src/index.ts';
import { demo, load } from './demo.ts';

interface Cases {
    networks: string[];
    key: { address: string; key: string; page?: true }[];
    none: { address: string; why: string }[];
    forgery: string[];
    id: { key: string; id: string }[];
    bad_key: { key: string; reason: KeyProblem }[];
    chain: { key: string; direction: Direction; script: string }[];
}
const read = (path: string): unknown => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));
const cases = read('entities/vectors.json') as Cases;
const defs = load(...cases.networks.map((id) => read(`networks/${id}/network.json`)));

test('every group of entities/vectors.json has cases', () => {
    assert.deepEqual(Object.keys(cases), ['about', 'networks', 'key', 'none', 'forgery', 'id', 'bad_key', 'chain']);
    for (const [group, rows] of Object.entries(cases)) assert.ok(rows.length >= 2, group);
});

test('the key of an address', () => {
    for (const { address, key, page = false } of cases.key) {
        assert.deepEqual(entityKey(defs, address), { key, scheme: key.split(':')[0], page }, address);
        assert.equal(checkKey(key), null, key);
        assert.equal(resolve(defs, address).result, 'not_a_network', `${address}: an entity is never the answer of resolve`);
    }
});

test('an address without a key', () => {
    for (const { address, why } of cases.none) assert.equal(entityKey(defs, address), null, `${address}: ${why}`);
    for (const address of cases.forgery) assert.equal(entityKey(defs, address), null, address);
    for (const x of [undefined, null, 1, {}, ['https://example.com/']]) assert.equal(entityKey(defs, x as string), null);
    assert.equal(entityKey(defs, `https://example.com/${'a'.repeat(2028)}`)?.key, 'dns:example.com');
    assert.equal(entityKey(defs, `https://example.com/${'a'.repeat(2029)}`), null, 'over 2048 characters');
});

test('no host of a network has a key, nor its site, whatever its state and wherever it comes from', () => {
    const hosts = defs.networks.flatMap((n) => n.hosts);
    assert.ok(hosts.length > 10);
    for (const host of hosts) for (const address of [host, `www.${host}`, `any.other.${host}`]) assert.equal(entityKey(defs, `https://${address}/`), null, address);
    // The same addresses, when nobody told the function about the networks.
    for (const host of hosts) assert.equal(entityKey(load(), `https://${host}/`)?.scheme, 'dns', host);
    const { definitions } = loadDefinitions([], [demo({ status: 'proposed', rank: { name: 'demo', byte: null, named_from: null, layout: 'plain' } })]);
    assert.equal(definitions.networks[0]?.outside, true);
    assert.equal(entityKey(definitions, 'https://m.demo.example/'), null);
});

test('definitions that loadDefinitions did not make are an error, also with a bad address', () => {
    for (const made of [{ networks: [] }, { networks: defs.networks }, { ...defs }]) for (const address of ['https://t.me/example_channel/4242', 'https://example.com/', '']) assert.throws(() => entityKey(made, address), TypeError);
});

test('the id of a key', () => {
    for (const { key, id } of cases.id) {
        assert.equal(checkKey(key), null, key);
        assert.equal(entityId(key), id, key);
    }
});

test('a key that is not one, and why', () => {
    for (const { key, reason } of cases.bad_key) {
        assert.equal(checkKey(key), reason, key);
        assert.equal(entityId(key), null, key);
        assert.equal(entityTarget(key), null, key);
    }
    for (const x of [undefined, null, 1, {}]) assert.equal(checkKey(x as string), 'scheme');
});

test('the hash, at every length a key can have', () => {
    const letters = 'abcdefghijklmnopqrstuvwxyz234567';
    for (let length = 7; length <= 200; length++) {
        // Labels of 60 letters, the last one without a digit.
        const key = `dns:${Array.from({ length: length - 4 }, (_, i) => (i % 61 === 60 && i < length - 6 ? '.' : letters[(i * 7 + length) % 26])).join('').replace(/^(.)./, '$1.')}`;
        assert.equal(checkKey(key), null, key);
        const digest = createHash('sha256').update(`lotus-entity-v1\0${key}`, 'latin1').digest();
        let bits = [...digest.subarray(0, 16)].map((b) => b.toString(2).padStart(8, '0')).join('');
        bits += '00';
        assert.equal(entityId(key), bits.match(/.{5}/g)?.map((b) => letters[parseInt(b, 2)]).join(''), key);
    }
});

test('the target of a key, and its vote', () => {
    assert.deepEqual(entityTarget('wd:Q243'), { network: 'entity', number: 6, kind: 'entity', profile: '35wicsrcclf4w33gvcrhn2k64i', post: null, claimed: [], key: 'wd:Q243' });
    for (const { key, direction, script } of cases.chain) {
        const target = entityTarget(key)!;
        const bytes = voteScript(target, direction)!;
        assert.equal(toHex(bytes), script, key);
        assert.deepEqual(readVote(bytes), { direction, number: 6, profile: entityId(key), post: null });
        assert.equal(permalink(defs, target as never), null, 'no network definition knows it');
    }
});

test('register.json gives entity the number that the target has', () => {
    const { networks } = JSON.parse(readFileSync(new URL('../../register.json', import.meta.url), 'utf8')) as { networks: { id: string; number: number }[] };
    assert.equal(networks.find((n) => n.id === 'entity')?.number, entityTarget('wd:Q243')?.number);
});
