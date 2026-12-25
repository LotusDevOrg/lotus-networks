import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newRegister } from '../lib/check-tree.ts';
import { registerProblems, syncRegister, updatedRegister } from '../lib/register.ts';
import { jsonOf, networkIds } from '../lib/tree.ts';
import type { Definition, Register } from '../lib/vectors.ts';
import { tree } from './tree.ts';

const register = jsonOf(tree, 'register.json') as Register;
const definitions = networkIds(tree).map((id) => jsonOf(tree, `networks/${id}/network.json`) as Definition);
const youtube = definitions.find((d) => d.id === 'youtube')!;

test('a new definition is added without a number, after the numbered ones; hosts follow the definition', () => {
    const added: Definition = { ...youtube, id: 'made-up', name: 'Made Up', rank: { ...youtube.rank, name: 'made-up', byte: null }, hosts: ['made-up.example'] };
    const next = syncRegister(register, [...definitions, added]);
    assert.deepEqual(next.networks.find((n) => n.id === 'made-up'), { id: 'made-up', number: null, name: 'made-up', state: 'proposed', about: 'Made Up', definition: true, hosts: ['made-up.example'] });
    assert.deepEqual(next.networks.filter((n) => n.id !== 'made-up'), register.networks);
    const numbers = next.networks.map((n) => n.number ?? Infinity);
    assert.deepEqual(numbers, [...numbers].sort((a, b) => (a === b ? 0 : a - b)));
    // twice the same
    assert.deepEqual(syncRegister(next, [...definitions, added]), next);
    // a definition that is gone and never had a number leaves no trace
    assert.deepEqual(syncRegister(next, definitions), register);
});

test('a network of the register that gets a definition is a brand: name_is goes away, for people to write again without it', () => {
    const facebook = { ...youtube, id: 'facebook', name: 'Facebook', hosts: ['facebook.example'], rank: { ...youtube.rank, name: 'facebook', byte: 8 } };
    const entry = (r: typeof register): object | undefined => r.networks.find((n) => n.id === 'facebook');
    const next = syncRegister(register, [...definitions, facebook]);
    assert.deepEqual(entry(next), { id: 'facebook', number: 8, name: 'facebook', state: 'reserved', about: 'Facebook', definition: true, hosts: ['facebook.example'] });
    assert.deepEqual(registerProblems(syncRegister(next, definitions), definitions), ['register.json: facebook: name_is must be "brand" or "word"']);
});

test('a number is never written by the program', () => {
    const next = syncRegister(register, definitions.map((d) => (d === youtube ? { ...youtube, rank: { ...youtube.rank, byte: 77 } } : d)));
    assert.equal(next.networks.find((n) => n.id === 'youtube')?.number, 10);
});

test('npm run register on a file that cannot be used: which file and what, not a stack', () => {
    const broken = (path: string, text: string) => ({ files: new Map([...tree.files, [path, text]]) });
    const [id = ''] = networkIds(tree);
    const path = `networks/${id}/network.json`;
    assert.throws(() => updatedRegister(broken(path, '{ "spec": 1,')), { message: /^networks\/.*\/network\.json: not JSON: / });
    assert.throws(() => updatedRegister(broken('register.json', '')), { message: /^register\.json: not JSON: / });
    for (const text of ['null', '[]', `{ "id": "${id}" }`, `{ "id": "${id}", "name": "A", "rank": { "name": "a" }, "hosts": "a.example" }`]) assert.throws(() => updatedRegister(broken(path, text)), { message: /^networks\/.*\/network\.json: needs .*npm run networks/ });
    const files = updatedRegister(tree);
    assert.deepEqual([files['register.json'], files['REGISTER.md']], [tree.files.get('register.json'), tree.files.get('REGISTER.md')]);
});

test('npm run register never writes over a mistake in register.json', () => {
    const text = tree.files.get('register.json') ?? '';
    const from = (a: string, b: string) => { assert.ok(text.includes(a)); return { files: new Map([...tree.files, ['register.json', text.replace(a, b)]]) }; };
    for (const [a, b, says] of [['"spec": 1', '"spec": 2', /spec/], ['"spec": 1', '"spec": 1, "x": 1', /"x"/], ['"about": "Nostr"', '"about": "Nostr", "about": "Other"', /"about" stands twice in an object, at networks\.2\.about/], [text, '{}', /schema/], [text, '{', /not JSON/]] as const) {
        assert.throws(() => newRegister(from(a, b)), (e: Error) => /^register\.json: /.test(e.message) && says.test(e.message), b.slice(0, 40));
    }
    assert.equal(newRegister(tree)['register.json'], text);
});

test('the register: a number for tests, or a second number that names no network, is refused', () => {
    const says = (networks: unknown[], expected: RegExp) => { const problems = registerProblems({ ...register, networks: networks as Register['networks'] }, []); assert.ok(problems.some((p) => expected.test(p)), problems.join('\n')); };
    says([...register.networks, { id: 'n', number: 240, name: 'n', state: 'reserved', about: 'N', definition: false, hosts: [] }], /for tests only/);
    for (const same_as of [1, 7, 200]) says(register.networks.map((n) => (n.number === 7 ? { ...n, same_as } : n)), /is not the same network/);
});
