import assert from 'node:assert/strict';
import { test } from 'node:test';
import { permalink, resolve, type Page, type Resolution } from '../src/index.ts';
import { demo, load } from './demo.ts';

const defs = load(demo());
const link = 'https://demo.example/n/Alice/42';
const lookup: Resolution = { result: 'refused', network: 'demo', reason: 'needs_lookup' };
const message = (room: string, post = '42'): Resolution => ({ result: 'target', target: { network: 'demo', number: 240, kind: 'message', profile: `-100${room}`, post, claimed: [] } });

const encode = (text: string): string => Buffer.from(text, 'utf8').toString('base64url');
const on = (attributes: Page['attributes'], address = 'https://demo.example/n/alice'): Page => ({ address, attributes });
/** An element of a page of the site: one message of a channel. */
const element = (view = '{"c":-1001234567,"p":42,"t":1700000000,"h":"0a1b"}', post = 'alice/42'): Page => on({ 'data-post': post, 'data-view': encode(view) });
const raw = (view: string | null): Page => on({ 'data-post': 'alice/42', 'data-view': view });

test('the link alone says that a look-up is needed', () => {
    assert.deepEqual(resolve(defs, link), lookup);
    assert.deepEqual(resolve(defs, link, on({})), lookup);
});

test('with the attributes of the element, the link gives a target', () => {
    const r = resolve(defs, link, element());
    // The number starts with 100, so "c" as it is written looks like a chat id. It is not one.
    assert.deepEqual(r, message('1001234567'));
    assert.equal(r.result === 'target' && permalink(defs, r.target), 'https://demo.example/r/1001234567/42');
});

test('names are compared as the definition folds them', () => {
    assert.deepEqual(resolve(defs, link, element(undefined, 'ALICE/42')), message('1001234567'));
});

test('an element of another message gives nothing, also when it is of the same channel', () => {
    assert.deepEqual(resolve(defs, link, element('{"c":-1001234567,"p":7}', 'alice/7')), lookup);
    assert.deepEqual(resolve(defs, 'https://demo.example/n/alice/9', element()), lookup);
    assert.deepEqual(resolve(defs, 'https://demo.example/n/alice/9', element('{"c":-1001234567,"p":9}', 'alice/9')), message('1001234567', '9'));
});

test('an element that is not of the channel of the link gives nothing', () => {
    for (const post of ['bob/42', 'alic/42', 'alice2/42', 'alice', 'alice/', '/42', 'alice/42/1', ' alice/42', 'al\u0131ce/42', '']) assert.deepEqual(resolve(defs, link, element(undefined, post)), lookup, post);
});

test('an element whose attributes do not agree gives nothing', () => {
    assert.deepEqual(resolve(defs, link, element(undefined, 'alice/43')), lookup);
    assert.deepEqual(resolve(defs, link, element('{"c":-1001234567,"p":43}')), lookup);
});

test('the number is a whole number, written once, of the length the definition says', () => {
    for (const c of ['1001234567', '0', '-0', '-100123456', '-10012345678', '-0001234567', '"-1001234567"', '-1001234567.0', '-1001234567e0', '-1e9', '+1001234567', 'null', 'true', '[-1001234567]', '{"c":-1001234567}', '']) {
        assert.deepEqual(resolve(defs, link, element(`{"c":${c},"p":42}`)), lookup, c);
    }
    for (const view of ['{"p":42}', '{"C":-1001234567,"p":42}', '{"c":-1001234567}', '{"c":-1001234567,"c":-1001234567,"p":42}', '{"c":-1001234567,"p":42,"h":"a","h":"b"}']) assert.deepEqual(resolve(defs, link, element(view)), lookup, view);
});

test('a number too large to be exact everywhere is not read', () => {
    const at = (n: string): Resolution => resolve(defs, `https://demo.example/n/alice/${n}`, element(`{"c":-1001234567,"p":${n}}`, `alice/${n}`));
    assert.deepEqual(at('9007199254740991'), message('1001234567', '9007199254740991'));
    for (const n of ['9007199254740992', '9007199254740993', '18446744073709551615']) assert.deepEqual(at(n), lookup, n);
});

