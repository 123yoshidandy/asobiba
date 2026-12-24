// オンラインの2人専用の対戦で、自分で部屋を出た人が負けになることを、全ゲームの定義で確かめる
// 新しい2人専用のゲームは、定義に leaveEffect を書く（投了があれば 'resign'、なければ 'lose'。協力なら 'cpu'）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { listGames } from './lib/games.mjs';
import { createTestServer } from '../packages/netplay-kit/server/testing.js';

const gamesDir = fileURLToPath(new URL('../games', import.meta.url));
const definitions = [];
for (const game of listGames(gamesDir)) {
    const file = join(gamesDir, game, 'server/src/game-definition.js');
    if (!existsSync(file)) continue;
    const module = await import(pathToFileURL(file));
    definitions.push({ game, definition: module.default ?? module.definition });
}

const effectOf = (definition) => typeof definition.leaveEffect === 'function'
    ? definition.leaveEffect(definition.settings?.defaults?.() ?? {}) : definition.leaveEffect;

test('2人専用のゲームは、部屋を出たときの扱い（leaveEffect）を定義に書いている', () => {
    const missing = definitions.filter(({ definition }) => definition.maxPlayers === 2 && !definition.leaveEffect).map(({ game }) => game);
    assert.deepEqual(missing, []);
});

for (const { game, definition } of definitions.filter(({ definition }) => ['lose', 'resign'].includes(effectOf(definition)))) {
    test(`${game}：自分で出たら対戦が終わり、切断した席は CPU に替えられる`, async () => {
        const left = createTestServer(definition);
        const [a, b] = await left.createRoom(['A', 'B']);
        await a.send('start');
        assert.equal(a.last('lobby').status, 'playing');
        await b.send('leave');
        const lobby = a.last('lobby');
        assert.equal(lobby.status, 'ended');
        if (effectOf(definition) === 'lose') assert.equal(lobby.players[lobby.forfeit.seat].name, 'B');

        const cut = createTestServer(definition);
        const [c, d] = await cut.createRoom(['A', 'B']);
        await c.send('start');
        await d.disconnect();
        cut.clock.now += 30000;
        await c.send('takeoverSeat', { seat: c.last('lobby').players.findIndex((player) => player.name === 'B') });
        assert.ok(!c.last('lobby').forfeit);
        assert.ok(c.last('lobby').players.find((player) => player.name === 'B').left);
    });
}
