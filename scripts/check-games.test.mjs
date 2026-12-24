// ゲームをまたいだ決まりの確認（scripts/check-games.mjs）のテスト
// 使い方: node --test scripts/check-games.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { checkGames, serviceWorkerSyntaxProblem, testRunnerProblem, triathlonEventErrors, COPIED_HEADER } from './check-games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('テストの書き方が、package.json の test で流す道具と違うものは誤り', () => {
    const vitest = "import { test } from 'vitest';\n";
    const node = "import { test } from 'node:test';\n";
    assert.equal(testRunnerProblem('vitest run', 'a.test.js', vitest), null);
    assert.match(testRunnerProblem('vitest run', 'a.test.js', node), /test\/a\.test\.js.*vitest を使う/);
    assert.equal(testRunnerProblem('node --test', 'a.test.js', node), null);
    assert.match(testRunnerProblem('node --test', 'a.test.js', vitest), /node:test を使う/);
});

test('標準の必須の項目が欠けたゲームを、エラーにする', () => {
    const gamesDir = mkdtempSync(join(tmpdir(), 'check-games-'));
    try {
        mkdirSync(join(gamesDir, 'empty', 'public'), { recursive: true });
        writeFileSync(join(gamesDir, 'empty', 'package.json'), JSON.stringify({ name: 'empty' }));
        writeFileSync(join(gamesDir, 'empty', 'public', 'index.html'), '<!doctype html><title>empty</title>');
        const errors = checkGames(gamesDir);
        assert.ok(errors.some((error) => error.startsWith('empty: 必須の「')), errors.join('\n'));
        // 公開（--skip-standards）では、標準の欠けをエラーにしない
        const skipped = checkGames(gamesDir, undefined, { standards: false });
        assert.ok(!skipped.some((error) => error.includes('必須の「')), skipped.join('\n'));
    } finally {
        rmSync(gamesDir, { recursive: true, force: true });
    }
});

test('このリポジトリの全ゲームは、決まりと標準の必須の項目を満たす', () => {
    assert.deepEqual(checkGames(join(root, 'games')), []);
});

test('puzzle-triathlon の種目の写しの食い違いを、ゲーム名つきのエラーにする', () => {
    assert.deepEqual(triathlonEventErrors(() => []), []);
    assert.deepEqual(
        triathlonEventErrors(() => ['shikaku/render.js：games/shikaku の今と違う（同期していない）']),
        ['puzzle-triathlon: shikaku/render.js：games/shikaku の今と違う（同期していない）']
    );
});