test('only a flat object of plain values is read', () => {
    for (const extra of ['"a":true', '"a":false', '"a":null', '"a":""', '"a":"-1"', '"a":-9007199254740991', '"a":9007199254740993', '"a-_9":1', '"a":"{}[],:"']) assert.deepEqual(resolve(defs, link, element(`{${extra},"c":-1001234567,"p":42}`)), message('1001234567'), extra);
    for (const view of [
        '', '{', '{}', '[]', '1', 'null', '"c"', '{"c":-1001234567,"p":42', '{"c":-1001234567,"p":42}}', '{"c":-1001234567,"p":42} ', ' {"c":-1001234567,"p":42}', '{"c": -1001234567,"p":42}', '{"c":-1001234567,"p":42,}', '{,"c":-1001234567,"p":42}', '{"c":-1001234567 "p":42}',
        '{"c":-1001234567,"p":42,"a":[]}', '{"c":-1001234567,"p":42,"a":{}}', '{"c":-1001234567,"p":42,"a":1.5}', '{"c":-1001234567,"p":42,"a":01}', '{"c":-1001234567,"p":42,"a":-}', '{"c":-1001234567,"p":42,"a":nul}', '{"c":-1001234567,"p":42,"a":undefined}',
        '{"c":-1001234567,"p":42,"a":"\\""}', '{"c":-1001234567,"p":42,"\\u0061":1}', '{"c":-1001234567,"p":42,"a":"\u00e9"}', '{"c":-1001234567,"p":42,"a":"\n"}', '{c:-1001234567,"p":42}', "{'c':-1001234567,'p':42}",
    ]) assert.deepEqual(resolve(defs, link, element(view)), lookup, view);
});

test('base64url is read strictly', () => {
    const good = encode('{"c":-1001234567,"p":42}'); // 24 bytes, 32 characters
    assert.deepEqual(resolve(defs, link, raw(good)), message('1001234567'));
    for (const view of [`${good}=`, `${good}A`, ` ${good}`, `${good}\n`, good.slice(0, -1), `${good.slice(0, -1)}%`, '{"c":-1001234567,"p":42}', '', '=', '\u00e9']) assert.deepEqual(resolve(defs, link, raw(view)), lookup, view);
    const spare = encode('{"c":-1001234567,"p":42,"a":1}'); // 30 bytes
    const odd = encode('{"c":-1001234567,"p":42,"a":11}'); // 31 bytes: the last character holds 2 bits and 4 zeros
    assert.deepEqual([spare.length % 4, odd.length % 4], [0, 2]);
    assert.deepEqual(resolve(defs, link, raw(odd)), message('1001234567'));
    const last = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
    const next = last.charAt(last.indexOf(odd.slice(-1)) + 1);
    assert.deepEqual(resolve(defs, link, raw(odd.slice(0, -1) + next)), lookup, 'bits that no byte holds');
});

test('a missing, very long or odd attribute gives nothing', () => {
    assert.deepEqual(resolve(defs, link, raw(null)), lookup);
    assert.deepEqual(resolve(defs, link, on({ 'data-post': 'alice/42' })), lookup);
    assert.deepEqual(resolve(defs, link, on({ 'data-view': encode('{"c":-1001234567,"p":42}') })), lookup);
    const long = (n: number): Page => element(`{"c":-1001234567,"p":42,"a":"${'x'.repeat(n)}"}`);
    assert.deepEqual(resolve(defs, link, long(3000)), message('1001234567'));
    assert.deepEqual(resolve(defs, link, long(3100)), lookup, 'more than 4096 characters');
    assert.deepEqual(resolve(defs, link, element(undefined, `alice/${'4'.repeat(5000)}`)), lookup);
    const many = Array.from({ length: 40 }, (_, i) => `"a${i}":1`).join(',');
    assert.deepEqual(resolve(defs, link, element(`{"c":-1001234567,"p":42,${many}}`)), lookup, 'more than 32 fields');
    const { attributes } = element();
    for (const held of [null, 1, 'data-view', [], undefined, { 'data-post': 1, 'data-view': {} }, Object.create({ ...attributes })] as unknown[]) assert.deepEqual(resolve(defs, link, on(held as Page['attributes'])), lookup, JSON.stringify(held));
    for (const page of [null, 1, 'https://demo.example/', [], {}, attributes] as unknown[]) assert.deepEqual(resolve(defs, link, page as Page), lookup, JSON.stringify(page));
});

