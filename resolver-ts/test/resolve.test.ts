import assert from 'node:assert/strict';
import { test } from 'node:test';
import { permalink, resolve, type Resolution, type Target } from '../src/index.ts';
import { goodDefinitions, inShort } from '../../conformance/definitions.ts';
import { typescript } from '../../tools/lib/engine.ts';
import { demo, load } from './demo.ts';

const defs = load(demo());
const vars = demo()['vars'] as Record<string, unknown>;
const noMatch: Resolution = { result: 'no_match', network: 'demo' };
const bad: Resolution = { result: 'bad_address' };
const post = (profile: string, n: string, claimed: Target['claimed'] = ['profile']): Resolution => ({ result: 'target', target: { network: 'demo', number: 240, kind: 'post', profile, post: n, claimed } });
const profile = (p: string): Resolution => ({ result: 'target', target: { network: 'demo', number: 240, kind: 'profile', profile: p, post: null, claimed: [] } });

test('a path gives a target; upper case is folded where the definition says so', () => {
    assert.deepEqual(resolve(defs, 'https://demo.example/@Alice/42'), post('alice', '42'));
    assert.deepEqual(resolve(defs, 'https://demo.example/@Alice'), profile('alice'));
});

test('more: extra segments only where the definition allows them', () => {
    assert.deepEqual(resolve(defs, 'https://demo.example/@alice/42/photo/1'), post('alice', '42'));
    assert.deepEqual(resolve(defs, 'https://demo.example/g/news:alice/x'), noMatch);
});

test('query parts: named ones are read once, others are ignored', () => {
    assert.deepEqual(resolve(defs, 'https://demo.example/view?u=alice&n=42'), post('alice', '42', []));
    assert.deepEqual(resolve(defs, 'https://demo.example/view?x=%20&n=42&u=alice&&=&y'), post('alice', '42', []));
    for (const q of ['u=alice', 'n=42', 'u=alice&n=42&n=42', 'u=alice&n=42&u=bob', 'u=alice&n=4%32', 'u=alice&n=42&%6e=43', 'u=alice;n=42', 'u=alice&n', 'u=alice&n=', 'u=alice&n=42=']) {
        assert.deepEqual(resolve(defs, `https://demo.example/view?${q}`), noMatch, q);
    }
});

test('two parts in one segment', () => {
    const r = resolve(defs, 'https://demo.example/g/news:Alice');
    assert.equal(r.result === 'target' && r.target.profile, 'g:news/alice');
    for (const s of ['news', 'news:', ':alice', 'news:alice:bob', 'NEWS:alice', 'news::alice']) assert.deepEqual(resolve(defs, `https://demo.example/g/${s}`), noMatch, s);
});

test('length limits, reserved words', () => {
    for (const s of ['a', 'abcdefghijk', 'login', 'LogIn', 'al-ice', '']) assert.deepEqual(resolve(defs, `https://demo.example/@${s}`), noMatch, s);
    assert.deepEqual(resolve(defs, 'https://demo.example/@abcdefghij'), profile('abcdefghij'));
});

test('a refused address says why, on the hosts it names only', () => {
    assert.deepEqual(resolve(defs, 'https://go.demo.example/AbC123'), { result: 'refused', network: 'demo', reason: 'short_link' });
    assert.deepEqual(resolve(defs, 'https://demo.example/AbC123'), noMatch);
});

test('refuse wins over targets', () => {
    const d = load(demo({ refuse: [{ path: ['@{user}'], reason: 'needs_lookup' }, { path: ['{code}'], reason: 'short_link' }] }));
    assert.deepEqual(resolve(d, 'https://demo.example/@alice'), { result: 'refused', network: 'demo', reason: 'needs_lookup' });
});

test('refuse can name parameters: any of them, whatever its value, refuses the address', () => {
    const d = load(demo({ refuse: [{ path: ['{code}'], reason: 'short_link' }, { path: ['@{user}', '{number}'], query: ['comment', 'reply'], reason: 'not_an_item' }] }));
    const refused = { result: 'refused', network: 'demo', reason: 'not_an_item' };
    for (const q of ['comment=7', 'comment=', 'comment', 'comment=7&comment=8', 'x=1&reply=a%20b', '%63omment=7']) assert.deepEqual(resolve(d, `https://demo.example/@alice/42?${q}`), refused, q);
    for (const q of ['', '?', '?x=comment', '?Comment=7', '?comments=7', '#comment=7']) assert.deepEqual(resolve(d, `https://demo.example/@alice/42${q}`), post('alice', '42'), q);
    assert.deepEqual(resolve(d, 'https://demo.example/@alice?comment=7'), profile('alice'));
});

