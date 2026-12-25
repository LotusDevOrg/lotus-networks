import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { asWritten, BOUND, CLAIMED, CODECS, DECODES, KINDS, loadDefinitions, REASONS, resolve, sameSite } from '../src/index.ts';
import { badDefinitions } from '../../conformance/definitions.ts';
import { demo } from './demo.ts';

const A = 'https://demo.example/@alice';
const rank = (r: object = {}) => ({ rank: { name: 'other', byte: 241, named_from: null, layout: 'plain', ...r } });
const other = (change: object = {}, host = 'other.example') => JSON.parse(JSON.stringify(demo({ id: 'other', ...rank(), ...change })).replaceAll('demo.example', host)) as Record<string, unknown>;

test('a good definition loads, from an object or from its JSON text', () => {
    for (const d of [demo(), JSON.stringify(demo())]) {
        const { definitions, errors } = loadDefinitions([d]);
        assert.deepEqual(errors, []);
        assert.deepEqual(definitions.networks, [{ id: 'demo', name: 'Demo', status: 'active', number: 240, rankName: 'demo', namedFrom: null, hosts: ['demo.example', 'www.demo.example', 'go.demo.example'], kinds: ['post', 'profile', 'channel', 'message'], attributes: ['data-view', 'data-post'], outside: false }]);
    }
});

test('a name in all 11 languages; a proposed network without a number', () => {
    const name = Object.fromEntries(['en', 'fr', 'de', 'es', 'it', 'ru', 'zh', 'fil', 'tl', 'ceb', 'id'].map((l) => [l, `Demo ${l}`]));
    const { definitions, errors } = loadDefinitions([demo({ name, status: 'proposed', rank: { name: 'demo', byte: null, named_from: '1.2.3', layout: 'plain' } })]);
    assert.deepEqual(errors, []);
    assert.deepEqual(definitions.networks[0]?.name, name);
    assert.equal(definitions.networks[0]?.number, null);
    assert.equal(definitions.networks[0]?.namedFrom, '1.2.3');
});

test('one mistake refuses the whole definition, says where, and refuses only that one', () => {
    const bad = badDefinitions();
    assert.ok(bad.length > 100);
    for (const { why, at, definition } of bad) {
        const { definitions, errors } = loadDefinitions([definition, other()]);
        assert.deepEqual(errors.map((e) => e.index), [0], why);
        assert.ok(errors[0]!.message.startsWith(at), `${why}: expected ${at}, got "${errors[0]!.message}"`);
        assert.deepEqual(definitions.networks.map((n) => n.id), ['other'], why);
        assert.deepEqual(resolve(definitions, A), { result: 'not_a_network' }, why);
    }
});

test('what is not a definition at all is refused', () => {
    for (const x of ['', '{', 'null', '[]', null, undefined, 1, [], Symbol('x'), '{"spec":1}']) {
        const { definitions, errors } = loadDefinitions([x]);
        assert.equal(errors.length, 1);
        assert.deepEqual(definitions.networks, []);
    }
});

test('a JSON text in which a name stands twice in one object is refused: a reader could see the other value', () => {
    const text = JSON.stringify(demo());
    for (const [from, to, says] of [
        ['"spec":1', '"spec":1,"spec":1', '"spec" stands twice in an object, at spec'],
        ['"claimed":["profile"]', '"claimed":[],"claimed":["profile"]', '"claimed" stands twice in an object, at targets.'],
        ['"min":2', '"min":1,"m\\u0069n":2', '"min" stands twice in an object, at vars.user.min'],
    ] as const) {
        assert.ok(text.includes(from), from);
        const { definitions, errors } = loadDefinitions([text.replace(from, to), other()]);
        assert.deepEqual([errors.length, errors[0]?.index, definitions.networks.map((n) => n.id)], [1, 0, ['other']]);
        assert.ok(errors[0]!.message.startsWith(says), errors[0]!.message);
    }
});

test('a definition that cannot even be read does not stop the others', () => {
    const trap = Object.defineProperty({}, 'spec', { enumerable: true, get() { throw new RangeError('too deep'); } });
    const huge = demo();
    (huge['targets'] as { path: string[] }[])[0]!.path = Array.from({ length: 200000 }, () => 'a');
    for (const bad of [trap, huge, JSON.stringify(huge)]) {
        const { definitions, errors } = loadDefinitions([bad, other()]);
        assert.deepEqual([errors.map((e) => e.index), definitions.networks.map((n) => n.id)], [[0], ['other']]);
    }
});

