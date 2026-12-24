import { readFileSync } from 'node:fs';

type Json = Record<string, unknown>;
interface Change { why: string; at?: string; set?: Record<string, unknown>; remove?: string[]; repeat?: Record<string, [times: number, value: unknown]> }

const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

function parent(root: Json, path: string): [Json, string] {
    const keys = path.split('.');
    const last = keys.pop() ?? '';
    let at = root;
    for (const k of keys) {
        const next = at[k];
        if (typeof next !== 'object' || next === null) throw new Error(`bad-definitions.json: no ${path} in demo.json`);
        at = next as Json;
    }
    return [at, last];
}

/**
 * demo.json with one mistake at a time (bad-definitions.json), and the field
 * the mistake is found at. `repeat` puts one value many times in a list, or in
 * an object under k0, k1, ...
 */
export function badDefinitions(): { why: string; at: string; definition: Json }[] {
    return (read('./bad-definitions.json') as Change[]).map(({ why, at: where, set = {}, remove = [], repeat = {} }) => {
        const definition = read('./demo.json') as Json;
        for (const [path, value] of Object.entries(set)) {
            const [at, key] = parent(definition, path);
            at[key] = value;
        }
        for (const path of remove) {
            const [at, key] = parent(definition, path);
            if (!(key in at)) throw new Error(`bad-definitions.json: no ${path} in demo.json`);
            delete at[key];
        }
        for (const [path, [times, value]] of Object.entries(repeat)) {
            const [at, key] = parent(definition, path);
            const copies = Array.from({ length: times }, () => value);
            at[key] = Array.isArray(at[key]) ? copies : Object.fromEntries(copies.map((v, i) => [`k${i}`, v]));
        }
        return { why, at: where ?? Object.keys(set)[0] ?? remove[0] ?? Object.keys(repeat)[0] ?? '', definition };
    });
}
