/**
 * How an item id is packed into the 8 bytes a vote can carry
 * (spec/TARGETS.md). A codec is exact in both directions: an id that does
 * not come back as it was is refused. The number 0 is no id.
 */
export const CODECS = ['u64', 'base36-u64', 'base64url8', 'tid-u64'] as const;
export type Codec = (typeof CODECS)[number];

const U64_MAX = (1n << 64n) - 1n;
const DIGITS = '0123456789';
const BASE36 = '0123456789abcdefghijklmnopqrstuvwxyz';
const BASE64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const SORTABLE32 = '234567abcdefghijklmnopqrstuvwxyz';

/** Read `text` as digits of `alphabet`; at most 20 of them, so the number stays small. */
function read(alphabet: string, text: string): bigint | null {
    if (text === '' || text.length > 20) return null;
    let n = 0n;
    for (const c of text) {
        const digit = alphabet.indexOf(c);
        if (digit < 0) return null;
        n = n * BigInt(alphabet.length) + BigInt(digit);
    }
    return n;
}

/** The digits of `n`, filled on the left to `width`. */
function write(alphabet: string, n: bigint, width = 1): string {
    const base = BigInt(alphabet.length);
    let text = '';
    for (; n > 0n; n /= base) text = alphabet.charAt(Number(n % base)) + text;
    return text.padStart(width, alphabet.charAt(0));
}

/** The id of a number, or null when it has none in this codec. */
export function decodeId(codec: Codec, n: bigint): string | null {
    if (n <= 0n || n > U64_MAX) return null;
    switch (codec) {
        case 'u64': return write(DIGITS, n);
        case 'base36-u64': return write(BASE36, n);
        // 11 characters hold 66 bits: the 8 bytes, then two zero bits.
        case 'base64url8': return write(BASE64URL, n << 2n, 11);
        // The top bit of the 64 is always zero.
        case 'tid-u64': return n >> 63n ? null : write(SORTABLE32, n, 13);
    }
}

/** The number of an id, or null when it is not exactly the text decodeId gives. */
export function encodeId(codec: Codec, id: string): bigint | null {
    let n: bigint | null;
    switch (codec) {
        case 'u64': n = read(DIGITS, id); break;
        case 'base36-u64': n = read(BASE36, id); break;
        case 'base64url8': n = read(BASE64URL, id); n = n === null ? null : n >> 2n; break;
        case 'tid-u64': n = read(SORTABLE32, id); break;
    }
    return n !== null && decodeId(codec, n) === id ? n : null;
}
