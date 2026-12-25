import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { readJson } from '../../resolver-ts/src/json.ts';
import { textOf } from '../lib/tree.ts';

interface Case { what: string; text?: string; base64?: string; error: string | null }

test('a file that two readers could understand differently is refused (conformance/one-meaning.json)', () => {
    const { cases } = JSON.parse(readFileSync(new URL('../../conformance/one-meaning.json', import.meta.url), 'utf8')) as { cases: Case[] };
    assert.ok(cases.length > 30);
    for (const { what, text, base64, error } of cases) {
        const read = (): unknown => readJson(textOf(text === undefined ? Buffer.from(base64 ?? '', 'base64') : Buffer.from(text)));
        if (error === null) assert.deepEqual(read(), JSON.parse(text ?? ''), what);
        else assert.throws(read, (e: Error) => e instanceof SyntaxError && (error === 'no JSON' ? /^not (JSON|UTF-8)/.test(e.message) : e.message.startsWith(`${error}, at `)), what);
    }
});

test('the place of a name that stands twice', () => {
    for (const [text, at] of [
        ['{"a":1,"a":2}', 'a'], ['{"x":{"a":1, "b":[{"c":1}], "a":2}}', 'x.a'], ['[{"a":1},{"a":1,"a":1}]', '1.a'], ['{"\\u0061":1,"a":2}', 'a'], ['{"l":[0,[1,2],{"b":0},{"a":[],"a":{}}]}', 'l.3.a'],
        ['{"a":{"b":1},"c":{"b":1,"b":1}}', 'c.b'], ['{"a":[{},{}],"b":1,"a":0}', 'a'], ['{"a":[1,2],"b":[{"a":1,"a":1}]}', 'b.0.a'],
    ] as const) assert.throws(() => readJson(text), { message: `${JSON.stringify(at.split('.').at(-1))} stands twice in an object, at ${at}` }, text);
    for (const t of ['{"a":1,"b":{"a":1}}', '[{"a":1},{"a":1}]', '{"a":"a","b":"a"}', '{"a":"{\\"a\\":1,\\"a\\":2}"}', '["a","a"]', '{}', '1', '{"a":["a","b","a"]}', '{"a":"\\\\","b":"\\\\"}', '["\\ud83d\\ude00", "\ud83d\ude00", -1e-999, 1E+5]']) assert.deepEqual(readJson(t), JSON.parse(t), t);
    // Half of a pair in a name, as it is or as an escape, and a number too large behind a minus sign.
    for (const t of ['{"\\ud800":1}', '"\ud800"', '"\\udc00\\ud800"', '[-1e999]', '{"a":[1,1E400]}']) assert.throws(() => readJson(t), /^SyntaxError: not JSON: /, t);
});
