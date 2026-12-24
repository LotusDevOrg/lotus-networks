import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keyTwice } from '../lib/tree.ts';

test('a key that is there twice in one object', () => {
    for (const t of ['{"a":1,"a":2}', '{"x":{"a":1, "b":[{"c":1}], "a":2}}', '[{"a":1},{"a":1,"a":1}]', '{"\\u0061":1,"a":2}']) assert.equal(keyTwice(t), 'a', t);
    for (const t of ['{"a":1,"b":{"a":1}}', '[{"a":1},{"a":1}]', '{"a":"a","b":"a"}', '{"a":"{\\"a\\":1,\\"a\\":2}"}', '["a","a"]', '{}', '1', '{"a":["a","b","a"]}']) assert.equal(keyTwice(t), null, t);
});
