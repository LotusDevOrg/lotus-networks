/** The files the checks look at, from the disk or from a commit, and strict JSON. */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, type Dirent } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readJson } from '../../resolver-ts/src/json.ts';

export interface Tree {
    /** Path from the root of the repository → text. */
    readonly files: ReadonlyMap<string, string>;
}

const FILES = ['register.json', 'REGISTER.md'];
const wanted = (path: string): boolean => FILES.includes(path) || path.startsWith('networks/');

/** The text of a file. Other bytes than UTF-8 are refused, not replaced; a byte order mark stays, and is not JSON. */
export function textOf(bytes: Uint8Array): string {
    try {
        return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
        throw new SyntaxError('not UTF-8');
    }
}

/** What `read` gives; an error names the file. */
export function named<T>(path: string, read: () => T): T {
    try {
        return read();
    } catch (e) {
        throw new Error(`${path}: ${(e as Error).message}`);
    }
}

/** The files of a working copy. */
export function readTree(root: URL): Tree {
    const path = (e: Dirent): string => `${e.parentPath.slice(fileURLToPath(root).length)}/${e.name}`.replaceAll('//', '/');
    const under = readdirSync(new URL('networks/', root), { recursive: true, withFileTypes: true }).filter((e) => !e.isDirectory()).map((e) => {
        // A link could lead out of the repository.
        if (!e.isFile()) throw new Error(`${path(e)}: must be a plain file or folder`);
        return path(e);
    });
    return { files: new Map([...FILES, ...under.sort()].map((f) => [f, named(f, () => textOf(readFileSync(new URL(f, root))))])) };
}

/** The same files in a commit. Throws when git does not know it. */
export function readCommit(root: URL, commit: string): Tree {
    const git = (...args: string[]): string => textOf(execFileSync('git', args, { cwd: fileURLToPath(root), stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 26 }));
    const sha = git('rev-parse', '--verify', '--end-of-options', `${commit}^{commit}`).trim();
    const paths = git('ls-tree', '-r', '--name-only', '-z', sha).split('\0').filter(wanted);
    return { files: new Map(paths.map((p) => [p, named(p, () => git('show', `${sha}:${p}`))])) };
}

/** The content of a JSON file. The error names the file. */
export const jsonOf = (tree: Tree, path: string): unknown => named(path, () => readJson(tree.files.get(path) ?? ''));

/** The ids of the folders of networks/. */
export function networkIds(tree: Tree): string[] {
    return [...new Set([...tree.files.keys()].flatMap((f) => (f.startsWith('networks/') ? [f.split('/')[1] ?? ''] : [])))].sort();
}
