import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { TURN_MS, sceneOf } from '../public/js/game.js';

testOnline({ definition, suggest, humans: 3 });

const startRoom = async (humans = 2, cpus = 1) => {
    const server = createTestServer(definition);
    const clients = await server.createRoom(Array.from({ length: humans }, (_, i) => `P${i + 1}`));
    for (let i = 0; i < cpus; i++) await clients[0].send('addCpu');
    await clients[0].send('start');
    return { server, clients, room: () => server.store.getRoom(clients.code) };
};
const gameOf = async (server, clients) => definition.restore((await server.store.getRoom(clients.code)).game);
const send = (client, command) => client.send('command', { command });

describe('オンライン対戦（テキサスホールデム）', () => {
    it('ほかの人の手札は、ショーダウンまで、どの端末にも届かない。ショーダウンで残った人の分だけ届く', async () => {
        const { server, clients } = await startRoom(3, 0);
        let game = await gameOf(server, clients);
        const holes = game.players.map(p => [...p.hole]);
        // 1人（最初に動く人）が降り、あとは合わせて進める
        const folder = game.turn;
        await send(clients[folder], { type: 'fold' });
        clients.forEach((client, seat) => {
            const received = JSON.stringify(client.messages);
            holes.forEach((hole, other) => {
                if (other === seat) return;
                hole.forEach(card => expect(received.includes(`"${card}"`), `席${seat}に席${other}の${card}が届いた`).toBe(false));
            });
        });
        for (let i = 0; i < 40; i++) {
            game = await gameOf(server, clients);
            if (game.phase !== 'bet') break;
            const seat = game.turn;
            await send(clients[seat], { type: game.toCall(seat) > 0 ? 'call' : 'check' });
        }
        game = await gameOf(server, clients);
        expect(game.phase).toBe('showdown');
        const winnerSeat = (clients.findIndex((_, seat) => seat !== folder));
        const text = JSON.stringify(clients[winnerSeat].messages);
        game.contenders().filter(p => p.id !== winnerSeat).forEach(p => p.hole.forEach(card => expect(text.includes(`"${card}"`)).toBe(true)));
        holes[folder].forEach(card => {
            clients.forEach((client, seat) => { if (seat !== folder) expect(JSON.stringify(client.messages).includes(`"${card}"`)).toBe(false); });
        });
    });

    it('時間切れ：動かない人は、期限を過ぎたあとのメッセージでチェックかフォールドになり、進む', async () => {
        const { server, clients } = await startRoom(2, 0);
        let game = await gameOf(server, clients);
        const startedAt = server.clock.now;
        expect(game.deadline).toBe(startedAt + TURN_MS);
        const stalled = game.turn;
        const other = 1 - stalled;
        // 期限の前は、そのまま待つ
        server.clock.now = startedAt + TURN_MS - 1;
        await clients[other].send('ping');
        expect((await gameOf(server, clients)).turn).toBe(stalled);
        // 期限を過ぎたあとのメッセージで、時間切れになる
        server.clock.now = startedAt + TURN_MS + 1;
        await clients[other].send('ping');
        game = await gameOf(server, clients);
        expect(game.commands.some(c => c.command.type === 'timeout' && c.command.seats.includes(stalled))).toBe(true);
        expect(game.players[stalled].folded || game.phase === 'showdown').toBe(true);
    });

    it('CPU は、人の操作を待ってから動き、ハンドのあとは「次へ」を人が押すまで進まない', async () => {
        // 人間は2人必要（CPU は人数合わせ）。席0・1が人間、席2が CPU
        const { server, clients } = await startRoom(2, 1);
        let game = await gameOf(server, clients);
        for (let i = 0; i < 60 && game.phase === 'bet'; i++) {
            if (game.turn < 2) await send(clients[game.turn], { type: game.toCall(game.turn) > 0 ? 'fold' : 'check' });
            else await clients[0].send('ping');
            game = await gameOf(server, clients);
        }
        expect(['showdown', 'end']).toContain(game.phase);
        if (game.phase === 'showdown') {
            expect(game.players[0].ready).toBe(false);
            await send(clients[0], { type: 'ready' });
            await send(clients[1], { type: 'ready' });
            game = await gameOf(server, clients);
            expect(game.handNo === 2 || game.isOver()).toBe(true);
        }
    });

    it('時間切れのあとに届いた操作は、次の場面に当てずに断る', async () => {
        const { server, clients } = await startRoom(2, 0);
        const error = (seat) => clients[seat].last('error')?.message;
        const call = async () => {
            const game = await gameOf(server, clients);
            await send(clients[game.turn], { type: 'call', seen: sceneOf(game) });
        };
        await call(); // 先に動く人が合わせる（残りはビッグブラインドの番）
        let game = await gameOf(server, clients);
        const seat = game.turn;
        const seen = sceneOf(game);
        server.clock.now += TURN_MS + 1; // 時間切れ（チェック）で、フロップが開く
        await send(clients[seat], { type: 'check', seen });
        expect(error(seat)).toBe('場面が先に進みました');
        game = await gameOf(server, clients);
        expect(game.street).toBe('flop');
        expect(game.commands.filter(c => c.command.type === 'check')).toHaveLength(0);
        // 今の場面の印を添えれば通り、印は記録に残らない
        const mover = game.turn;
        await send(clients[mover], { type: 'check', seen: sceneOf(game) });
        game = await gameOf(server, clients);
        expect(game.commands.at(-1)).toEqual({ playerId: mover, command: { type: 'check', at: server.clock.now } });
        // 印を添えない古い画面は、そのまま受ける
        await send(clients[game.turn], { type: 'check' });
        expect((await gameOf(server, clients)).street).toBe('turn');
    });

    it('同じ段階でも、賭け金の額が上がったあとに届いた前の操作は断る', async () => {
        const { server, clients } = await startRoom(2, 0);
        let game = await gameOf(server, clients);
        const seat = game.turn;
        const before = sceneOf(game);
        await send(clients[seat], { type: 'raise', amount: game.limits(seat).minTo, seen: before });
        game = await gameOf(server, clients);
        await send(clients[game.turn], { type: 'raise', amount: game.limits(game.turn).minTo, seen: sceneOf(game) });
        await send(clients[seat], { type: 'fold', seen: before });
        expect(clients[seat].last('error').message).toBe('場面が先に進みました');
        game = await gameOf(server, clients);
        expect(game.players[seat].folded).toBe(false);
        expect(game.turn).toBe(seat);
    });
});
