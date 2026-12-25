/** Which name a reader takes for another one: the rule of spec/DEFINITION.md, "Names that read alike". */

/** Letters of other scripts that look like a Latin one, in lower case. */
const LOOKS_LIKE = new Map([...'\u0430a\u0432b\u0435e\u0456i\u0458j\u043ak\u043cm\u043dh\u043eo\u0440p\u0441c\u0442t\u0443y\u0445x\u0455s\u051bq\u051dw\u04cfl\u0501d\u03b1a\u03b2b\u03b5e\u03b6z\u03b7n\u03b9i\u03bak\u03bcm\u03bdv\u03bfo\u03c1p\u03c4t\u03c5u\u03c7x\u0131i\u0142l\u00f8o'].flatMap((c, i, all) => (i % 2 === 0 ? [[c, all[i + 1] ?? ''] as const] : [])));
/** Letters and digits that look alike, as one of them. "|" passes for a letter too. */
const ALIKE = new Map(['il', '1l', '|l', '0o', '3e', '4a', '5s', '7t', '8b', '9g', '6g', 'qg', '2z'].map((pair) => [pair.charAt(0), pair.charAt(1)] as const));
/** Two letters that look like one. */
const PAIRS = [['m', 'rn'], ['w', 'vv'], ['d', 'cl']] as const;
/** A brand of so many letters is found anywhere in a name; a shorter one, such as "X", as one or more whole words of it. */
const LONG = 5;

/** The name of a site or a product, or an ordinary word such as "poker", which is only taken as the whole name. */
export type NameGroup = 'brand' | 'word';

/** The letters and digits of a name, look-alikes as one; before which of them a word starts, and before which a space or a sign stands. */
interface Read { readonly letters: readonly string[]; readonly starts: readonly boolean[]; readonly apart: readonly boolean[] }

function read(name: string): Read {
    const [letters, starts, apart]: [string[], boolean[], boolean[]] = [[], [], []];
    const chars = [...name.normalize('NFKD').replace(/\p{M}/gu, '')];
    const is = (kind: RegExp, i: number): boolean => kind.test(chars[i] ?? ' ');
    const [any, letter, capital, small] = [/[\p{L}\p{N}|]/u, /[\p{L}|]/u, /\p{Lu}/u, /\p{Ll}/u];
    chars.forEach((char, i) => {
        if (!any.test(char)) return;
        const alone = !is(any, i - 1);
        // "u|T" in YouTube, "L|F" in XMLFeed, and between a letter and a digit
        const start = alone || (is(capital, i) && (is(small, i - 1) || (is(capital, i - 1) && is(small, i + 1)))) || is(letter, i) !== is(letter, i - 1);
        [...char.toLowerCase()].forEach((c, n) => {
            const latin = LOOKS_LIKE.get(c) ?? c;
            letters.push(ALIKE.get(latin) ?? latin);
            starts.push(n === 0 && start);
            apart.push(n === 0 && alone);
        });
    });
    return { letters, starts, apart };
}

/** Where `key` ends in the letters when it begins at `at`, each of its letters also written as its pair; -1 when it is not there. */
function endOf(key: string, letters: readonly string[], at: number): number {
    for (const c of key) {
        const pair = PAIRS.find(([one]) => one === c)?.[1];
        if (letters[at] === c) at++;
        else if (pair !== undefined && letters[at] === pair.charAt(0) && letters[at + 1] === pair.charAt(1)) at += 2;
        else return -1;
    }
    return at;
}

/** Whether a name has a letter or a digit at all. */
export const hasLetter = (name: string): boolean => read(name).letters.length > 0;

/**
 * Whether `name`, for a reader, is the `known` one or holds it. The pairs of
 * letters are replaced in the known name only: in "twitternews", the "rn" is
 * the end of one word and the start of the next.
 */
export function readsLike(name: string, known: string, group: NameGroup): 'is' | 'holds' | null {
    const key = PAIRS.reduce((letters, [one, two]) => letters.replaceAll(two, one), read(known).letters.join(''));
    const { letters, starts, apart } = read(name);
    if (key === '') return null;
    if (endOf(key, letters, 0) === letters.length) return 'is';
    if (group === 'word') return null;
    const found = letters.some((_, at) => {
        const end = endOf(key, letters, at);
        if (end < 0) return false;
        // "Pilot USA" does not hold "lotus": what runs over a space begins with a word.
        if (key.length >= LONG) return starts[at] === true || !apart.slice(at + 1, end).includes(true);
        return starts[at] === true && (end === letters.length || starts[end] === true);
    });
    return found ? 'holds' : null;
}
