import { describe, it, expect } from 'vitest';
import { testOnline } from 'test-kit/online.js';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import { suggest } from '../public/js/cpu-player.js';

testOnline({ definition, suggest, humans: 3 });

const startRoom = async (humans = 2) => {
    const server = createTestServer(definition);
    const clients = await server.createRoom(Array.from({ length: humans }, (_, i) => `P${i + 1}`));
    while ((await server.store.getRoom(clients.code)).players.length < 3) await clients[0].send('addCpu');
    await clients[0].send('start');
    return { server, clients, room: () => server.store.getRoom(clients.code) };
};
const gameOf = async (server, clients) => definition.restore((await server.store.getRoom(clients.code)).game);

describe('オンライン対戦（ダウト）', () => {
    it('出したカードの中身は、ダウトで開くまで、どの端末にも届かない', async () => {
        const { server, clients } = await startRoom(3);
        const game = await gameOf(server, clients);
        const seat = game.turn;
        const chosen = game.players[seat].hand.filter(c => c !== 'JK').slice(0, 2);
        const indices = chosen.map(card => game.players[seat].hand.indexOf(card));
        clients.forEach(c => c.clear());
        await clients[seat].send('command', { command: { type: 'play', indices } });
        clients.forEach((client, i) => {
            if (i === seat) return;
            const received = JSON.stringify(client.messages);
            chosen.forEach(card => expect(received.includes(`"${card}"`)).toBe(false));
            expect(client.last('state').view.pending).toEqual({ seat, rank: game.rank, count: 2 });
        });
        // ダウトで開く
        const doubter = (seat + 1) % 3;
        await clients[doubter].send('command', { command: { type: 'doubt' } });
        const opened = JSON.stringify(clients[(seat + 2) % 3].messages);
        chosen.forEach(card => expect(opened.includes(`"${card}"`)).toBe(true));
    });

    it('前の宣言への返事が遅れて届いたら、次の宣言には当てずに断る。番号のない返事は今までどおり', async () => {
        const { server, clients, room } = await startRoom(3);
        const seat = (await gameOf(server, clients)).turn;
        const [a, b] = [(seat + 1) % 3, (seat + 2) % 3];
        await clients[seat].send('command', { command: { type: 'play', indices: [0] } });
        await clients[a].send('command', { command: { type: 'doubt', seen: 1 } });
        await clients[a].send('command', { command: { type: 'play', indices: [0] } });
        const before = JSON.stringify((await room()).game);
        await clients[b].send('command', { command: { type: 'doubt', seen: 1 } });
        expect(clients[b].last('error').message).toBe('宣言が先に進みました');
        expect(JSON.stringify((await room()).game)).toBe(before);
        await clients[b].send('command', { command: { type: 'pass' } });
        expect((await gameOf(server, clients)).answers[b]).toBe('pass');
    });

    it('先に宣言した人が有効：あとからのダウトは断られる', async () => {
        const { server, clients } = await startRoom(3);
        const game = await gameOf(server, clients);
        const seat = game.turn;
        await clients[seat].send('command', { command: { type: 'play', indices: [0] } });
        const a = (seat + 1) % 3;
        const b = (seat + 2) % 3;
        await clients[a].send('command', { command: { type: 'doubt' } });
        const errors = clients[b].all('error').length;
        await clients[b].send('command', { command: { type: 'doubt' } });
        expect(clients[b].all('error').length).toBe(errors + 1);
        expect((await gameOf(server, clients)).commands.filter(c => c.command.type === 'doubt')).toHaveLength(1);
    });

    it('時間切れ：返事をしない人は、期限を過ぎたあとのメッセージで「しない」になり、CPU が続ける', async () => {
        const { server, clients } = await startRoom(2);
        let game = await gameOf(server, clients);
        // CPU が出す番までは自動で進むので、人（席0か1）が出す番まで進める
        for (let i = 0; i < 40 && game.phase === 'play' && game.players[game.turn].isCPU; i++) game = await gameOf(server, clients);
        const humans = [0, 1];
        let human = humans.find(s => game.phase === 'play' && game.turn === s);
        if (human === undefined) {
            // 席0・1 のどちらかの番になるまで、返事を続ける
            for (let i = 0; i < 60 && human === undefined; i++) {
                game = await gameOf(server, clients);
                const waiting = humans.find(s => game.phase === 'challenge' && game.answers[s] === null);
                if (waiting !== undefined) await clients[waiting].send('command', { command: { type: 'pass' } });
                game = await gameOf(server, clients);
                human = humans.find(s => game.phase === 'play' && game.turn === s);
            }
        }
        expect(human).not.toBeUndefined();
        await clients[human].send('command', { command: { type: 'play', indices: [0] } });
        game = await gameOf(server, clients);
        const startedAt = server.clock.now;
        expect(game.challengeEndsAt).toBe(startedAt + game.options.challengeMs);
        const other = humans.find(s => s !== human);
        expect(game.answers[other]).toBe(null);
        // 期限の前は、そのまま待つ
        server.clock.now = startedAt + game.options.challengeMs - 1;
        await clients[human].send('ping');
        expect((await gameOf(server, clients)).answers[other]).toBe(null);
        // 期限を過ぎたあとのメッセージで、時間切れになる
        server.clock.now = startedAt + game.options.challengeMs + 1;
        await clients[human].send('ping');
        game = await gameOf(server, clients);
        expect(game.commands.some(c => c.command.type === 'timeout' && c.command.seats.includes(other))).toBe(true);
        expect(game.phase === 'play' || game.isOver() || game.undecided().every(s => game.players[s].isCPU)).toBe(true);
    });
});
