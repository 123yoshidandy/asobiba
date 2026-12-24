import { describe, expect, it } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import definition from '../server/src/game-definition.js';
import sudoku from '../public/js/puzzles/sudoku/index.js';

// 協力（同じ盤を全員で埋める）。始めの合図を過ぎた時計にしてから操作する
async function start(names = ['あお', 'みどり'], settings = { play: 'coop' }) {
    const server = createTestServer(definition);
    const clients = await server.createRoom(names);
    await clients[0].send('setSettings', { settings });
    await clients[0].send('start');
    server.clock.now += 10000;
    return { server, clients };
}
const viewOf = (client) => client.last('state').view;
let nextId = 0;
const send = (client, items) => client.send('command', { command: { type: 'coop', items: items.map(item => ({ id: ++nextId, index: viewOf(client).index, ...item })) } });
const set = (cell, value) => ({ input: { type: 'set', cell, value } });
const emptyCells = (view) => view.puzzles[view.index].puzzle.givens.map((g, i) => (g ? -1 : i)).filter(i => i >= 0);
const answerOf = (view) => sudoku.solve(view.puzzles[view.index].puzzle, 1).solution.values;

describe('協力', () => {
    it('2人で手分けして最後まで解くと、全員でクリア', async () => {
        const { clients } = await start();
        for (let n = 0; n < 3; n++) {
            const view = viewOf(clients[0]);
            const answer = answerOf(view);
            for (const [k, cell] of emptyCells(view).entries()) await send(clients[k % 2], [set(cell, answer[cell])]);
        }
        for (const client of clients) {
            const view = viewOf(client);
            expect(view.phase).toBe('end');
            expect(view.solvedAt.every(at => at !== null)).toBe(true);
            expect(new Set(view.last.owners)).toEqual(new Set([-1, 0, 1]));
        }
        expect(definition.result({ mode: 'coop' })).toEqual({ coop: true, won: true });
    });

    it('同じマスは後の入力が勝ち、入れた人が変わる', async () => {
        const { clients } = await start();
        const [cell] = emptyCells(viewOf(clients[0]));
        await send(clients[0], [set(cell, 1)]);
        await send(clients[1], [set(cell, 2)]);
        for (const client of clients) {
            expect(viewOf(client).board.values[cell]).toBe(2);
            expect(viewOf(client).owners[cell]).toBe(1);
        }
    });

    it('待ったは自分の直前の入力だけ。ほかの人が書き替えたマスはそのまま', async () => {
        const { clients } = await start();
        const [a, b] = emptyCells(viewOf(clients[0]));
        await send(clients[0], [set(a, 1)]);
        await send(clients[1], [set(b, 2)]);
        await send(clients[0], [{ undo: true }]);
        expect(viewOf(clients[1]).board.values[a]).toBe(0);
        expect(viewOf(clients[1]).board.values[b]).toBe(2);
        await send(clients[0], [set(a, 3)]);
        await send(clients[1], [set(a, 4)]);
        await send(clients[0], [{ undo: true }]);
        expect(viewOf(clients[0]).board.values[a]).toBe(4);
    });

    it('送り直しや、古い番号が後から届いても、二重に当てない', async () => {
        const { clients } = await start();
        const [cell] = emptyCells(viewOf(clients[0]));
        const note = { input: { type: 'note', cell, value: 1 } };
        const items = [{ id: 1000, index: 0, ...note }, { id: 1001, index: 0, hint: true }];
        await clients[0].send('command', { command: { type: 'coop', items } });
        await clients[0].send('command', { command: { type: 'coop', items } });
        await clients[0].send('command', { command: { type: 'coop', items: [{ id: 999, index: 0, ...note }] } });
        const view = viewOf(clients[1]);
        expect(view.board.notes[cell]).toBe(2);
        expect(view.players[0].hints).toBe(1);
        expect(viewOf(clients[0]).ack).toBe(1001);
    });

    it('抜けた人がいても、1人になっても続けられる', async () => {
        const { clients } = await start();
        await clients[1].send('leave');
        const [cell] = emptyCells(viewOf(clients[0]));
        await send(clients[0], [set(cell, 1)]);
        expect(viewOf(clients[0]).phase).toBe('playing');
        expect(viewOf(clients[0]).players[1]).toMatchObject({ left: true, isCPU: false });
        expect(viewOf(clients[0]).board.values[cell]).toBe(1);
    });

    it('観戦者にも同じ盤が届き、CPU がいると始められない', async () => {
        const { server, clients } = await start();
        const watcher = server.connect('watcher');
        await watcher.send('join', { roomCode: clients.code, name: 'みる', spectate: true });
        await send(clients[0], [set(emptyCells(viewOf(clients[0]))[0], 1)]);
        expect(viewOf(watcher).board).toEqual(viewOf(clients[0]).board);
        expect(viewOf(watcher).seat).toBe(null);

        const other = createTestServer(definition);
        const [host, guest] = await other.createRoom(['あお', 'みどり']);
        await host.send('addCpu');
        await host.send('setSettings', { settings: { play: 'coop' } });
        await host.send('start');
        expect(host.last('error')?.code).toBe('cannot_start');
        expect(guest.last('lobby').status).toBe('lobby');
    });
});

describe('早解きは変わらない', () => {
    it('遊び方の既定は早解きで、設定にも対戦にも印がない昔の部屋は早解きのまま', async () => {
        const defaults = definition.settings.defaults();
        expect(defaults.play).toBe('race');
        const { play, ...old } = defaults;
        expect(definition.settings.validate({ count: 5 }, old).play).toBe('race');
        const game = definition.create({ players: [{ name: 'あ' }, { name: 'い' }], settings: old, random: () => 0.5, now: 0 });
        expect(game.mode).toBeUndefined();
        expect(definition.view(game, 0).players[0].solvedAt).toEqual([null, null, null]);
        expect(definition.result(game).ranks).toHaveLength(2);
        expect(definition.deadline(game)).toBe(game.endsAt);
    });
});
