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

describe('オンライン対戦（ドゥラーク）', () => {
    it('ほかの人の手札の中身は、どの端末にも届かない（出した札は全員に見える）', async () => {
        const { server, clients } = await startRoom(3);
        const game = await gameOf(server, clients);
        const seat = game.attacker;
        const card = game.players[seat].hand[0];
        const hidden = game.players.filter(p => p.id !== seat).flatMap(p => p.hand).filter(c => c !== game.trumpCard);
        clients.forEach(c => c.clear());
        await clients[seat].send('command', { command: { type: 'attack', indices: [0] } });
        clients.forEach((client, i) => {
            const received = JSON.stringify(client.messages);
            expect(received.includes(`"${card}"`)).toBe(true); // 場の札は表向き
            game.players.filter(p => p.id !== i).flatMap(p => p.hand).filter(c => !game.players[i].hand.includes(c) && c !== game.trumpCard && c !== card)
                .forEach(other => expect(received.includes(`"${other}"`)).toBe(false));
            expect(received).not.toContain('seed');
        });
        expect(hidden.length).toBeGreaterThan(0);
    });

    it('守る人以外の受ける操作・攻める人以外の攻める操作は断られる', async () => {
        const { server, clients } = await startRoom(3);
        const game = await gameOf(server, clients);
        const seat = game.attacker;
        const other = (seat + 2) % 3;
        const errors = clients[other].all('error').length;
        await clients[other].send('command', { command: { type: 'attack', indices: [0] } });
        expect(clients[other].all('error').length).toBe(errors + 1);
        await clients[seat].send('command', { command: { type: 'attack', indices: [0] } });
        const defender = game.defender;
        const errors2 = clients[seat].all('error').length;
        await clients[seat].send('command', { command: { type: 'take' } });
        expect(clients[seat].all('error').length).toBe(errors2 + 1);
        expect((await gameOf(server, clients)).commands).toHaveLength(1);
        expect(defender).not.toBe(seat);
    });

    it('人が部屋を出ると、その席は CPU が続ける', async () => {
        const { server, clients } = await startRoom(2);
        await clients[1].send('leave');
        const game = await gameOf(server, clients);
        expect(game.players[1].isCPU).toBe(true);
    });
});