test('an address that also has a parameter another entry reads names two things: no target', () => {
    // "view?u=…&n=…" reads u and n, so elsewhere they are a second name or a second number.
    for (const a of ['@alice/42?n=43', '@alice/42?n=42', '@alice/42?n', '@alice?u=bob', '@alice/42?x=1&u=bob', '@alice/42?%6e=43', 'g/news:alice?u=bob', 'r/1234567890/42?n=43']) assert.deepEqual(resolve(defs, `https://demo.example/${a}`), noMatch, a);
    assert.deepEqual(resolve(defs, 'https://demo.example/n/alice/42?n=43', { address: 'https://demo.example/n/alice', attributes: { 'data-post': 'alice/42', 'data-view': Buffer.from('{"c":-1001234567,"p":42}').toString('base64url') } }), noMatch);
    for (const a of ['@alice/42?N=43', '@alice/42?nn=43', '@alice/42?x=n', '@alice/42#n=43']) assert.deepEqual(resolve(defs, `https://demo.example/${a}`), post('alice', '42'), a);
});

test('two entries that read one address differently give no target', () => {
    const d = load(demo({
        vars: { user: vars['user'], group: vars['group'] },
        targets: [
            { kind: 'profile', path: ['{user}'], profile: '{user}', claimed: [] },
            { kind: 'channel', path: ['{group}'], profile: 'g:{group}', claimed: [] },
        ],
        refuse: [],
        permalink: { profile: 'https://demo.example/{user}', channel: 'https://www.demo.example/{group}' },
    }));
    assert.deepEqual(resolve(d, 'https://demo.example/alice'), noMatch);
    assert.deepEqual(resolve(d, 'https://demo.example/alice1'), profile('alice1'));
});

test('an address of no known network, and what is no address', () => {
    for (const a of ['https://other.example', 'https://other.example/@alice/42', 'https://DEMO.example.other.example/@alice', 'https://sub.demo.example/@alice', 'https://other.example//a/../%20', 'https://xn--dmo-ucd.example/@alice', 'https://localhost/']) {
        assert.deepEqual(resolve(defs, a), { result: 'not_a_network' }, a);
    }
    for (const a of [
        'http://demo.example/@alice', 'demo.example/@alice', 'https:/demo.example/@alice', 'https://', 'https:///demo.example', 'https://demo.example.', 'https://.demo.example', 'https://demo..example', 'https://a_b.example/', 'https://-a.example/', 'https://a-.example/',
        'https://demo.example:443/@alice', 'https://demo.example@other.example/@alice', 'https://other.example@demo.example/@alice', 'https://demo%2eexample/@alice', 'https://[::1]/', 'https://other.example\\@demo.example/', 'https://d\u0435mo.example/@alice',
        'https://demo.example//@alice', 'https://demo.example/@alice//', 'https://demo.example/./@alice', 'https://demo.example/@alice/..', 'https://demo.example/%40alice', 'https://demo.example/@alice/4%32',
        '', ' ', ' https://demo.example/@alice', 'https://demo.example/@alice\n', 'https://demo.example/@al\u0000ice', '\ud800',
    ]) assert.deepEqual(resolve(defs, a), bad, JSON.stringify(a));
    for (const x of [undefined, null, 1, {}, [], Symbol('x'), 10n]) assert.deepEqual(resolve(defs, x as string), bad);
});

test('the length of an address is limited to 2048', () => {
    const base = 'https://demo.example/@alice?x=';
    assert.deepEqual(resolve(defs, base + 'a'.repeat(2048 - base.length)), profile('alice'));
    assert.deepEqual(resolve(defs, base + 'a'.repeat(2049 - base.length)), bad);
});

test('permalink: from a target back to one address', () => {
    for (const [from, to] of [
        ['https://www.demo.example/@Alice/42/photo?x=1', 'https://demo.example/@alice/42'],
        ['https://demo.example/view?u=alice&n=42', 'https://demo.example/@alice/42'],
        ['https://demo.example/@alice', 'https://demo.example/@alice'],
        ['https://demo.example/g/news:alice', 'https://demo.example/g/news:alice'],
    ] as const) {
        const r = resolve(defs, from);
        assert.equal(r.result, 'target');
        if (r.result !== 'target') continue;
        assert.equal(permalink(defs, r.target), to);
        const back = resolve(defs, to);
        assert.ok(back.result === 'target');
        assert.deepEqual({ ...back.target, claimed: [] }, { ...r.target, claimed: [] });
    }
});

test('permalink: none for a target the definition cannot have made', () => {
    const t = { network: 'demo', kind: 'post', profile: 'alice', post: '42' } as const;
    assert.equal(permalink(defs, t), 'https://demo.example/@alice/42');
    for (const change of [
        { network: 'other' }, { network: '__proto__' }, { kind: 'video' }, { kind: 'constructor' }, { profile: 'Alice' }, { profile: '' }, { profile: 'al/ice' }, { profile: 'login' },
        { post: undefined }, { post: null }, { post: '042' }, { post: '0' }, { post: '18446744073709551616' }, { post: '' }, { kind: 'profile' }, { profile: 7 }, { post: 42 },
    ]) assert.equal(permalink(defs, { ...t, ...change } as typeof t), null, JSON.stringify(change));
    for (const x of [null, undefined, 1, 'x', {}]) assert.equal(permalink(defs, x as unknown as typeof t), null);
});