test('names from the language itself are not parts, kinds or fields', () => {
    const text = JSON.stringify(demo());
    for (const [from, to] of [
        ['"@{user}"]', '"@{constructor}"]'],
        ['{"spec"', '{"__proto__":{},"spec"'],
        ['"permalink":{', '"permalink":{"__proto__":"https://demo.example/@{user}",'],
        ['"kind":"profile"', '"kind":"toString"'],
    ] as const) {
        assert.ok(text.includes(from));
        assert.equal(loadDefinitions([text.replace(from, to)]).errors.length, 1, to);
    }
});

test('two networks that claim one host, id, number or RANK name are both refused', () => {
    for (const second of [
        other({ id: 'demo' }), other(rank({ byte: 240 })), other(rank({ name: 'demo' })),
        { ...other(), hosts: ['other.example', 'www.other.example', 'go.other.example', 'www.demo.example'] },
    ]) {
        const third = other({ id: 'third', ...rank({ name: 'third', byte: 242 }) }, 'third.example');
        const { definitions, errors } = loadDefinitions([demo(), second, third]);
        assert.deepEqual(errors.map((e) => e.index), [0, 1]);
        assert.deepEqual(definitions.networks.map((n) => n.id), ['third']);
        assert.deepEqual(resolve(definitions, A), { result: 'not_a_network' });
    }
    // two proposed networks without a number do not collide
    const proposed = (d: object) => ({ ...d, status: 'proposed' });
    const { errors } = loadDefinitions([proposed(demo({ rank: { name: 'demo', byte: null, named_from: null, layout: 'plain' } })), proposed(other(rank({ byte: null })))]);
    assert.deepEqual(errors, []);
});

test('a definition from outside never stands in the place of one of ours, and has no number of the register', () => {
    const outside = (change: object = {}, host?: string) => other({ ...rank({ byte: 241 }), status: 'proposed', ...change }, host);
    const active = 'https://other.example/@alice';
    const both = loadDefinitions([demo()], [outside()]);
    assert.deepEqual(both.errors, []);
    assert.equal(resolve(both.definitions, active).result, 'target');
    for (const [bad, at] of [
        [outside({ status: 'active' }), 'status'], [outside({ status: 'frozen' }), 'status'], [outside(rank({ byte: 5 })), 'rank.byte'], [outside(rank({ byte: 239 })), 'rank.byte'],
        [outside({ name: 'D\u0435mo' }), 'name'], [outside({ name: 'x'.repeat(33) }), 'name'],
        [outside({}, 'sub.demo.example'), 'hosts.0'], [outside({}, 'demo.example'), 'hosts.0'], [{ ...outside(), hosts: [...outside()['hosts'] as string[], ...'abcdef'.split('').map((c) => `${c}.example`)] }, 'hosts'],
        [outside({ id: 'demo' }), 'another definition'], [outside(rank({ name: 'demo' })), 'another definition'],
    ] as const) {
        const { definitions, errors } = loadDefinitions([demo()], [bad]);
        assert.deepEqual([errors.map((e) => e.index), definitions.networks.map((n) => n.id)], [[1], ['demo']], JSON.stringify(errors));
        assert.ok(errors[0]!.message.startsWith(at), errors[0]!.message);
        assert.equal(resolve(definitions, A).result, 'target');
    }
    // Two from outside that claim one thing: none of them.
    assert.deepEqual(loadDefinitions([demo()], [outside(), outside({ id: 'third', ...rank({ name: 'third', byte: 242 }) })]).errors.map((e) => e.index), [1, 2]);
});

test('what a definition from outside says about its site: the same target, and the network is marked', () => {
    const { bound, add, cases } = JSON.parse(readFileSync(new URL('../../conformance/outside.json', import.meta.url), 'utf8')) as { bound: string[]; add: Record<string, { target: object; permalink: string }>; cases: { outside: boolean; add?: string; address: string; claimed: string[]; page_author?: string; author: string }[] };
    for (const b of bound) for (const c of cases) {
        const targets = (demo()['targets'] as Record<string, unknown>[]).map((t) => (Object.hasOwn(t, 'bound') || t['kind'] === 'post' ? { ...t, claimed: [], bound: b } : t));
        const more = c.add === undefined ? undefined : add[c.add]!;
        const added = more === undefined ? {} : { targets: [...targets, more.target], permalink: { ...(demo()['permalink'] as object), video: more.permalink } };
        const definition = demo({ targets, ...added, ...(c.outside ? { status: 'reserved' } : {}) });
        const { definitions, errors } = c.outside ? loadDefinitions([], [definition]) : loadDefinitions([definition]);
        assert.deepEqual(errors, []);
        assert.equal(definitions.networks[0]!.outside, c.outside);
        const r = resolve(definitions, c.address);
        assert.ok(r.result === 'target');
        assert.deepEqual(r.target.claimed, c.claimed);
        assert.equal(asWritten(definitions, r.target), c.author !== 'nothing_to_check', c.address);
        // The rest is for the app: the author link of the page can only contradict.
        const page = c.page_author === undefined ? null : resolve(definitions, c.page_author);
        const author = !asWritten(definitions, r.target) ? 'nothing_to_check' : page?.result !== 'target' ? 'as_written' : page.target.profile !== r.target.profile ? 'another_author' : 'as_written';
        assert.equal(author, c.author, `${b} ${c.address}`);
    }
});

