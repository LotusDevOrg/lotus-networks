/** npm test: every test file of the resolver and of the tools. "node --test" alone is content with no file at all. */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const files = ['resolver-ts/test', 'tools/test'].flatMap((folder) => {
    const tests = readdirSync(`${root}${folder}`).filter((f) => f.endsWith('.test.ts')).map((f) => `${folder}/${f}`);
    if (tests.length === 0) {
        console.error(`${folder}: no test file`);
        process.exitCode = 1;
    }
    return tests;
});
if (process.exitCode === undefined) {
    const { status, error } = spawnSync(process.execPath, ['--test', ...files], { cwd: root, stdio: 'inherit' });
    if (error !== undefined) throw error;
    process.exitCode = status ?? 1;
}
