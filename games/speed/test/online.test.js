import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest, cpuPlay } from '../public/js/cpu-player.js';
import { START_MS, fits as definitionFits } from '../public/js/game.js';

// 共通の検査は時計を進めずに打つので、CPU の席（抜けた人の席を含む）は、人の「催促」で進める（定義が受け付ける）
const pick = (game, seat) => {
    const move = suggest(game, seat);
    if (move) return move;
    const other = game.players[1 - seat];
    if (!game.isOver && other?.isCPU && !game.players[seat].isCPU && cpuPlay(game, 1 - seat)) return { type: 'nudge' };
    return null;
};

testOnline({ definition, pick });

const roomOf = async (server, client) => definition.restore(structuredClone((await server.store.getRoom(client.last('joined').roomCode)).game));

// 始まりの「スピード！」までサーバーの時計を進めて起こす
async function startAndFlip(server, a) {
    await a.send('start');
    server.clock.now += START_MS + 10;
    await a.send('ping', { clientTime: 0 });
}

describe('オンライン対戦（スピード）', () => {
    it('ロビーで決めた設定で始まる。ビューにシードと山札の並びは入らず、山札は枚数だけ', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await a.send('setSettings', { settings: { level: 'strong', joker: 'on' } });
        expect(b.last('lobby').settings).toEqual({ level: 'strong', joker: 'on', teams: 'off' });
        await a.send('start');
        const game = await roomOf(server, a);
        expect(game).toMatchObject({ level: 'strong', joker: true, mode: 'online' });
        const view = b.last('state').view;
        expect(view.viewer).toBe(1);
        expect(view.players.map(p => p.stockCount)).toEqual([23, 23]);
        expect(JSON.stringify(view)).not.toMatch(/"seed"|"stock"/);
    });

    it('めくり直しは期限で起き、記録の時刻は起きる時刻そのもの（時計を見るのはサーバー）', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await a.send('start');
        const game = await roomOf(server, a);
        expect(definition.deadline(game)).toBe(game.startedAt + START_MS);
        server.clock.now = game.startedAt + START_MS - 1;
        await a.send('ping', { clientTime: 0 });
        expect((await roomOf(server, a)).commands).toHaveLength(0);
        server.clock.now = game.startedAt + START_MS + 300;
        await a.send('ping', { clientTime: 0 });
        expect((await roomOf(server, a)).commands[0]).toEqual({ seat: 0, type: 'flip', t: START_MS });
    });

    it('同じ台札に2人が出すと、先に届いた方が出せ、後の人は「間に合いませんでした」で断られてカードは残る', async () => {
        // 席1の手が、席0の手で台札の上が変わるとき出せなくなる場を、シードを替えて探す
        for (let seed = 1; seed <= 80; seed++) {
            const server = createTestServer(definition, { seed });
            const [a, b] = await server.createRoom(['あお', 'みどり']);
            await startAndFlip(server, a);
            const game = await roomOf(server, a);
            const first = game.legalPlays(0)[0];
            if (!first) continue;
            const count = game.piles[first.pile].length;
            const after = game.piles[first.pile].concat(game.players[0].tableau[first.slot]).at(-1);
            const late = game.legalPlays(1).find(play => play.pile === first.pile && !definitionFits(game.players[1].tableau[play.slot], after));
            if (!late) continue;
            await a.send('command', { command: { type: 'play', slot: first.slot, pile: first.pile, count } });
            await b.send('command', { command: { type: 'play', slot: late.slot, pile: late.pile, count } });
            expect(b.last('error').message).toBe('間に合いませんでした');
            const view = b.last('state').view;
            expect(view.players[0].plays).toBe(1);
            expect(view.players[1].plays).toBe(0);
            expect(view.players[1].tableau[late.slot]).toBe(game.players[1].tableau[late.slot]);
            return;
        }
        throw new Error('試せる場が見つからない');
    });

    it('端末が送った時刻は使わず、サーバーの時計で記録する', async () => {
        const server = createTestServer(definition);
        const [a] = await server.createRoom(['あお', 'みどり']);
        await startAndFlip(server, a);
        const game = await roomOf(server, a);
        const play = game.legalPlays(0)[0];
        if (!play) return;
        server.clock.now += 700;
        await a.send('command', { command: { type: 'play', slot: play.slot, pile: play.pile, t: 0 } });
        expect((await roomOf(server, a)).commands.at(-1).t).toBe(server.clock.now - game.startedAt);
    });

    it('切断したまま替えられた席は CPU になり、保存と再現のあとも CPU のまま。催促で CPU の手を早める', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あお', 'みどり']);
        await startAndFlip(server, a);
        await b.disconnect();
        server.clock.now += a.last('lobby').disconnectGraceMs;
        await a.send('takeoverSeat', { seat: 1 });
        const room = await server.store.getRoom(a.last('joined').roomCode);
        expect(room.game.players[1].isCPU).toBe(true);
        const game = definition.restore(structuredClone(room.game));
        expect(game.players[1].isCPU).toBe(true);
        expect(definition.deadline(game)).toBeGreaterThan(0);
        // 自分は出せず、CPU が出せるとき、催促で CPU の手を出させる
        if (game.legalPlays(0).length === 0 && cpuPlay(game, 1)) {
            await a.send('command', { command: { type: 'nudge' } });
            expect((await roomOf(server, a)).commands.at(-1)).toMatchObject({ seat: 1, type: 'play' });
        }
    });
});