test('the element must be on a page of the network itself', () => {
    const { attributes } = element();
    for (const address of ['https://demo.example/n/alice', 'https://demo.example', 'https://WWW.demo.example/n/bob?before=43#x', 'https://demo.example/?q=%23x']) assert.deepEqual(resolve(defs, link, on(attributes, address)), message('1001234567'), address);
    const elsewhere = [
        'https://other.example/n/alice', 'https://other.example/demo.example/n/alice', 'https://demo.example.other.example/n/alice', 'https://sub.demo.example/n/alice', 'https://d\u0435mo.example/n/alice',
        'http://demo.example/n/alice', 'https://demo.example:8443/n/alice', 'https://demo.example@other.example/', 'https://other.example@demo.example/', 'https://demo.example./n/alice', 'https://demo.example/n//alice', 'https://demo.example/n/../alice',
        'demo.example/n/alice', '/n/alice', 'about:blank', 'data:text/html,x', 'blob:https://demo.example/1', '',
    ];
    for (const address of elsewhere) assert.deepEqual(resolve(defs, link, on(attributes, address)), lookup, address);
    for (const address of [undefined, null, 1, ['https://demo.example/']] as unknown[]) assert.deepEqual(resolve(defs, link, { address, attributes } as Page), lookup, String(address));
    assert.deepEqual(resolve(load(demo(), { ...demo(), id: 'two', rank: { name: 'two', byte: 241, named_from: null, layout: 'plain' }, hosts: ['two.example'], refuse: [], targets: [{ kind: 'profile', path: ['{code}'], profile: '{code}', claimed: [] }], vars: { code: (demo()['vars'] as Record<string, unknown>)['code'] }, permalink: { profile: 'https://two.example/{code}' } }), link, on(attributes, 'https://two.example/abcd')), lookup, 'a page of another known network');
});

test('the page never changes what an address alone says', () => {
    for (const address of ['https://demo.example/@alice/42', 'https://demo.example/r/1234567890/42', 'https://go.demo.example/AbC123', 'https://demo.example/', 'https://demo.example/n/alice', 'https://demo.example/n/alice/42/1', 'https://demo.example/n/login/42', 'https://demo.example/n/alice/0', 'https://other.example/n/alice/42', 'http://demo.example/n/alice/42', 'https://demo.example/n/al%69ce/42']) {
        assert.deepEqual(resolve(defs, address, element()), resolve(defs, address), address);
    }
});

test('an address refused for another reason stays refused; "needs_lookup" gives way to the page', () => {
    const refuse = (reason: string) => load(demo({ refuse: [{ path: ['{code}'], reason: 'short_link' }, { path: ['n', '{user}'], more: true, reason }] }));
    assert.deepEqual(resolve(refuse('not_an_item'), link, element()), { result: 'refused', network: 'demo', reason: 'not_an_item' });
    assert.deepEqual(resolve(refuse('needs_lookup'), link, element()), message('1001234567'));
    assert.deepEqual(resolve(refuse('needs_lookup'), link), lookup);
});

test('refused addresses give no target by the other entries, page or not', () => {
    const d = load(demo({ refuse: [{ path: ['{code}'], reason: 'short_link' }, { path: ['r'], more: true, reason: 'needs_lookup' }] }));
    assert.deepEqual(resolve(d, 'https://demo.example/r/1234567890/42', element()), lookup);
});

test('an id that is the plain text of an attribute', () => {
    const d = load(demo({
        vars: { user: (demo()['vars'] as Record<string, unknown>)['user'], code: { chars: 'A-Za-z0-9', min: 4, max: 8, case: 'exact' } },
        targets: [
            { kind: 'channel', path: ['id', '{code}'], profile: 'c:{code}', claimed: [] },
            { kind: 'channel', path: ['@{user}'], page_id: { attr: 'data-id', decode: 'text', is: 'ch-{code}', checks: [{ attr: 'data-user', is: '@{user}' }] }, profile: 'c:{code}', claimed: [] },
        ],
        refuse: [], permalink: { channel: 'https://demo.example/id/{code}' },
    }));
    assert.deepEqual(d.networks[0]?.attributes, ['data-id', 'data-user']);
    const channel: Resolution = { result: 'target', target: { network: 'demo', number: 240, kind: 'channel', profile: 'c:AbCd', post: null, claimed: [] } };
    assert.deepEqual(resolve(d, 'https://demo.example/@alice', on({ 'data-id': 'ch-AbCd', 'data-user': '@Alice' })), channel);
    assert.deepEqual(resolve(d, 'https://demo.example/@alice', on({ 'data-id': 'ch-AbCd', 'data-user': '@bob' })), lookup);
    assert.deepEqual(resolve(d, 'https://demo.example/@alice', on({ 'data-id': 'AbCd', 'data-user': '@alice' })), lookup);
});

