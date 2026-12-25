/** Random questions from a seed: the cases of the networks, changed a little, so that most of them stand at the edge of a rule. */
import type { Question } from '../tools/lib/engine.ts';
import type { Target } from '../resolver-ts/src/index.ts';
import { pageOf, type Definition, type Vectors } from '../tools/lib/vectors.ts';

export interface Random {
    below(n: number): number;
    pick<T>(from: readonly T[]): T;
}

/** The same numbers on every computer for one seed (xorshift, 32 bits). */
export function random(seed: number): Random {
    let state = (Math.imul(seed, 0x9e3779b1) ^ 0x2545f491) | 1;
    const below = (n: number): number => {
        state ^= state << 13;
        state ^= state >>> 17;
        state ^= state << 5;
        return (state >>> 0) % n;
    };
    return { below, pick: (from) => from[below(from.length)]! };
}

/** Pieces that mean something to a reader of addresses, of texts, of JSON or of scripts. */
const PIECES = [
    '/', '//', '/', '?', '&', '=', '#', '.', '..', '...', '-', '_', '~', '@', ':', '+', '%', '%2f', '%252F', '%76', '%25', '\\', ' ', '\n', ':/', '&#047;', '&sol;', '&#92;', '&#x5C', '&#1047;', '&amp;', '&colon;', '&period;', '\u0085', '\u00a0', '\u3000', '\u200b', '\u200b', '\u2069', '\u3092', '\u3092\u898b', '\u2014', '\u30fc', '\u300d', '\uff1f', '\u2753', '\u25cb', '\ud83d\ude02', '%E3%80%82', '%0A', '\uff11', '\uff0f', '\u2028', '"', '<', '>', '`',
    '(', ')', '[', ']', '{', '}', "'", '*', ',', ';', '!', '|', '\u3002', '\u00bb', '\u2026', '\ud83d\udc4d', '\u0430', '\u212a', '\u0130', '\u0660', '0', '1', '9', '00', 'a', 'Z', 'i', 'c', 's', 'v', 'login', 'status', 'https://', 'HTTPS://', 'http://', '://',
    'https', 'www.', '?v=', '?s=20', '&lc=1', '?comment=7', '?single', ':443/', './', '&#47;', '&#x2F;', ':1', '](', '_see ', '18446744073709551615', '18446744073709551616', '-100', 'x.com/', 't.me/', 'youtu.be/', 'demo.example/', 'other.example/',
];

const chars = (text: string): string[] => [...text];

/** One small change of a text: something put in, taken out, doubled, exchanged, or folded. */
function change({ below, pick }: Random, text: string, pool: readonly string[]): string {
    const all = chars(text);
    const at = below(all.length + 1);
    const [before, after] = [all.slice(0, at).join(''), all.slice(at).join('')];
    switch (below(9)) {
        case 0: case 1: case 2: return before + pick(PIECES) + after;
        case 3: return before + chars(after).slice(1 + below(3)).join('');
        case 4: return before + pick(PIECES) + chars(after).slice(1).join('');
        case 5: return below(2) === 0 ? before + after.toUpperCase() : before.toLowerCase() + after;
        case 6: return before + chars(pick(pool)).slice(below(12)).join('');
        case 7: return text + pick(PIECES);
        default: { const c = after.charCodeAt(0); return c < 128 ? `${before}%${c.toString(16)}${after.slice(1)}` : before; }
    }
}

