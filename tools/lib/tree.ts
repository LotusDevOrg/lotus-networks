/** The files the checks look at, from the disk or from a commit, and strict JSON. */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, type Dirent } from 'node:fs';
import { fileURLToPath } from 'node:url';

export interface Tree {
    /** Path from the root of the repository → text. */
    readonly files: ReadonlyMap<string, string>;
}

const FILES = ['register.json', 'REGISTER.md'];
const wanted = (path: string): boolean => FILES.includes(path) || path.startsWith('networks/');

/** The files of a working copy. */
export function readTree(root: URL): Tree {
    const path = (e: Dirent): string => `${e.parentPath.slice(fileURLToPath(root).length)}/${e.name}`.replaceAll('//', '/');
    const under = readdirSync(new URL('networks/', root), { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => {
        // A link could lead out of the repository.
        if (!e.isFile()) throw new Error(`${path(e)}: must be a plain file or folder`);
        return path(e);
    });
    return { files: new Map([...FILES, ...under.sort()].map((f) => [f, readFileSync(new URL(f, root), 'utf8')])) };
}

/** The same files in a commit. Throws when git does not know it. */
export function readCommit(root: URL, commit: string): Tree {
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: fileURLToPath(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 });
    const sha = git('rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`).trim();
    const paths = git('ls-tree', '-r', '--name-only', '-z', sha).split('\0').filter(wanted);
    return { files: new Map(paths.map((p) => [p, git('show', `${sha}:${p}`)])) };
}

/** The content of a JSON file. The error names the file. */
export function jsonOf(tree: Tree, path: string): unknown {
    try {
        return JSON.parse(tree.files.get(path) ?? '');
    } catch (e) {
        throw new Error(`${path}: not JSON: ${(e as SyntaxError).message}`);
    }
}

/** The ids of the folders of networks/. */
export function networkIds(tree: Tree): string[] {
    return [...new Set([...tree.files.keys()].flatMap((f) => (f.startsWith('networks/') ? [f.split('/')[1] ?? ''] : [])))].sort();
}

/**
 * The first key that is there twice in one object of a JSON text that
 * parses, or null. JSON.parse keeps the last one without a word, so a
 * reader of the file would see one value and the apps use another.
 */
export function keyTwice(text: string): string | null {
    const open: (Set<string> | null)[] = []; // one entry per { or [; null for a list
    let isKey = false;
    for (let i = 0; i < text.length; i++) {
        const c = text.charAt(i);
        if (c === '"') {
            const start = i;
            for (i++; text.charAt(i) !== '"'; i++) if (text.charAt(i) === '\\') i++;
            const keys = open.at(-1);
            if (!isKey || !keys) continue;
            const key = JSON.parse(text.slice(start, i + 1)) as string;
            if (keys.has(key)) return key;
            keys.add(key);
            isKey = false;
        } else if (c === '{' || c === '[') {
            open.push(c === '{' ? new Set() : null);
            isKey = c === '{';
        } else if (c === '}' || c === ']') {
            open.pop();
            isKey = false;
        } else if (c === ',') isKey = open.at(-1) !== null;
    }
    return null;
}
