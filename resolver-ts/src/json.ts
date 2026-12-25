/** JSON with one meaning: what two readers could understand differently is refused. */

/** Brackets one in the other, at most: other readers stop there. */
const DEPTH = 127;

const notJson = (why: string): SyntaxError => new SyntaxError(`not JSON: ${why}`);

/**
 * The value of a JSON text. JSON.parse says nothing when a name stands twice
 * in one object and keeps the last value, so a reader of the file would see one
 * and the apps use another. It also takes half of a surrogate pair, a number too
 * large and any depth, where other readers refuse the text. Throws a
 * SyntaxError that says what is wrong.
 */
export function readJson(text: string): unknown {
    let value: unknown;
    try {
        value = JSON.parse(text);
    } catch (e) {
        throw e instanceof SyntaxError ? notJson(e.message) : e;
    }
    check(text);
    return value;
}

/** Reads a text that is JSON once more, for what JSON.parse lets through. */
function check(text: string): void {
    const levels: { readonly names: Set<string> | null; at: string | number }[] = []; // one for each { or [ that is open
    let isName = false;
    for (const [token] of text.matchAll(/"[^"\\]*(?:\\.[^"\\]*)*"|[-0-9][-+.0-9Ee]*|[{}[\],]/g)) {
        const level = levels.at(-1);
        if (token.startsWith('"')) {
            const string = JSON.parse(token) as string; // "\u0069d" is "id"
            if (/\p{Surrogate}/u.test(string)) throw notJson(`${token} holds half of a surrogate pair`);
            if (!isName || !level?.names) continue;
            level.at = string;
            if (level.names.has(string)) throw new SyntaxError(`${JSON.stringify(string)} stands twice in an object, at ${levels.map((l) => l.at).join('.')}`);
            level.names.add(string);
            isName = false;
        } else if (token === '{' || token === '[') {
            levels.push({ names: token === '{' ? new Set() : null, at: 0 });
            if (levels.length > DEPTH) throw notJson(`more than ${DEPTH} brackets one in the other`);
            isName = token === '{';
        } else if (token === '}' || token === ']') levels.pop();
        else if (token === ',') {
            if (level?.names === null) level.at = Number(level.at) + 1;
            isName = level?.names instanceof Set;
        } else if (!Number.isFinite(Number(token))) throw notJson(`${token} is too large`);
    }
}
