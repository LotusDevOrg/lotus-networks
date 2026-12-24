/**
 * The strict address reader (spec/DEFINITION.md, "Reading an address").
 * Hand-written on purpose: the platform's URL class repairs what it reads
 * (back-slashes, dots, tabs, encodings), and two languages repair
 * differently. This one repairs nothing: any doubt is a bad address.
 */
import { lowerAscii } from './template.ts';

export const ADDRESS_MAX = 2048;

/** An address cut at its host. The rest is read only when a network has the host. */
export interface Link {
    readonly host: string;
    readonly rest: string;
}

/** The path and the query of an address on a known host. */
export interface Location {
    readonly path: readonly string[];
    /** By name; null when the name is there more than once. */
    readonly query: ReadonlyMap<string, string | null>;
    /** A parameter name holds a percent sign, so it could be any name in disguise. */
    readonly hiddenName: boolean;
}

function cut(text: string, mark: string): [string, string | null] {
    const at = text.indexOf(mark);
    return at < 0 ? [text, null] : [text.slice(0, at), text.slice(at + 1)];
}

/** Letters, digits and dashes between single dots: no user part, port, bracket or encoded character. */
const HOST = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

export function readLink(text: unknown): Link | null {
    if (typeof text !== 'string' || text.length > ADDRESS_MAX) return null;
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        if (c < 0x21 || c > 0x7e || c === 0x5c /* \ */) return null;
    }
    if (lowerAscii(text.slice(0, 8)) !== 'https://') return null;
    let end = 8;
    while (end < text.length && !'/?#'.includes(text.charAt(end))) end++;
    const host = lowerAscii(text.slice(8, end));
    return HOST.test(host) ? { host, rest: text.slice(end) } : null;
}

export function readLocation(rest: string): Location | null {
    const [beforeFragment] = cut(rest, '#');
    const [path, search] = cut(beforeFragment, '?');
    const segments = path.split('/').slice(1); // nothing stands before the first slash
    if (segments.at(-1) === '') segments.pop(); // one slash at the end
    for (const s of segments) if (s === '' || s === '.' || s === '..' || s.includes('%')) return null;

    const query = new Map<string, string | null>();
    let hiddenName = false;
    for (const pair of search === null ? [] : search.split('&')) {
        const [name, value] = cut(pair, '=');
        if (name.includes('%')) hiddenName = true;
        query.set(name, query.has(name) ? null : value ?? '');
    }
    return { path: segments, query, hiddenName };
}
