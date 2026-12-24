/**
 * The JSON object some sites keep in an attribute of their page, as base64url
 * (spec/DEFINITION.md, "An id that only the page has"). Hand-written on
 * purpose: JSON readers differ on repeated keys, large numbers and spaces,
 * and every resolver must read the same thing. What is not a flat object of
 * plain values is not read at all.
 */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const FIELDS_MAX = 32;

/** The text behind base64url without padding; null unless all of it is printable ASCII without a back-slash. */
function decode(text: string): string | null {
    let out = '';
    let bits = 0;
    let held = 0;
    for (const c of text) {
        const six = ALPHABET.indexOf(c);
        if (six < 0) return null;
        bits = (bits << 6) | six;
        held += 6;
        if (held < 8) continue;
        held -= 8;
        const byte = bits >> held;
        if (byte < 0x20 || byte > 0x7e || byte === 0x5c) return null;
        out += String.fromCharCode(byte);
        bits &= (1 << held) - 1;
    }
    // A character too many, or bits that no byte holds: not what an encoder writes.
    return held < 6 && bits === 0 ? out : null;
}

/** The whole numbers of the object, by name and as they are written; null when it is not one. */
export function readFields(attribute: string): ReadonlyMap<string, string> | null {
    const json = decode(attribute);
    if (json === null || json.charAt(0) !== '{') return null;
    const names = new Set<string>();
    const numbers = new Map<string, string>();
    let at = 0;
    const quoted = (): string | null => {
        const end = json.charAt(at) === '"' ? json.indexOf('"', at + 1) : -1;
        if (end < 0) return null;
        const text = json.slice(at + 1, end);
        at = end + 1;
        return text;
    };
    do {
        at++; // the brace or the comma
        const name = quoted();
        if (name === null || json.charAt(at) !== ':' || names.has(name) || names.size === FIELDS_MAX) return null;
        names.add(name);
        at++;
        if (json.charAt(at) === '"') {
            if (quoted() === null) return null;
            continue;
        }
        const start = at;
        while (at < json.length && json.charAt(at) !== ',' && json.charAt(at) !== '}') at++;
        const word = json.slice(start, at);
        if (word === 'true' || word === 'false' || word === 'null') continue;
        if (!/^-?(0|[1-9][0-9]*)$/.test(word)) return null;
        if (Number.isSafeInteger(Number(word))) numbers.set(name, word);
    } while (json.charAt(at) === ',');
    return json.slice(at) === '}' ? numbers : null;
}
