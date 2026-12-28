// import の行き先と名前の確認（scripts/check-imports.mjs）のテスト
// 使い方: node --test scripts/check-imports.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { checkImports, parseModule, missingTestImports } from './check-imports.mjs';

// { パス: 中身 } の仮のリポジトリを作り、ゲーム g を調べる
function check(files) {
    const dir = mkdtempSync(join(tmpdir(), 'check-imports-'));
    try {
        for (const [path, content] of Object.entries({ 'games/g/package.json': '{"name":"g"}', ...files })) {
            mkdirSync(dirname(join(dir, path)), { recursive: true });
            writeFileSync(join(dir, path), content);
        }
        return checkImports(join(dir, 'games'), ['g'], { packagesDir: join(dir, 'packages') }).sort();
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
}

const page = '<script type="module" src="./js/main.js"></script>';

test('誤りのないゲーム（export * ・別名・default・動的な import・Worker・共通の部品）', () => {
    assert.deepEqual(check({
        'games/g/public/index.html': page,
        'games/g/public/js/main.js': [
            "import start, { a, b as c, renamed, deep, ns } from './lib.js';",
            "import * as all from './lib.js';",
            "const later = () => import('./later.js');",
            "new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });"
        ].join('\n'),
        'games/g/public/js/lib.js': [
            'export default function () {}',
            'export const a = { x: 1, y: [2, 3] }, b = `${1}`',
            'const local = 1;',
            'export { local as renamed };',
            "export * from './deep.js';",
            "export * as ns from './deep.js';"
        ].join('\n'),
        'games/g/public/js/deep.js': 'export const { deep, other: [more = 1] } = {};',
        'games/g/public/js/later.js': '',
        'games/g/public/js/worker.js': "import { a } from './lib.js';",
        'games/g/server/src/game-definition.js': "import { a } from '../../public/js/lib.js';",
        'games/g/test/a.test.js': "import { test } from 'vitest';\nimport { help } from 'kit/help.js';",
        'packages/kit/package.json': '{"name":"kit","exports":{"./help.js":"./help.js"}}',
        'packages/kit/help.js': 'export async function help() {}'
    }), []);
});

test('ない名前と、ないファイルを見つける', () => {
    assert.deepEqual(check({
        'games/g/public/index.html': page,
        'games/g/public/js/main.js': [
            "import { a, gone } from './lib.js';",
            "import def from './lib.js';",
            "export { lost } from './lib.js';",
            "const later = () => import('./nothing.js');",
            "new Worker(new URL('./no-worker.js', import.meta.url), { type: 'module' });",
            "import { x } from './Lib.js';"
        ].join('\n'),
        'games/g/public/js/lib.js': 'export const a = 1;',
        'games/g/test/a.test.js': "import { missing } from '../public/js/lib.js';\nimport 'kit/none.js';",
        'packages/kit/package.json': '{"name":"kit"}'
    }), [
        'g/public/js/main.js: import 先の ./Lib.js がない',
        'g/public/js/main.js: ./lib.js に export「default」がない',
        'g/public/js/main.js: ./lib.js に export「gone」がない',
        'g/public/js/main.js: ./lib.js に export「lost」がない',
        'g/public/js/main.js: import 先の ./no-worker.js がない',
        'g/public/js/main.js: import 先の ./nothing.js がない',
        'g/test/a.test.js: import 先の kit/none.js がない',
        'g/test/a.test.js: ../public/js/lib.js に export「missing」がない'
    ].sort());
});

test('届かないファイルは調べない', () => {
    assert.deepEqual(check({
        'games/g/public/index.html': `${page}\n<!-- <script type="module" src="./js/old.js"></script> -->`,
        'games/g/public/js/main.js': '',
        'games/g/public/js/unused.js': "import { gone } from './main.js';"
    }), []);
});

test('文字列・コメント・正規表現の中の import と export は拾わない', () => {
    const source = [
        "// import { a } from './a.js';",
        "/* export const b = 1; import('./b.js') */",
        "const s = \"import { c } from './c.js'\";",
        "const t = `import('./d.js') ${ `export const e = 1` } import('./f.js')`;",
        "const r = /['\"`]import\\('.\\/g.js'\\)/g;",
        "const o = { import: 1, export: 2 }; o.import('./h.js'); const half = 4 / 2;",
        "const u = `${ import('./real.js') }`;",
        'export const real = 1;'
    ].join('\n');
    const { imports, exports } = parseModule(source);
    assert.deepEqual(imports.map((entry) => entry.spec), ['./real.js']);
    assert.deepEqual([...exports], ['real']);
});

test('テストの道具の読み込み漏れを見つける', () => {
    assert.deepEqual(check({
        'games/g/test/a.test.js': "import { it } from 'vitest';\ndescribe('a', () => { it('b', () => expect(1).toBe(1)); });\nvi.fn();",
        'packages/kit/package.json': '{"name":"kit"}'
    }), ['g/test/a.test.js: describe・expect・vi を読み込まずに使っている']);
});

test('読み込んでいれば、漏れにしない（別の行に分けた import・文字列・コメント・メソッド）', () => {
    assert.deepEqual(missingTestImports([
        "import {",
        "    describe, it, expect",
        "} from 'vitest';",
        "// beforeEach(() => {})",
        "const s = 'vi.fn()';",
        "describe('a', () => it('test(x)', () => expect(/a/.test(s)).toBe(false)));"
    ].join('\n')), []);
});

test('引数や変数の名前が test のものは拾わない', () => {
    assert.deepEqual(missingTestImports([
        "import { it } from 'vitest';",
        "const find = test => CARDS.find(card => test(card));",
        "const some = (list, expect) => list.some(x => expect(x));",
        "function run(vi) { return vi.now(); }"
    ].join('\n')), []);
});
