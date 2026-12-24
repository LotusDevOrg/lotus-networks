/**
 * npm run try-guide: do what CONTRIBUTING.md says with a made-up network, in a
 * copy that is thrown away, up to a green "npm run check". It fails when the
 * scaffold, the guide or a test holds only for the networks that are here.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'lotus-networks-guide-'));
const [id, host] = ['made-up-by-try-guide', 'www.made-up-by-try-guide.example'];

function npm(expected: 'passes' | 'fails', ...args: string[]): string {
    const { status, stdout, stderr, error } = spawnSync('npm', args, { cwd: dir, encoding: 'utf8' });
    if (error !== undefined) throw error;
    const output = `${stdout}${stderr}`;
    if ((status === 0) !== (expected === 'passes')) throw new Error(`npm ${args.join(' ')} ${status === 0 ? 'passes' : 'fails'}, but must not:\n${output}`);
    console.log(`npm ${args.join(' ')}: ${expected}, as it must`);
    return output;
}
function edit(file: 'network' | 'vectors', from: string, to: string): void {
    const path = join(dir, 'networks', id, `${file}.json`);
    const text = readFileSync(path, 'utf8');
    if (!text.includes(from)) throw new Error(`${file}.json: no ${from}`);
    writeFileSync(path, text.replace(from, to));
}

try {
    cpSync(root, dir, { recursive: true, filter: (path) => !['.git', 'node_modules'].some((skip) => path === join(root, skip)) });
    symlinkSync(join(root, 'node_modules'), join(dir, 'node_modules'));
    npm('passes', 'run', 'new-network', '--', id, host);
    npm('passes', 'run', 'register');
    const open = npm('fails', 'run', 'networks');
    if (!open.includes('does the site check')) throw new Error(`the check does not ask the open question:\n${open}`);
    // Step 3: the site opens the same post under any name.
    edit('network', '"post": "{number}" }', '"post": "{number}", "claimed": ["profile"] }');
    edit('vectors', '"post": "42", ', '"post": "42", "claimed": ["profile"], ');
    edit('vectors', '"variants": [', '"claimed": ["profile"],\n      "variants": [');
    edit('vectors', '  "not_the_same": [', `  "claimed": {
    "pairs": [["https://${host}/alice/42", "https://${host}/bob/42"]],
    "entries": [
      { "entry": 0, "address": "https://${host}/alice/42", "claimed": ["profile"] },
      { "entry": 1, "address": "https://${host}/alice", "claimed": [] }
    ]
  },
  "not_the_same": [`);
    npm('passes', 'run', 'check');
} catch (e) {
    console.error((e as Error).message);
    process.exitCode = 1;
} finally {
    rmSync(dir, { recursive: true });
}