/** Questions about these networks, about more addresses, and about the targets of those. */
export function questions(from: Random, count: number, networks: readonly { definition: Definition; vectors: Vectors }[], more: readonly string[] = [], moreTargets: readonly Target[] = []): Question[] {
    const { below, pick } = from;
    const vectors = networks.map((n) => n.vectors);
    const addresses = [...more, ...vectors.flatMap((v) => [...v.target.flatMap((t) => [t.address, t.permalink]), ...v.same.flatMap((s) => s.variants), ...v.none.map((n) => n.address), ...v.forgery, ...v.short_link, ...(v.page_id ?? []).map((c) => c.address)])];
    const pages = vectors.flatMap((v) => (v.page_id ?? []).map((c) => ({ address: c.address, page: pageOf(c.page) })));
    const scripts = vectors.flatMap((v) => [...(v.chain ?? []), ...(v.old ?? [])].map((c) => c.script));
    const targets = [...moreTargets, ...networks.flatMap(({ definition: d, vectors: v }) => v.target.map((t): Target => ({ network: d.id, number: d.rank.byte, kind: t.kind, profile: t.profile, post: t.post ?? null, claimed: t.claimed })))];
    const kinds = [...new Set(targets.map((t) => t.kind))];
    const changed = (text: string, pool: readonly string[], most: number): string => {
        for (let n = Math.max(0, below(most + 3) - 2); n > 0; n--) text = change(from, text, pool);
        return text;
    };
    const profiles = targets.map((t) => t.profile);
    const target = () => {
        const t = pick(targets);
        const post = pick([t.post, t.post, null, '0', '1', '042', '18446744073709551615', '18446744073709551616', String(below(1 << 30))]);
        return { ...t, kind: below(4) === 0 ? pick(kinds) : t.kind, number: below(6) === 0 ? below(256) : t.number, profile: changed(t.profile, profiles, 2), post };
    };
    const question = (): Question => {
        switch (below(12)) {
            case 0: case 1: case 2: case 3: return { ask: 'resolve', text: changed(pick(addresses), addresses, 3) };
            case 4: case 5: {
                const { address, page } = pick(pages);
                const attributes = Object.fromEntries(Object.entries(page.attributes ?? {}).map(([name, value]) => {
                    if (value === null || below(3) > 0) return [name, value];
                    const plain = Buffer.from(value, 'base64url').toString('latin1');
                    const inside = plain.startsWith('{') && below(4) > 0;
                    return [name, inside ? Buffer.from(changed(plain, [plain], 2), 'utf8').toString('base64url') : changed(value, [value], 2)];
                }));
                return { ask: 'resolve', text: changed(address, addresses, below(3) === 0 ? 2 : 0), page: { ...page, ...(page.address === undefined ? {} : { address: changed(page.address, addresses, below(4) === 0 ? 1 : 0) }), attributes } };
            }
            case 6: case 7: case 8: {
                let text = '';
                for (let n = 1 + below(3); n > 0; n--) text += pick(['', '', 'see ', '_', '~', '-_see ', '(', '\u00ab', 'x']) + changed(pick(addresses), addresses, 1) + pick(PIECES) + pick(['', ' ', '_', '~', ')', '.', 'x']);
                return { ask: 'resolveText', text: changed(text, addresses, 1) };
            }
            case 9: return below(3) === 0 ? { ask: 'asWritten', target: { ...target(), post: pick([null, '42']) } } : { ask: 'permalink', target: target() };
            case 10: return below(2) === 0 ? { ask: 'voteScript', target: target(), direction: pick(['for', 'against']) } : { ask: 'targetOfVote', vote: { ...target(), number: below(3) === 0 ? below(256) : pick(targets).number ?? 0 } };
            default: {
                const bytes = pick(scripts).match(/../g) ?? [];
                for (let n = below(4); n > 0; n--) {
                    const at = below(bytes.length + 1);
                    const byte = pick(['00', '01', '08', '30', '41', '4b', '4c', '51', '7f', 'ff', below(256).toString(16).padStart(2, '0')]);
                    bytes.splice(at, below(2), ...(below(3) === 0 ? [] : [byte]));
                }
                return { ask: 'readVote', script: bytes.join('') };
            }
        }
    };
    return Array.from({ length: count }, question);
}

/** As they stand in the file: numbers just beside a whole one, and other ways to write it. */
const RAW = ['10.000000000000001', '0.99999999999999994', '0.999999999999999944', '4.0000000000000001', '1.0', '1e1', '-0', '-1', '1e-400', '9007199254740993', '18446744073709551616', '1e300'];
/** Letters of other scripts that become one of a to z in upper or in lower case. */
const TWINS: Readonly<Record<string, string>> = { s: '\u017f', i: '\u0131', k: '\u212a', f: '\ufb00' };

/** A definition with one value anywhere in it taken out, exchanged, written in another way or put somewhere else. */
export function changedDefinition({ below, pick }: Random, definition: object): string {
    const copy = JSON.parse(JSON.stringify(definition)) as unknown;
    const places: { holder: Record<string, unknown>; key: string }[] = [];
    const walk = (value: unknown): void => {
        if (typeof value !== 'object' || value === null) return;
        for (const key of Object.keys(value)) {
            places.push({ holder: value as Record<string, unknown>, key });
            walk((value as Record<string, unknown>)[key]);
        }
    };
    walk(copy);
    const { holder, key } = pick(places);
    const other = pick(places);
    const value = holder[key];
    const texts = ['', 'a', 'A', '-', '{user}', '{number}', '{room}', '{user}/{number}', '@{user}', 'g:{group}', 'x.com', 'demo.example', 'https://demo.example/{user}', 'u64', 'base36-u64', 'lower', 'exact', 'post', 'profile', 'video', 'scoped', '0-9', 'a-z', 'A-Za-z0-9', '.', '..', 'login', '1.2.3', '01.2.3', 'data-a', 'xn--a.example', 'a.1', '\u00df', '\u00e9', '\u65e5', '\u{1f44d}', '\u200b', ' ', '\0'];
    switch (below(typeof value === 'number' || typeof value === 'string' ? 8 : 6)) {
        case 0: if (Array.isArray(holder)) holder.splice(Number(key), 1); else delete holder[key]; break;
        case 1: holder[key] = JSON.parse(JSON.stringify(other.holder[other.key])); break;
        case 2: if (Array.isArray(holder)) holder.push(value); else holder[pick(['x', 'more', 'query', 'host', 'prefix', 'not', 'codec', 'bound'])] = value; break;
        case 3: holder[key] = typeof value === 'number' ? value + pick([-1, 1, 0.5, 64]) : pick([null, true, 0, 1, 1.5, 64, 65, 255, 256, [], {}]); break;
        case 4: holder[key] = typeof value === 'string' ? value + pick(texts) : [value]; break;
        case 5: holder[key] = pick(texts); break;
        default: {
            if (typeof value === 'string') { holder[key] = value.replace(new RegExp(pick(Object.keys(TWINS))), (c) => TWINS[c] ?? c); break; }
            holder[key] = 'the raw number';
            return JSON.stringify(copy).replace('"the raw number"', pick(RAW));
        }
    }
    return JSON.stringify(copy);
}