// 写しを持つ全部品（clock・random・netplay-kit など）の写しを、まとめて確かめる
test('どの部品の写しも、lock があれば確かめる（消された写しを見つける）', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-games-copies-'));
    try {
        for (const lock of ['clock.lock.json', 'netplay-kit.lock.json']) {
            mkdirSync(join(dir, 'g'), { recursive: true });
            writeFileSync(join(dir, 'g/package.json'), '{"name":"g"}');
            writeFileSync(join(dir, 'g', lock), JSON.stringify({ version: '0.0.0', commit: 'x', dir: 'js', clientDir: 'js', files: { 'js/gone.js': 'abc' } }));
        }
        const errors = checkGames(dir, ['g'], { standards: false });
        assert.ok(errors.some((e) => e.includes('対局時計の写し') && e.includes('js/gone.js')), errors.join('\n'));
        assert.ok(errors.some((e) => e.includes('オンライン対戦の部品の写し') && e.includes('js/gone.js')), errors.join('\n'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// sw.js の先読みの一覧は、public/ の実際のファイルと合っていること（netplay の写しの漏れ・ないファイルの先読みを見つける）
test('sw.js の PRECACHE が public/ と食い違うゲームを、エラーにする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-games-precache-'));
    try {
        mkdirSync(join(dir, 'g/public/js/netplay'), { recursive: true });
        mkdirSync(join(dir, 'g/public/css'), { recursive: true });
        writeFileSync(join(dir, 'g/package.json'), '{"name":"g"}');
        for (const file of ['index.html', 'manifest.webmanifest', 'css/style.css', 'js/main.js', 'js/netplay/netplay-client.js']) writeFileSync(join(dir, 'g/public', file), '');
        const sw = (list) => `const CACHE = 'g-v1';\nconst PRECACHE = [${list.map((file) => `'${file}'`).join(', ')}];\n`;
        const run = () => checkGames(dir, ['g'], { standards: false }).filter((error) => error.includes('PRECACHE'));
        const all = ['./', 'index.html', 'manifest.webmanifest', 'css/style.css', 'js/main.js', 'js/netplay/netplay-client.js'];
        writeFileSync(join(dir, 'g/public/sw.js'), sw(all));
        assert.deepEqual(run(), []);
        // 足りない（netplay の写しを入れ忘れた）
        writeFileSync(join(dir, 'g/public/sw.js'), sw(all.filter((file) => !file.includes('netplay'))));
        assert.match(run().join('\n'), /足りない：js\/netplay\/netplay-client\.js/);
        // 余計（public/ にないファイル）
        writeFileSync(join(dir, 'g/public/sw.js'), sw([...all, 'js/gone.js']));
        assert.match(run().join('\n'), /public\/ にない：js\/gone\.js/);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// 手で写して lock を置き忘れた写し（先頭に「packages/<部品> からコピーしたファイル」の印がある）を見つける
test('コピーした印のある写しに、その部品の lock がないと、エラーにする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-games-nolock-'));
    try {
        mkdirSync(join(dir, 'g/public/js'), { recursive: true });
        writeFileSync(join(dir, 'g/package.json'), '{"name":"g"}');
        writeFileSync(join(dir, 'g/public/js/random.js'), '// packages/random 1.0.0 からコピーしたファイル。ここでは直さず、packages/random で直してから同期する\nexport {};\n');
        const run = () => checkGames(dir, ['g'], { standards: false }).filter((error) => error.includes('からコピーした印'));
        const errors = run();
        assert.equal(errors.length, 1, errors.join('\n'));
        assert.ok(errors[0].includes('js/random.js') && errors[0].includes('random.lock.json'), errors[0]);
        // lock があれば、この検査は通る（写しが元と同じかは別の検査）
        writeFileSync(join(dir, 'g/random.lock.json'), JSON.stringify({ version: '1.0.0', commit: 'x', dir: 'public/js', files: {} }));
        assert.deepEqual(run(), []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// netplay-kit の写しは、先頭が「// netplay-kit <版>（<commit>）からコピーしたファイル」（packages/ が付かない）で、置き場は js/netplay/
test('netplay-kit のコピーした印のある写しに、netplay-kit.lock.json がないと、エラーにする', () => {
    const header = '// netplay-kit 1.23.2（a646ae32）からコピーしたファイル。ここでは直さず、netplay-kit で直してから同期する';
    assert.equal(COPIED_HEADER.exec(header)?.[1], 'netplay-kit');
    assert.equal(COPIED_HEADER.exec('// packages/random 1.0.0 からコピーしたファイル。')?.[1], 'random');
    const dir = mkdtempSync(join(tmpdir(), 'check-games-netplay-'));
    try {
        mkdirSync(join(dir, 'g/public/js/netplay'), { recursive: true });
        writeFileSync(join(dir, 'g/package.json'), '{"name":"g"}');
        writeFileSync(join(dir, 'g/public/js/netplay/netplay-client.js'), `${header}\nexport {};\n`);
        const run = () => checkGames(dir, ['g'], { standards: false }).filter((error) => error.includes('からコピーした印'));
        const errors = run();
        assert.equal(errors.length, 1, errors.join('\n'));
        assert.ok(errors[0].includes('netplay-client.js') && errors[0].includes('netplay-kit.lock.json'), errors[0]);
        writeFileSync(join(dir, 'g/netplay-kit.lock.json'), JSON.stringify({ version: '1.23.2', commit: 'x', clientDir: 'public/js/netplay', files: {} }));
        assert.deepEqual(run(), []);
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

// 構文エラー・二重宣言で service worker が入らない不具合（fillomino の CACHE_PREFIX）を見つける
test('sw.js の構文エラー・sw-core.js との二重宣言を、エラーにする', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-games-sw-'));
    try {
        writeFileSync(join(dir, 'sw-core.js'), "const CACHE_PREFIX = CACHE.replace(/\\d+$/, '');\nself.addEventListener('install', () => {});\n");
        const base = "const CACHE = 'g-v1';\nconst PRECACHE = [];\n";
        writeFileSync(join(dir, 'sw.js'), `${base}importScripts('sw-core.js');\n`);
        assert.equal(serviceWorkerSyntaxProblem(dir), null);
        writeFileSync(join(dir, 'sw.js'), `${base}const CACHE_PREFIX = CACHE;\nimportScripts('sw-core.js');\n`);
        assert.match(serviceWorkerSyntaxProblem(dir), /CACHE_PREFIX/, '二重宣言');
        writeFileSync(join(dir, 'sw.js'), `${base}const = ;\n`);
        assert.match(serviceWorkerSyntaxProblem(dir), /SyntaxError/, '構文エラー');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('public/ がないゲームと、vitest.base.js を使わない設定は誤り', () => {
    const dir = mkdtempSync(join(tmpdir(), 'check-games-layout-'));
    try {
        mkdirSync(join(dir, 'g'), { recursive: true });
        writeFileSync(join(dir, 'g/package.json'), '{"name":"g"}');
        writeFileSync(join(dir, 'g/vitest.config.js'), 'export default { test: {} };\n');
        const errors = checkGames(dir, ['g'], { standards: false });
        assert.ok(errors.some((e) => e.includes('public/ がない')), errors.join('\n'));
        assert.ok(errors.some((e) => e.includes('vitest.base.js')), errors.join('\n'));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
