import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';
import { TURN_MS } from '../public/js/game.js';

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

// 端末に届いたすべてのビュー（状態のメッセージ）の、札の欄
const viewsOf = (client) => client.all('state').map(message => message.view);

describe('オンライン対戦（インディアンポーカー）', () => {
    it('自分の札は、開くまで、自分の端末に届かない（ビューにも、イベントにも）。開いたあとは届く', async () => {
        const { server, clients } = await startRoom(3, 0);
        let game = await gameOf(server, clients);
        const cards = game.players.map(p => p.card);
        // 1人が降り、あとは合わせて進める
        await send(clients[game.turn], { type: 'raise', amount: 20 });
        game = await gameOf(server, clients);
        await send(clients[game.turn], { type: 'fold' });
        clients.forEach((client, seat) => {
            viewsOf(client).forEach(view => {
                if (view.revealed) return;
                expect(view.cards[seat], `席${seat}に自分の札が届いた`).toBe(null);
                view.events.forEach(event => { if (!event.state.revealed) expect(event.cards[seat], `席${seat}のイベントに自分の札が届いた`).toBe(null); });
            });
            // ほかの人の札は、見える
            const latest = client.last('state').view;
            cards.forEach((card, other) => { if (other !== seat) expect(latest.cards[other]).toBe(card); });
        });
        for (let i = 0; i < 40; i++) {
            game = await gameOf(server, clients);
            if (game.phase !== 'bet') break;
            const seat = game.turn;
            await send(clients[seat], { type: game.toCall(seat) > 0 ? 'call' : 'check' });
        }
        game = await gameOf(server, clients);
        expect(game.phase).toBe('showdown');
        clients.forEach((client, seat) => {
            const view = client.last('state').view;
            expect(view.revealed).toBe(true);
            expect(view.cards[seat]).toBe(cards[seat]);
        });
    });

    it('観戦者には、開くまで、どの札も届かない', async () => {
        const { server, clients } = await startRoom(2, 0);
        const view = definition.spectatorView(await gameOf(server, clients), {});
        expect(view.cards.every(card => card === null)).toBe(true);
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
    });

    it('CPU は、人の操作を待ってから動き、ラウンドのあとは「次へ」を人が押すまで進まない', async () => {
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
            expect(game.round === 2 || game.isOver()).toBe(true);
        }
    });
});