/** A definition with one name twice in one object, anywhere in it, and what both resolvers say about it. */
export function doubledName({ below, pick }: Random, definition: object): { source: string; message: string } {
    const objects: { holder: Record<string, unknown>; at: string[] }[] = [];
    const walk = (value: unknown, at: string[]): void => {
        if (typeof value !== 'object' || value === null) return;
        if (!Array.isArray(value) && Object.keys(value).length > 0) objects.push({ holder: value as Record<string, unknown>, at });
        for (const [key, inner] of Object.entries(value)) walk(inner, [...at, key]);
    };
    walk(definition, []);
    const { holder, at } = pick(objects);
    const names = Object.keys(holder);
    const name = pick(names);
    const letter = below(name.length);
    const escaped = `"${name.slice(0, letter)}\\u${name.charCodeAt(letter).toString(16).padStart(4, '0')}${name.slice(letter + 1)}"`;
    const one = (key: string, value: unknown, written = JSON.stringify(key)): string => `${written}:${pick(['', ' ', '\n'])}${text(value)}`;
    function text(value: unknown): string {
        if (typeof value !== 'object' || value === null) return JSON.stringify(value);
        if (Array.isArray(value)) return `[${value.map(text).join(',')}]`;
        const members = Object.entries(value).map(([key, inner]) => one(key, inner));
        // Behind the first one or at the end, with the same value or another.
        if (value === holder) members.splice(names.indexOf(name) + 1 + below(names.length - names.indexOf(name)), 0, one(name, pick([holder[name], null, 1, {}, [name], { [name]: name }]), below(2) === 0 ? escaped : undefined));
        return `{${members.join(',')}}`;
    }
    return { source: text(definition), message: `${JSON.stringify(name)} stands twice in an object, at ${[...at, name].join('.')}` };
}

export interface EntityCases { key: { address: string }[]; none: { address: string }[]; forgery: string[]; id: { key: string }[]; bad_key: { key: string }[] }

/** Questions about addresses of websites and of Wikidata, and about keys: right ones, small changes of them, and numbers with their check digit. */
export function entityQuestions(from: Random, count: number, addresses: readonly string[], keys: readonly string[]): Question[] {
    const { below, pick } = from;
    const pieces = ['www.', 'wikidata.org', 'm.', 'x.com', 't.me', '.co.uk', 'demo.example', 'outside.example', '?', '#', '/', '/wiki/', '/entity/', 'Special:EntityPage/', 'Q243', 'Q0', '?uselang=fr', '&', '.', '..', '-', '--', '0', '1', '9', '0x1', 'a', 'Z', '\u00e9', '\u65e5', '\u{1f44d}', ':', ' ', 'coll:', 'dns:', 'wd:', '356000000', 'a'.repeat(63), 'a.'.repeat(60)];
    const changed = (text: string): string => {
        for (let n = below(3); n > 0; n--) {
            const all = chars(text);
            const at = below(all.length + 1);
            text = all.slice(0, at).join('') + pick([...pieces, '', '']) + all.slice(at + below(3)).join('');
        }
        return text;
    };
    // One in ten has the right check digit, one in five the right sum of La Poste.
    const digits = (n: number): string => Array.from({ length: n }, () => below(10)).join('');
    const key = (): string => pick([() => changed(pick(keys)), () => `fr-siren:${digits(9)}`, () => `fr-siret:${digits(14)}`, () => `fr-siret:356000000${digits(5)}`, () => `wd:Q${1 + below(1 << 30)}`])();
    return Array.from({ length: count }, (): Question => (below(3) === 0 ? { ask: 'entityKey', text: changed(pick(addresses)) } : { ask: pick(['checkKey', 'entityTarget']), key: key() }));
}
