import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fromHex, loadDefinitions, permalink, readVote, resolve, targetOfVote, toHex, voteScript, type Target } from '../src/index.ts';
import { demo, load } from './demo.ts';

const defs = load(demo());
const target = (profile: string, post: string | null = null, number: number | null = 240): Target => ({ network: 'demo', number, kind: post === null ? 'profile' : 'post', profile, post, claimed: [] });
const hex = (t: Target, d: 'for' | 'against' = 'for') => { const s = voteScript(t, d); return s && toHex(s); };

test('the plain vote script', () => {
    assert.equal(hex(target('alice')), '6a0452414e4b5101f005616c696365');
    assert.equal(hex(target('alice'), 'against'), '6a0452414e4b0001f005616c696365');
    assert.equal(hex(target('alice', '72623859790382856')), '6a0452414e4b5101f005616c696365080102030405060708');
    assert.equal(hex(target('alice', '1', 0)), '6a0452414e4b51010005616c696365080000000000000001');
    assert.equal(hex(target('a'.repeat(64)))?.length, 2 * (10 + 64));
});

test('no script without a number, or for a target that is not well formed', () => {
    for (const t of [
        target('alice', null, null), target('alice', null, 256), target('alice', null, -1), target('alice', null, 1.5), target(''), target('a'.repeat(65)), target('al ice'), target('al\0ice'), target('\u00e9'),
        target('alice', ''), target('alice', '0'), target('alice', '01'), target('alice', '-1'), target('alice', '18446744073709551616'), target('alice', '1e3'), null, {}, { ...target('a'), number: '1' }, { ...target('a'), profile: 1 }, { ...target('a'), post: 1 },
    ]) assert.equal(voteScript(t as Target, 'for'), null, JSON.stringify(t));
    for (const d of ['up', '', undefined, null, 1]) assert.equal(voteScript(target('alice'), d as 'for'), null);
});

test('reading a vote back', () => {
    const read = (h: string) => readVote(fromHex(h)!);
    assert.deepEqual(read('6a0452414e4b5101f005616c696365'), { direction: 'for', number: 240, profile: 'alice', post: null });
    assert.deepEqual(read('6a0452414e4b0001f005616c696365080102030405060708'), { direction: 'against', number: 240, profile: 'alice', post: '72623859790382856' });
    // zero bytes around (or inside) a profile are removed
    assert.deepEqual(read('6a0452414e4b5101f0080000616c69636500'), { direction: 'for', number: 240, profile: 'alice', post: null });
    // a trailing display name is a label; exactly 8 bytes are always a post id
    assert.deepEqual(read('6a0452414e4b5101f005616c69636503416c65'), { direction: 'for', number: 240, profile: 'alice', post: null });
    assert.deepEqual(read('6a0452414e4b5101f005616c69636508000000000000002a03416c65'), { direction: 'for', number: 240, profile: 'alice', post: '42' });
    assert.deepEqual(read('6a0452414e4b5101f005616c696365080000000000000000'), { direction: 'for', number: 240, profile: 'alice', post: '0' });
});

test('what is not a plain vote is not read', () => {
    for (const h of [
        '', '6a', '6a0452414e4b', '6a0452414e4b51', '6a0452414e4b5101f0', '6a0452414e4b5101f000', '6a0452414e4b5101f0020000', '6a0452414e4c5101f005616c696365', '6a0452414e4b6001f005616c696365', '6a0452414e4b5201f005616c696365',
        '6a0452414e4b010101f005616c696365', '6a0452414e4b510200f005616c696365', '6a0452414e4b5101f005616c6963', '6a0452414e4b5101f04c05616c696365', '6a0452414e4b5101f005616c69636500', '6a0452414e4b5101f005616c69636503416c0065'.slice(0, -2),
        '6a0452414e4b5101f005616c6963650141014101', '6a0452414e4b5101f005616c69636508000000000000002a0141ff', '6a0452414e4b5101f005616cff6365', '000452414e4b5101f005616c696365', '6a0452414e4b5101f041' + '61'.repeat(65),
        '6a0452414e4b5101f005616c69636531' + '61'.repeat(49), '6a0452414e4b5101f005616c69636503410042',
    ]) assert.equal(readVote(fromHex(h)!), null, h);
    for (const x of [null, undefined, 'x', 1, {}]) assert.equal(readVote(x as unknown as Uint8Array), null);
});

test('hex', () => {
    assert.deepEqual(fromHex('00ff'), Uint8Array.of(0, 255));
    for (const h of ['0', '0g', 'xx', ' 00', '-1', '0x', null, 5]) assert.equal(fromHex(h as string), null);
});

