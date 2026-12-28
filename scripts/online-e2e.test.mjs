// オンライン対戦の通し試験（scripts/online-e2e.mjs）の部品のテスト（Chrome は起動しない）
// 使い方: node --test scripts/online-e2e.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { parseArgs, freePorts, createE2EPicker, E2E_MOVES, moveOfSuggestion, publicDirOf, viewportOf, viewportFor, spectateSkipReason } from './online-e2e.mjs';
import { loadDefinition } from './dev-online.mjs';
import { overlapSize } from './online-e2e-watch.mjs';

test('引数：ゲーム・手数・画面の置き場所・終わりまで打つか', () => {
    assert.deepEqual(parseArgs(['azul']), { game: 'azul', moves: 6, shots: null, finish: false, profile: false, spectate: false });
    assert.deepEqual(parseArgs(['--moves', '3', 'go', '--shots', '/x']), { game: 'go', moves: 3, shots: '/x', finish: false, profile: false, spectate: false });
    assert.deepEqual(parseArgs(['azul', '--finish']), { game: 'azul', moves: 6, shots: null, finish: true, profile: false, spectate: false });
    assert.equal(parseArgs(['azul', '--profile']).profile, true);
    assert.equal(parseArgs(['azul', '--spectate']).spectate, true);
});

test('空いているポートを重ならずに選び、8080 は使わない', async () => {
    const ports = await freePorts(3);
    assert.equal(new Set(ports).size, 3);
    assert.ok(!ports.includes(8080));
});

test('知らないゲームの定義は読み込まない', async () => {
    assert.equal(await loadDefinition('no-such-game'), null);
});

test('選んだ手は、サーバーの部屋の処理に受け付けられる（azul）', async () => {
    const definition = await loadDefinition('azul');
    const moveFor = await createE2EPicker(definition, publicDirOf('azul'));
    const server = createTestServer(definition);
    const clients = await server.createRoom(['あお', 'みどり']);
    await clients[0].send('start');
    for (let i = 0; i < 4; i++) {
        const room = await server.store.getRoom(clients.code);
        const seat = [0, 1].find((s) => moveFor(room, s));
        assert.notEqual(seat, undefined);
        await clients[seat].send('command', { command: moveFor(room, seat) });
        assert.equal(clients[seat].last('error'), undefined);
        assert.equal((await server.store.getRoom(clients.code)).version, room.version + 1);
    }
});

test('手の選び方を別に書いたゲームも、選んだ手がサーバーに受け付けられる', async () => {
    for (const game of Object.keys(E2E_MOVES)) {
        const definition = await loadDefinition(game);
        const moveFor = await createE2EPicker(definition, publicDirOf(game), game);
        const server = createTestServer(definition);
        const names = ['あお', 'みどり', 'きいろ'].slice(0, Math.max(2, definition.minPlayers));
        const clients = await server.createRoom(names);
        await clients[0].send('start');
        for (let i = 0; i < 4; i++) {
            const room = await server.store.getRoom(clients.code);
            const seat = names.findIndex((_, s) => moveFor(room, s));
            assert.ok(seat >= 0, `${game}：${i + 1}手目を選べない`);
            await clients[seat].send('command', { command: moveFor(room, seat) });
            assert.equal(clients[seat].last('error'), undefined, game);
            assert.ok((await server.store.getRoom(clients.code)).version > room.version, `${game}：${i + 1}手目が通らない`);
        }
    }
});

test('suggest の戻り値：command が無い・null なら手なし、あればその command、手そのものの形はそのまま', () => {
    assert.equal(moveOfSuggestion(null), null);
    assert.equal(moveOfSuggestion(undefined), null);
    assert.equal(moveOfSuggestion({ kind: 'none', command: null, gain: 0 }), null);
    assert.equal(moveOfSuggestion({ kind: 'none', command: undefined }), null);
    const move = { type: 'swap', a: 1, b: 2 };
    assert.deepEqual(moveOfSuggestion({ kind: 'move', command: move, gain: 3 }), move);
    assert.deepEqual(moveOfSuggestion(move), move);
});

test('ページの大きさは、ゲームの向きに合わせる（横のゲームは 844×390、縦や any は 390×664）', () => {
    assert.deepEqual(viewportFor('landscape'), { width: 844, height: 390 });
    assert.deepEqual(viewportFor('landscape-primary'), { width: 844, height: 390 });
    assert.deepEqual(viewportFor('portrait'), { width: 390, height: 664 });
    assert.deepEqual(viewportFor('any'), { width: 390, height: 664 });
    // 実際のゲームの宣言から読む（向きは、ゲームの直しで変わるので、形だけ確かめる）
    for (const game of ['azul', 'chess']) {
        const { width, height } = viewportOf(game);
        assert.ok([[844, 390], [390, 664]].some(([w, h]) => w === width && h === height), `${game}: ${width}×${height}`);
    }
});

test('観戦の一覧に出さない設定の部屋は、観戦を飛ばす', () => {
    const definition = { spectatorView: () => ({}), maxSpectators: 4, canSpectate: (settings) => settings?.play === 'coop' };
    assert.equal(spectateSkipReason(definition, { play: 'coop' }), null);
    assert.match(spectateSkipReason(definition, { play: 'race' }), /この設定の部屋は観戦できない/);
    assert.match(spectateSkipReason({}, {}), /このゲームには観戦がない/);
});

test('札との重なりは、0.5px 未満を数えない', () => {
    const badge = { left: 100, right: 160, top: 0, bottom: 13 };
    assert.deepEqual(overlapSize({ left: 150, right: 200, top: 2, bottom: 44 }, badge), { width: 10, height: 11 });
    assert.equal(overlapSize({ left: 160, right: 200, top: 0, bottom: 44 }, badge), null);
    assert.equal(overlapSize({ left: 120, right: 140, top: 12.8, bottom: 44 }, badge), null);
});
