/**
 * Three networks and a register for the tests of the tools, in tree/. A fixed
 * copy: a network that is added or changed in networks/ never breaks a test
 * here. "npm run networks" checks the real ones.
 */
import assert from 'node:assert/strict';
import { readTree, type Tree } from '../lib/tree.ts';

export const TREE = new URL('./tree/', import.meta.url);
export const tree = readTree(TREE);

/** The tree with some texts replaced: [file, from, to]. */
export function changed(...edits: [file: string, from: string | RegExp, to: string][]): Tree {
    const files = new Map(tree.files);
    for (const [file, from, to] of edits) {
        const text = files.get(file);
        assert.ok(text !== undefined, file);
        const next = text.replace(from, to);
        assert.notEqual(next, text, `${file}: nothing to replace`);
        files.set(file, next);
    }
    return { files };
}
