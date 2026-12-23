import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkClean, checkHead, dirtyLines, DEPLOY_PATHS } from './check-clean-for-deploy.mjs';

test('汚れがなければ通る', () => {
    assert.deepEqual(checkClean(''), { ok: true, message: '' });
    assert.deepEqual(checkClean('\n'), { ok: true, message: '' });
});

test('汚れていれば止まり、何が汚れているかを示す', () => {
    const r = checkClean(' M server/src/handler.js\n?? games/new-game/server/src/game-definition.js\n');
    assert.equal(r.ok, false);
    assert.match(r.message, /2 件/);
    assert.match(r.message, /server\/src\/handler\.js/);
    assert.match(r.message, /games\/new-game/);
    assert.match(r.message, /ALLOW_DIRTY=1/);
});

test('allowDirty なら、汚れていても通り、警告を出す', () => {
    const r = checkClean(' M server/src/handler.js\n', { allowDirty: true });
    assert.equal(r.ok, true);
    assert.match(r.message, /警告/);
});

test('多いときは30件で切る', () => {
    const lines = Array.from({ length: 35 }, (_, i) => `?? games/g${i}/x.js`).join('\n');
    assert.match(checkClean(lines).message, /ほか 5 件/);
    assert.equal(dirtyLines(lines).length, 35);
});

test('見る範囲はサーバーの束ねに入るもの', () => {
    assert.deepEqual(DEPLOY_PATHS, ['server', 'packages/netplay-kit/server', 'games']);
});

test('HEAD が origin/main と違うか、取得できなければ止まる。allowDirty なら警告で通る', () => {
    assert.deepEqual(checkHead('a'.repeat(40), 'a'.repeat(40)), { ok: true, message: '' });
    assert.equal(checkHead('a'.repeat(40), 'b'.repeat(40)).ok, false);
    assert.match(checkHead('a'.repeat(40), '').message, /取得できない/);
    const r = checkHead('a'.repeat(40), 'b'.repeat(40), { allowDirty: true });
    assert.equal(r.ok, true);
    assert.match(r.message, /警告/);
});
