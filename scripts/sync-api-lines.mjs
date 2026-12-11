// Keeps the `#L<n>` anchors of pretext links in src/data/demos.json pointing at
// the right functions when upstream src/layout.ts shifts lines.
//
// How it works: fetches layout.ts with `gh api` (needs the GitHub CLI, logged in
// or with GH_TOKEN set), maps every `export function <name>` to its line number,
// then for each demo takes the exported names that appear in its `api` text, in
// order, and gives the i-th layout.ts URL the i-th name's line.
//   "measureLineStats + layoutWithLines" -> [measureLineStats, layoutWithLines]
//
// Usage:
//   npm run sync:api-lines              rewrite demos.json if anchors drifted
//   npm run sync:api-lines -- --check   report drift, exit 1, write nothing
// Exits 1 as well when a demo's function is no longer exported (renamed/removed).

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const REPO = 'chenglou/pretext';
const FILE = 'src/layout.ts';
const URL_PREFIX = `https://github.com/${REPO}/blob/main/${FILE}`;
const DEMOS_PATH = fileURLToPath(new URL('../src/data/demos.json', import.meta.url));
const checkOnly = process.argv.includes('--check');

const source = execFileSync(
    'gh',
    ['api', `repos/${REPO}/contents/${FILE}`, '-H', 'Accept: application/vnd.github.raw'],
    { encoding: 'utf8' },
);

const exportLines = new Map();
source.split('\n').forEach((line, i) => {
    const match = line.match(/^export function (\w+)/);
    if (match) exportLines.set(match[1], i + 1);
});

const raw = readFileSync(DEMOS_PATH, 'utf8');
const sections = JSON.parse(raw);
const changes = [];
const problems = [];

for (const demo of sections.flatMap((section) => section.demos)) {
    const urls = [demo.apiUrl].flat();
    const pretextUrls = urls.filter((url) => url?.startsWith(URL_PREFIX));
    if (pretextUrls.length === 0) continue;

    const names = (demo.api.match(/\w+/g) ?? []).filter((word) => exportLines.has(word));
    if (names.length < pretextUrls.length) {
        problems.push(`${demo.title}: "${demo.api}" names ${names.length} exported function(s) for ${pretextUrls.length} link(s)`);
        continue;
    }

    let next = 0;
    const updated = urls.map((url) => {
        if (!url?.startsWith(URL_PREFIX)) return url;
        const name = names[next++];
        const fixed = `${URL_PREFIX}#L${exportLines.get(name)}`;
        if (fixed !== url) changes.push(`${demo.title} (${name}): ${url.split('#')[1] ?? '-'} -> L${exportLines.get(name)}`);
        return fixed;
    });
    demo.apiUrl = Array.isArray(demo.apiUrl) ? updated : updated[0];
}

problems.forEach((problem) => console.error(`✗ ${problem}`));
changes.forEach((change) => console.log(`${checkOnly ? '!' : '✓'} ${change}`));
if (changes.length === 0 && problems.length === 0) console.log('All pretext anchors are up to date.');

if (!checkOnly && changes.length > 0) {
    writeFileSync(DEMOS_PATH, JSON.stringify(sections, null, 4) + (raw.endsWith('\n') ? '\n' : ''));
}

if (problems.length > 0 || (checkOnly && changes.length > 0)) process.exit(1);
