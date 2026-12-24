import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeId, encodeId } from '../src/codecs.ts';

const MAX = (1n << 64n) - 1n;

test('u64', () => {
    for (const [s, n] of [['1', 1n], ['42', 42n], ['18446744073709551615', MAX]] as const) { assert.equal(encodeId('u64', s), n); assert.equal(decodeId('u64', n), s); }
    for (const s of ['', '0', '01', '+1', '-1', '1.0', '1e3', ' 1', '18446744073709551616', '99999999999999999999', '100000000000000000000', '1a']) assert.equal(encodeId('u64', s), null, s);
});

test('base36-u64', () => {
    for (const [s, n] of [['1', 1n], ['z', 35n], ['10', 36n], ['1abc2d', 77791189n], ['3w5e11264sgsf', MAX]] as const) { assert.equal(encodeId('base36-u64', s), n, s); assert.equal(decodeId('base36-u64', n), s); }
    for (const s of ['', '0', '01', 'A', '3w5e11264sgsg', 'zzzzzzzzzzzzz', '10000000000000', 'a_b']) assert.equal(encodeId('base36-u64', s), null, s);
});

test('base64url8', () => {
    for (const [s, n] of [['Example-idQ', 0x1316a6a657be89d4n], ['__________8', MAX], ['AAAAAAAAAAE', 1n], ['AAAAAAAAAAQ', 4n]] as const) { assert.equal(encodeId('base64url8', s), n, s); assert.equal(decodeId('base64url8', n), s); }
    for (const s of ['', 'Example-idR', 'Example-id', 'Example-idQQ', 'Example-id=', 'Example-id+', 'AAAAAAAAAAA', '__________9']) assert.equal(encodeId('base64url8', s), null, s);
});

test('tid-u64', () => {
    for (const [s, n] of [['2222222222223', 1n], ['222222222223z', 63n], ['3jzfcijpj2z2a', null]] as const) { const e = encodeId('tid-u64', s); if (n !== null) assert.equal(e, n, s); assert.ok(e !== null); assert.equal(decodeId('tid-u64', e), s); }
    for (const s of ['', '2222222222222', '222222222222', '22222222222222', '0222222222222', '1222222222222', '2222222222221', 'c222222222222', 'zzzzzzzzzzzzz', '3JZFCIJPJ2Z2A']) assert.equal(encodeId('tid-u64', s), null, s);
});

test('a number out of range has no text', () => {
    for (const c of ['u64', 'base36-u64', 'base64url8', 'tid-u64'] as const) for (const n of [0n, -1n, MAX + 1n]) assert.equal(decodeId(c, n), null);
    assert.equal(decodeId('tid-u64', 1n << 63n), null);
});