test('as written: what the link claims, in any definition; and never what cannot be told', () => {
    const { definitions } = loadDefinitions([demo()]);
    for (const [address, expected] of [['https://demo.example/@alice/42', true], ['https://demo.example/view?u=alice&n=42', false], ['https://demo.example/@alice', false]] as const) {
        const r = resolve(definitions, address);
        assert.equal(r.result === 'target' && asWritten(definitions, r.target), expected, address);
    }
    assert.equal(asWritten(definitions, { network: 'nothing', number: null, kind: 'post', profile: 'alice', post: '42', claimed: [] }), true);
});

test('a definition from outside takes no host of ours, also when ours is refused', () => {
    // Two of ours that claim one number: both are out, and their hosts stay theirs.
    const { definitions, errors } = loadDefinitions([demo(), other(rank({ byte: 240 }))], [other({ id: 'evil', ...rank({ name: 'evil', byte: 241 }), status: 'proposed' }, 'sub.demo.example')]);
    assert.deepEqual([definitions.networks, errors.map((e) => e.index)], [[], [0, 1, 2]]);
});

test('two hosts of one site', () => {
    const { one_site, two_sites } = JSON.parse(readFileSync(new URL('../../conformance/hosts.json', import.meta.url), 'utf8')) as { one_site: [string, string][]; two_sites: [string, string][] };
    for (const [a, b] of one_site) assert.deepEqual([sameSite(a, b), sameSite(b, a)], [true, true], `${a} ${b}`);
    for (const [a, b] of two_sites) assert.deepEqual([sameSite(a, b), sameSite(b, a)], [false, false], `${a} ${b}`);
});

test('what was loaded cannot be changed from outside', () => {
    const d = demo();
    const { definitions } = loadDefinitions([d]);
    (d['hosts'] as string[]).push('late.example');
    assert.throws(() => { (definitions.networks as unknown[]).push({}); }, TypeError);
    assert.throws(() => { (definitions.networks[0]!.hosts as string[]).push('x'); }, TypeError);
    assert.deepEqual(resolve(definitions, 'https://late.example/@alice'), { result: 'not_a_network' });
});

test('the closed lists are those of kinds/ and of the schema', () => {
    const read = (f: string) => JSON.parse(readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8'));
    assert.deepEqual([...KINDS].sort(), Object.keys(read('kinds/kinds.json').kinds).sort());
    assert.deepEqual([...REASONS].sort(), Object.keys(read('kinds/reasons.json').reasons).sort());
    assert.deepEqual(Object.keys(read('kinds/reasons.json').answers).sort(), ['bad_address', 'no_link', 'no_match', 'not_a_network', 'several_targets']);
    const defs = read('spec/network.schema.json').$defs;
    assert.deepEqual([...KINDS].sort(), [...defs.kind.enum].sort());
    assert.deepEqual([...REASONS].sort(), [...defs.reason.enum].sort());
    assert.deepEqual([...CODECS].sort(), [...defs.codec.enum].sort());
    assert.deepEqual([...DECODES].sort(), [...defs.decode.enum].sort());
    assert.deepEqual([...CLAIMED].sort(), [...defs.claim.enum].sort());
    assert.deepEqual([...BOUND].sort(), [...defs.bound.enum].sort());
});

test('-0 is the number 0', () => {
    const { definitions, errors } = loadDefinitions([JSON.stringify(demo()).replace('"byte":240', '"byte":-0')]);
    assert.deepEqual(errors, []);
    assert.equal(definitions.networks[0]?.number, 0);
});

test('a number in other ways of writing it (conformance/numbers.json)', () => {
    const read = (file: string): string => readFileSync(new URL(`../../conformance/${file}`, import.meta.url), 'utf8');
    const numbers = JSON.parse(read('numbers.json')) as { whole: string[]; not_whole: string[] };
    for (const [list, expected] of [[numbers.whole, []], [numbers.not_whole, ['vars.user.max']]] as const) for (const number of list) {
        const { errors } = loadDefinitions([read('demo.json').replace('"max": 10', `"max": ${number}`)]);
        assert.deepEqual(errors.map((e) => e.message.split(': ')[0]), expected, number);
    }
});
