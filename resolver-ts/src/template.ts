/** Templates: fixed text and named parts, matched in one pass. No regular expression. */
import { encodeId, type Codec } from './codecs.ts';

/** A named part of an address (`vars` in a definition). */
export interface Part {
    readonly name: string;
    readonly chars: ReadonlySet<string>;
    readonly min: number;
    readonly max: number;
    readonly lower: boolean;
    readonly prefix: string;
    readonly not: ReadonlySet<string>;
    readonly codec: Codec | null;
}

/**
 * Fixed texts and parts, in order. Loading a definition makes sure that a
 * part is last or followed by a fixed text whose first character the part
 * cannot contain, so there is one way to read a text at most.
 */
export type Template = readonly (string | Part)[];
export type Values = Map<string, string>;

/** Lower case for A to Z only: no other character changes. */
export function lowerAscii(text: string): string {
    let out = '';
    for (let i = 0; i < text.length; i++) {
        const c = text.charCodeAt(i);
        out += c >= 0x41 && c <= 0x5a ? String.fromCharCode(c + 32) : text.charAt(i);
    }
    return out;
}

/** The canonical value of a part, or null when the text is not one. */
export function readPart(part: Part, text: string): string | null {
    if (text.length < part.min || text.length > part.max) return null;
    const value = part.lower ? lowerAscii(text) : text;
    for (let i = 0; i < value.length; i++) if (!part.chars.has(value.charAt(i))) return null;
    if (!value.startsWith(part.prefix) || part.not.has(lowerAscii(value))) return null;
    if (part.codec !== null && encodeId(part.codec, value) === null) return null;
    return value;
}

/** Match the whole text; the parts found are added to `values`. A part that is there already must be the same. */
export function matchTemplate(template: Template, text: string, values: Values): boolean {
    let at = 0;
    for (const [i, piece] of template.entries()) {
        if (typeof piece === 'string') {
            if (!text.startsWith(piece, at)) return false;
            at += piece.length;
            continue;
        }
        const next = template[i + 1];
        const end = typeof next === 'string' ? text.indexOf(next.charAt(0), at) : text.length;
        if (end < 0) return false;
        const value = readPart(piece, text.slice(at, end));
        if (value === null || (values.get(piece.name) ?? value) !== value) return false;
        values.set(piece.name, value);
        at = end;
    }
    return at === text.length;
}

const complete = (piece: string | Part, read: number): boolean => (typeof piece === 'string' ? read === piece.length : read >= piece.min);
/** The characters a piece can have at a place of its text. */
function charsAt(piece: string | Part, read: number): Iterable<string> {
    if (typeof piece === 'string') return piece.charAt(read);
    if (read >= piece.max) return '';
    return read < piece.prefix.length ? piece.prefix.charAt(read) : [...piece.chars].filter((c) => !piece.lower || c === lowerAscii(c));
}

/** Whether one text can match both templates. Reserved words and codecs are left out: a doubt counts as yes. */
export function canMeet(a: Template, b: Template): boolean {
    const seen = new Set<string>();
    // i, j: the piece of a and of b; n, m: how many of its characters are read.
    const from = (i: number, n: number, j: number, m: number): boolean => {
        const place = `${i} ${n} ${j} ${m}`;
        if (seen.has(place)) return false;
        seen.add(place);
        const [x, y] = [a[i], b[j]];
        if (x === undefined && y === undefined) return true;
        if (x !== undefined && complete(x, n) && from(i + 1, 0, j, m)) return true;
        if (y !== undefined && complete(y, m) && from(i, n, j + 1, 0)) return true;
        if (x === undefined || y === undefined) return false;
        const other = new Set(charsAt(y, m));
        return [...charsAt(x, n)].some((c) => other.has(c)) && from(i, n + 1, j, m + 1);
    };
    return from(0, 0, 0, 0);
}

/** The text of a template, or null when a value is missing. */
export function fillTemplate(template: Template, values: Values): string | null {
    let out = '';
    for (const piece of template) {
        const text = typeof piece === 'string' ? piece : values.get(piece.name);
        if (text === undefined) return null;
        out += text;
    }
    return out;
}
