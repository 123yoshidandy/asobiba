// scripts/server-inputs.mjs のテスト：deploy-server.yml の on.push.paths と、サーバーの束ねの実際の入力（esbuild の metafile）を突き合わせる
// 使い方: node --test scripts/server-inputs.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPushPaths, globToRegExp, isTriggered, diffPaths, analyze } from './server-inputs.mjs';

test('globToRegExp：* は / を越えず、** は越える', () => {
    assert.ok(globToRegExp('games/*/public/js/**').test('games/azul/public/js/netplay/a.js'));
    assert.ok(globToRegExp('games/*/public/js/main.js').test('games/azul/public/js/main.js'));
    assert.equal(globToRegExp('games/*/public/js/main.js').test('games/azul/public/js/x/main.js'), false);
    assert.equal(globToRegExp('games/*/server/**').test('games/azul/public/js/a.js'), false);
});

test('isTriggered：後ろに書いた除外が勝つ', () => {
    const patterns = ['games/*/public/js/**', '!games/*/public/js/ui.js'];
    assert.equal(isTriggered('games/azul/public/js/game.js', patterns), true);
    assert.equal(isTriggered('games/azul/public/js/ui.js', patterns), false);
    assert.equal(isTriggered('games/azul/README.md', patterns), false);
});

test('diffPaths：サーバーが読むのに外れているファイル（見落とし）と、読まないのに入っているファイル（余分）を出す', () => {
    const patterns = ['games/*/public/js/**', '!games/*/public/js/ui.js'];
    const inputs = ['games/azul/public/js/game.js', 'games/azul/public/js/ui.js'];
    const candidates = [...inputs, 'games/azul/public/js/daily.js'];
    assert.deepEqual(diffPaths(inputs, candidates, patterns), { missed: ['games/azul/public/js/ui.js'], extra: ['games/azul/public/js/daily.js'] });
});

test('readPushPaths：deploy-server.yml の paths を、書いてある順に読む', () => {
    const patterns = readPushPaths();
    assert.ok(patterns.includes('server/**'));
    assert.ok(patterns.includes('!games/*/public/js/netplay/**'));
    assert.ok(patterns.indexOf('games/*/public/js/**') < patterns.indexOf('!games/*/public/js/netplay/**'));
});

test('サーバーが読むファイルは全部、on.push.paths の引き金になる（見落としがない）', async () => {
    const { inputs, missed } = await analyze();
    assert.ok(inputs.some((file) => file.startsWith('games/')));
    assert.deepEqual(missed, []);
});

test('readPushPaths：知らない書き方の行は、黙って読み飛ばさずに例外にする', () => {
    const text = ['    paths:', "      - 'a/**'", '      - "!b/**"', "      - 'c'"].join('\n');
    assert.throws(() => readPushPaths(text), /読めない行/);
    assert.deepEqual(readPushPaths(['    paths:', "      - 'a/**'", '    workflow_dispatch:'].join('\n')), ['a/**']);
});