test('a refusal of another kind stays, also when "needs_lookup" stands before it', () => {
    const d = demo();
    const comment = { path: ['n', '{user}', '{number}'], query: ['comment'], reason: 'not_an_item' };
    const lookUp = { path: ['n'], more: true, reason: 'needs_lookup' };
    for (const refuse of [[lookUp, comment], [comment, lookUp]]) {
        const both = load({ ...d, refuse: [...(d['refuse'] as object[]), ...refuse] });
        for (const page of [undefined, element()]) assert.deepEqual(resolve(both, `${link}?comment=7`, page), { result: 'refused', network: 'demo', reason: 'not_an_item' });
        assert.deepEqual(resolve(both, link), lookup);
        assert.deepEqual(resolve(both, link, element()), message('1001234567'));
    }
});

test('an address that is a target by itself stays that target, whatever the page says', () => {
    const d = demo();
    const targets = d['targets'] as object[];
    const profile = { kind: 'post', path: ['n', '{user}', '{number}'], profile: '{user}', post: '{number}', claimed: ['profile'] };
    for (const order of [[profile, ...targets], [...targets, profile]]) {
        const both = load({ ...d, targets: order });
        const alone = resolve(both, link);
        assert.equal(alone.result === 'target' && alone.target.kind, 'post');
        assert.deepEqual(resolve(both, link, element()), alone);
    }
});

test('the order of an entry with a page and one without it does not matter', () => {
    const t = demo()['targets'] as Record<string, unknown>[];
    const plain = { ...t[4], path: ['n', '{room}', '{number}'] };
    for (const both of [[plain, t[5]], [t[5], plain]]) assert.deepEqual(resolve(load(demo({ targets: [...t.slice(0, 5), ...both] })), 'https://demo.example/n/1234567890/42'), message('1234567890'));
});

test('two entries that need the page and give two targets: none of them, in any order', () => {
    const t = demo()['targets'] as Record<string, unknown>[];
    const plainId = (more: object = {}) => ({ ...t[5], page_id: { attr: 'data-owner', decode: 'text', is: '{room}', checks: [{ attr: 'data-post', is: '{user}/{number}' }] }, ...more });
    const video = { kind: 'video', profile: 'v:{room}', bound: undefined, claimed: ['profile'] };
    const defined = (entry: object) => JSON.parse(JSON.stringify(entry)) as object;
    const load2 = (targets: object[], more: object = {}) => load(demo({ targets, ...more }));
    const owner = (room: string | null) => on({ ...element().attributes, 'data-owner': room });
    const other = defined(plainId());
    const otherKind = [defined({ ...video, path: ['w', '{room}', '{number}'], post: '{number}' }), defined(plainId(video))];
    const links = { permalink: { ...(demo()['permalink'] as object), video: 'https://demo.example/w/{room}/{number}' } };
    for (const [more, change] of [[[other], {}], [otherKind, links]] as const) for (const targets of [[...t, ...more], [...more, ...t]]) {
        const d = load2(targets, change);
        assert.deepEqual(resolve(d, link, owner('9999999999')), lookup);
        assert.deepEqual(resolve(d, link, owner(null)), message('1001234567'), 'only one of them applies');
        assert.deepEqual(resolve(d, link), lookup);
    }
    // The same target twice is one target; a third entry changes nothing.
    const third = defined({ ...other, page_id: { attr: 'data-third', decode: 'text', is: '{room}', checks: [{ attr: 'data-post', is: '{user}/{number}' }] } });
    for (const targets of [[...t, other, third], [third, other, ...t], [other, ...t, third]]) {
        assert.deepEqual(resolve(load2(targets), link, owner('1001234567')), message('1001234567'));
        assert.deepEqual(resolve(load2(targets), link, owner('9999999999')), lookup);
    }
});
