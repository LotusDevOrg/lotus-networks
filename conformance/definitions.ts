import { readFileSync } from 'node:fs';
import type { Answer, Item, Question } from '../tools/lib/engine.ts';

type Json = Record<string, unknown>;
interface Change { why: string; set?: Record<string, unknown>; remove?: string[]; repeat?: Record<string, [times: number, value: unknown]> }

const read = (file: string): unknown => JSON.parse(readFileSync(new URL(file, import.meta.url), 'utf8'));

function parent(root: Json, path: string): [Json, string] {
    const keys = path.split('.');
    const last = keys.pop() ?? '';
    let at = root;
    for (const k of keys) {
        const next = at[k];
        if (typeof next !== 'object' || next === null) throw new Error(`no ${path} in demo.json`);
        at = next as Json;
    }
    return [at, last];
}

/** demo.json with changes. `repeat` puts one value many times in a list, or in an object under k0, k1, ... */
function changed({ set = {}, remove = [], repeat = {} }: Change): Json {
    const definition = read('./demo.json') as Json;
    for (const [path, value] of Object.entries(set)) {
        const [at, key] = parent(definition, path);
        at[key] = value;
    }
    for (const path of remove) {
        const [at, key] = parent(definition, path);
        if (!(key in at)) throw new Error(`no ${path} in demo.json`);
        delete at[key];
    }
    for (const [path, [times, value]] of Object.entries(repeat)) {
        const [at, key] = parent(definition, path);
        const copies = Array.from({ length: times }, () => value);
        at[key] = Array.isArray(at[key]) ? copies : Object.fromEntries(copies.map((v, i) => [`k${i}`, v]));
    }
    return definition;
}

/** demo.json with one mistake at a time (bad-definitions.json), and the field the mistake is found at. */
export function badDefinitions(): { why: string; at: string; definition: Json }[] {
    return (read('./bad-definitions.json') as (Change & { at?: string })[]).map((change) => {
        const [first = ''] = [change.set, change.remove, change.repeat].flatMap((c) => (Array.isArray(c) ? c : Object.keys(c ?? {})));
        return { why: change.why, at: change.at ?? first, definition: changed(change) };
    });
}

export interface GoodCase { readonly question: Extract<Question, { ask: 'resolve' | 'resolveText' | 'permalink' | 'entityKey' }>; readonly answer: string }

/**
 * Definitions that load (good-definitions.json), for the rules that demo.json
 * does not show, each with addresses, texts, targets (for their address) or
 * sites (for their key) and the answers. `page` is an element of the page that shows message 42 of
 * @alice, in the room 1001234567; `owner` is one more attribute of it.
 */
export function goodDefinitions(): { why: string; definition: Json; cases: GoodCase[] }[] {
    const attributes = { 'data-post': 'alice/42', 'data-view': Buffer.from('{"c":-1001234567,"p":42}').toString('base64url') };
    return (read('./good-definitions.json') as (Change & { cases: ({ answer: string } & ({ text: string } | { target: Item } | { site: string } | { address: string; page?: true; owner?: string }))[] })[]).map((change) => ({
        why: change.why, definition: changed(change),
        cases: change.cases.map((c): GoodCase => {
            if ('text' in c) return { answer: c.answer, question: { ask: 'resolveText', text: c.text } };
            if ('target' in c) return { answer: c.answer, question: { ask: 'permalink', target: c.target } };
            if ('site' in c) return { answer: c.answer, question: { ask: 'entityKey', text: c.site } };
            const page = { address: 'https://demo.example/n/alice', attributes: c.owner === undefined ? attributes : { ...attributes, 'data-owner': c.owner } };
            return { answer: c.answer, question: { ask: 'resolve', text: c.address, ...(c.page && { page }) } };
        }),
    }));
}

/** An answer in one line: an address; the key of a site, and whether the address is one page of it; the kind, the profile and the post of a target and what it claims; or why there is none. */
export function inShort(a: Answer | undefined): string {
    if (typeof a !== 'object' || a === null) return a === null ? 'none' : String(a);
    if ('key' in a && 'page' in a) return a.page ? `${a.key} page` : a.key;
    if (!('result' in a)) throw new Error(`no answer to an address or a text: ${JSON.stringify(a)}`);
    if (a.result === 'target') return [a.target.kind, a.target.profile, a.target.post ?? '-', ...a.target.claimed].join(' ');
    return a.result === 'refused' ? `refused ${a.reason}` : a.result;
}
