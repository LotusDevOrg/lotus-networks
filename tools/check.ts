/**
 * npm run networks [-- --base <commit>]
 *   Checks networks/ and the register: the shape of every file, the hosts, the
 *   test cases, the round trips, and that no target already in use changes
 *   compared with a commit (by default, where this branch left origin/main).
 *
 * node <this repository>/tools/check.ts <folder>
 *   Checks one definition kept elsewhere: the network.json and vectors.json of
 *   a folder, against the networks and the register of this repository.
 *
 * Nothing is written. On GitHub, the notes for the reviewers are shown on the
 * pull request.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { checkFolder, checkTree } from './lib/check-tree.ts';
import { checkChanges } from './lib/changes.ts';
import { named, networkIds, readCommit, readTree, textOf } from './lib/tree.ts';

const root = new URL('../', import.meta.url);

/** The checks need the packages of package-lock.json: say so when they are not there. */
async function checks(): Promise<{ checkFolder: typeof checkFolder; checkTree: typeof checkTree }> {
    try {
        return await import('./lib/check-tree.ts');
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') throw e;
        throw new Error(`run "npm ci --ignore-scripts" in ${fileURLToPath(root)} first (${(e as Error).message})`);
    }
}

/** Where this branch left origin/main and the commit it is on, or why git cannot tell. */
function branchPoint(): { base: string; head: string } | { why: string } {
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: fileURLToPath(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    try {
        return { base: git('merge-base', 'origin/main', 'HEAD'), head: git('rev-parse', 'HEAD') };
    } catch (e) {
        const { stderr, message } = e as Error & { stderr?: string };
        return { why: (stderr ?? '').trim().split('\n')[0] || message };
    }
}

interface Result { readonly problems: string[]; readonly warnings: string[]; readonly summary: string }

async function repository(given: string | undefined): Promise<Result> {
    const tree = readTree(root);
    const { problems, warnings, cases } = await (await checks()).checkTree(tree);
    const asked = `${networkIds(tree).join(', ')}: ${cases} questions`;
    if (given !== undefined && /^0+$/.test(given)) return { problems, warnings, summary: `${asked}; NOT compared with an earlier state: there is none before this push` };
    const here = given === undefined ? branchPoint() : { base: given, head: null };
    if ('why' in here) return { problems, warnings, summary: `${asked}; NOT compared with an earlier state: git cannot tell where this branch left origin/main: ${here.why} (a pull request is always compared)` };
    const { base, head } = here;
    if (problems.length > 0) return { problems, warnings, summary: `${asked}; not compared with an earlier state yet: solve the problems first` };
    // An unknown commit is an error, not a skip.
    return { problems: checkChanges(readCommit(root, base), tree, warnings), warnings, summary: `${asked}; compared with ${base.slice(0, 12)}${base === head ? ', the commit you are on' : ''}` };
}

async function folder(path: string): Promise<Result> {
    const dir = resolve(path);
    const file = (name: string): string => named(name, () => textOf(readFileSync(join(dir, name))));
    const { problems, warnings, cases } = await (await checks()).checkFolder({ network: file('network.json'), vectors: file('vectors.json') }, readTree(root));
    return { problems, warnings, summary: `${dir}: ${cases} questions` };
}

/** One line, whatever the files hold: a text of theirs must not pass for a line of this program. */
const line = (text: string): string => text.replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
/** A note as GitHub shows it on a pull request. */
function annotation(note: string): string {
    const [, file = '', text = note] = /^(networks\/[a-z0-9-]+\/\w+\.json): (.*)$/s.exec(note) ?? [];
    return `::warning ${file === '' ? '' : `file=${file},`}title=For the reviewers::${line(text).replaceAll('%', '%25')}`;
}

try {
    const { values, positionals } = parseArgs({ options: { base: { type: 'string' } }, allowPositionals: true });
    const [path, ...more] = positionals;
    if (more.length > 0 || (path !== undefined && values.base !== undefined)) throw new Error('usage: check.ts [--base <commit>] | check.ts <folder>');
    const { problems, warnings, summary } = path === undefined ? await repository(values.base) : await folder(path);
    for (const p of problems) console.error(`  ${line(p)}`);
    for (const w of warnings) console.log(process.env['GITHUB_ACTIONS'] === 'true' ? annotation(w) : `  for the reviewers: ${line(w)}`);
    console.log(summary);
    console.log(problems.length === 0 ? 'No problem found.' : `${problems.length} problem${problems.length === 1 ? '' : 's'}.`);
    process.exitCode = problems.length === 0 ? 0 : 1;
} catch (e) {
    console.error(`The check could not run: ${(e as Error).message}`);
    process.exitCode = 2;
}