test('from a vote on the chain to its target', () => {
    for (const a of ['https://demo.example/@alice', 'https://demo.example/@alice/42', 'https://demo.example/g/news:alice']) {
        const r = resolve(defs, a);
        assert.ok(r.result === 'target');
        assert.deepEqual(targetOfVote(defs, readVote(voteScript(r.target, 'for')!)!), r.target);
    }
    assert.equal(targetOfVote(defs, { number: 241, profile: 'alice', post: null }), null);
    assert.equal(targetOfVote(defs, { number: 240, profile: 'Alice', post: null }), null);
    assert.equal(targetOfVote(defs, { number: 240, profile: 'alice', post: '0' }), null);
    assert.equal(targetOfVote(defs, { number: 240, profile: 'g:news/alice', post: '1' }), null);
    assert.equal(targetOfVote(defs, null as unknown as { number: number; profile: string; post: string | null }), null);
});

test('a vote read from the chain claims whatever an address of its kind may claim', () => {
    const post = targetOfVote(defs, { number: 240, profile: 'alice', post: '42' });
    assert.deepEqual(post?.claimed, ['profile']); // one address shape binds the author, the other does not
    assert.deepEqual(targetOfVote(defs, { number: 240, profile: 'alice', post: null })?.claimed, []);
});

test('a vote has one kind at most: two kinds that could be the same bytes do not load', () => {
    const kinds = (second: string) => loadDefinitions([demo({
        vars: { user: { chars: 'a-z0-9', min: 2, max: 10, case: 'exact' }, group: { chars: 'a-z', min: 1, max: 8, case: 'exact' } },
        targets: [{ kind: 'profile', path: ['u', '{user}'], profile: '{user}', claimed: [] }, { kind: 'channel', path: ['g', '{group}'], profile: `${second}{group}`, claimed: [] }],
        refuse: [],
        permalink: { profile: 'https://demo.example/u/{user}', channel: 'https://demo.example/g/{group}' },
    })]);
    for (const second of ['', 'g', 'g0']) assert.match(kinds(second).errors[0]?.message ?? '', /^targets\.1\.profile: one text could be the profile of the kind "channel" and of the kind "profile"/, second);
    // Another first character, a character the other kind cannot hold, or a text too long for it.
    for (const second of ['G', 'g:', '0123456789']) {
        const { definitions, errors } = kinds(second);
        assert.deepEqual(errors, [], second);
        assert.equal(targetOfVote(definitions, { number: 240, profile: `${second}alice`, post: null })?.kind, 'channel');
        assert.equal(targetOfVote(definitions, { number: 240, profile: 'alice', post: null })?.kind, 'profile');
    }
});

test('a script with two labels is no plain vote', () => {
    for (const post of ['', '08000000000000002a']) assert.equal(readVote(fromHex(`6a0452414e4b5101f005616c696365${post}01410141`)!), null, post);
    assert.notEqual(readVote(fromHex('6a0452414e4b5101f005616c69636508000000000000002a0141')!), null);
});

test('a post in each codec: address, vote, chain, address', () => {
    for (const [part, id, post] of [
        [{ chars: '0-9a-z', min: 1, max: 13, case: 'lower', codec: 'base36-u64' }, '1abc2d', '77791189'],
        [{ chars: 'A-Za-z0-9_-', min: 11, max: 11, case: 'exact', codec: 'base64url8' }, 'Example-idQ', '1375469969575152084'],
        [{ chars: '2-7a-z', min: 13, max: 13, case: 'exact', codec: 'tid-u64' }, '222222222223z', '63'],
    ] as const) {
        const d = load(demo({ vars: { user: (demo()['vars'] as Record<string, unknown>)['user'], id: part }, targets: [{ kind: 'post', path: ['{user}', '{id}'], profile: '{user}', post: '{id}', claimed: ['profile'] }], refuse: [], permalink: { post: 'https://demo.example/{user}/{id}' } }));
        const r = resolve(d, `https://demo.example/alice/${id}`);
        assert.ok(r.result === 'target', id);
        assert.equal(r.target.post, post);
        const script = voteScript(r.target, 'for')!;
        assert.equal(toHex(script).slice(-16), BigInt(post).toString(16).padStart(16, '0'));
        assert.equal(permalink(d, r.target), `https://demo.example/alice/${id}`);
        assert.deepEqual(targetOfVote(d, readVote(script)!), r.target);
    }
});