test('permalink: none when the address would not lead back to the target', () => {
    const d = load(demo({ refuse: [{ path: ['@{user}'], reason: 'needs_lookup' }, { path: ['{code}'], reason: 'short_link' }] }));
    assert.equal(permalink(d, { network: 'demo', kind: 'profile', profile: 'alice', post: null }), null);
});

test('claimed: what the address only states goes with the target', () => {
    assert.deepEqual(resolve(defs, 'https://demo.example/@alice/42'), post('alice', '42', ['profile']));
    assert.deepEqual(resolve(defs, 'https://demo.example/@bob/42'), post('bob', '42', ['profile']));
});

test('claimed: an address that two entries read as the same target keeps every claim', () => {
    const post = { kind: 'post', path: ['p', '{user}', '{number}'], profile: '{user}', post: '{number}' };
    const targets = [{ ...post, claimed: [], bound: 'site_refuses' }, { ...post, more: true, claimed: ['post', 'profile'] }];
    const d = load(demo({ targets, vars: { user: vars['user'], number: vars['number'] }, refuse: [], permalink: { post: 'https://demo.example/p/{user}/{number}' } }));
    const claimed = (a: string) => { const r = resolve(d, a); return r.result === 'target' ? r.target.claimed : null; };
    assert.deepEqual(claimed('https://demo.example/p/alice/42'), ['profile', 'post']);
    assert.deepEqual(claimed('https://demo.example/p/alice/42/x'), ['profile', 'post']);
});

test('definitions that loadDefinitions did not make are a mistake of the program', () => {
    assert.throws(() => resolve({ networks: [] }, 'https://demo.example/@alice'), TypeError);
});

const one = (kind: string, path: string[], profile: string, more: object = {}) => ({ kind, path, profile, claimed: [], ...more });

test('reserved words are compared without case, also when the part keeps its case', () => {
    const d = load(demo({ vars: { user: { chars: 'A-Za-z', min: 2, max: 10, case: 'exact', not: ['login'] } }, targets: [one('profile', ['{user}'], '{user}')], refuse: [], permalink: { profile: 'https://demo.example/{user}' } }));
    for (const w of ['login', 'Login', 'LOGIN']) assert.equal(resolve(d, `https://demo.example/${w}`).result, 'no_match', w);
    assert.equal(resolve(d, 'https://demo.example/Logins').result, 'target');
});

test('a part with a prefix is only what starts with it', () => {
    const d = load(demo({ vars: { id: { chars: 'A-Za-z0-9', min: 4, max: 4, case: 'exact', prefix: 'UC' } }, targets: [one('channel', ['{id}'], '{id}')], refuse: [], permalink: { channel: 'https://demo.example/{id}' } }));
    assert.deepEqual(['UCab', 'ucab', 'XCab', 'abUC', 'UCa'].map((w) => resolve(d, `https://demo.example/${w}`).result), ['target', 'no_match', 'no_match', 'no_match', 'no_match']);
});

test('entries that contradict each other give no target, whatever their order and number', () => {
    const entries = [one('profile', ['{user}'], '{user}'), one('channel', ['{group}'], 'g:{group}'), one('profile', ['{user}'], '{user}', { more: true })];
    for (const order of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [2, 1, 0]]) {
        const d = load(demo({ vars: { user: vars['user'], group: vars['group'] }, targets: order.map((i) => entries[i]), refuse: [], permalink: { profile: 'https://demo.example/{user}', channel: 'https://demo.example/{group}' } }));
        assert.equal(resolve(d, 'https://demo.example/alice').result, 'no_match', String(order));
    }
});

test('the first refusal that matches gives the reason', () => {
    const refuse = [{ path: ['x', '{user}'], reason: 'no_author' }, { path: ['x'], more: true, reason: 'not_an_item' }];
    for (const [list, reason] of [[refuse, 'no_author'], [[...refuse].reverse(), 'not_an_item']] as const) assert.deepEqual(resolve(load(demo({ refuse: [...list, (demo()['refuse'] as unknown[])[0]] })), 'https://demo.example/x/alice'), { result: 'refused', network: 'demo', reason });
});

test('other definitions, each with its answers (conformance/good-definitions.json)', async () => {
    for (const { why, definition, cases } of goodDefinitions()) {
        const { refused, answers } = await typescript.answer([JSON.stringify(definition)], cases.map((c) => c.question));
        assert.deepEqual(refused, [], why);
        for (const [i, c] of cases.entries()) assert.equal(inShort(answers[i]), c.answer, `${why}: ${JSON.stringify(c.question)}`);
    }
});
