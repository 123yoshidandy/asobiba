import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import { resultOf } from 'netplay-kit/server/stats.js';
import definition from '../server/src/game-definition.js';
import Game, { normalizeOptions } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { toSgf } from '../public/js/sgf.js';
import { players, at } from './helpers.js';

const four = (cpu = [false, false, false, false]) => players(cpu);
const pairGame = (cpu, options = {}) => new Game(four(cpu), { size: 9, pair: true, ...options });

describe('ペア碁', () => {
    it('黒1→白1→黒2→白2 の順に打ち、番でない人は打てない（パスも1回の番）', () => {
        const game = pairGame();
        for (const [seat, command] of [[0, { type: 'move', sq: 0 }], [1, { type: 'pass' }], [2, { type: 'move', sq: 2 }], [3, { type: 'move', sq: 3 }], [0, { type: 'move', sq: 4 }]]) {
            expect(game.actors()).toEqual([seat]);
            expect(game.applyCommand((seat + 2) % 4, command)).toBe(false);
            expect(game.applyCommand(seat, command)).toBe(true);
        }
        expect([game.board[0], game.board[2], game.board[3], game.board[4]]).toEqual([1, 1, 2, 1]);
    });

    it('黒の組が席1・3のときは、席1→0→3→2', () => {
        const game = pairGame(undefined, { blackSeat: 1 });
        for (const seat of [1, 0, 3, 2]) expect(game.applyCommand(seat, { type: 'move', sq: at(9, seat, seat) })).toBe(true);
        const view = createGameView(game, 3);
        expect([view.you, view.pair.you, view.players[0].name, view.current]).toEqual([0, 1, 'P1・P3', 0]);
    });

    it('死に石の確定は組ごと。人のいる組は、味方の CPU ではなく人が確定する', () => {
        const game = pairGame([false, true, true, true]);
        [0, 1].forEach(seat => game.applyCommand(seat, { type: 'pass' }));
        expect(game.phase).toBe('scoring');
        expect(game.actors()).toEqual([0, 1]);
        game.applyCommand(1, { type: 'confirm' });
        game.applyCommand(0, { type: 'confirm' });
        expect(game.isOver()).toBe(true);
    });

    it('ほかの遊び方・持ち時間とは組み合わせない', () => {
        for (const extra of [{ double: true }, { phantom: true }, { oneColor: true }, { torus: true }, { capture: 1 }, { clock: { main: 60000 } }]) {
            expect(() => normalizeOptions({ size: 9, pair: true, ...extra })).toThrow();
        }
        expect(() => new Game(players([false, false]), { size: 9, pair: true })).toThrow();
    });

    it('CPU 4人の対局が最後まで進み、記録から同じ局面になる', () => {
        const game = pairGame([true, true, true, true]);
        for (let i = 0; i < 500 && !game.isOver(); i++) runCpuStep(game);
        expect(game.isOver()).toBe(true);
        const { players: saved, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved, options, commands);
        expect([again.board, again.result]).toEqual([game.board, game.result]);
        expect(toSgf(game)).toContain('PB[P0・P2]');
    });

    it('オンラインは4人で始まり、投了は組の負けで、勝った組の2人の勝ちになる', async () => {
        const server = createTestServer(definition, { random: () => 0 });
        const clients = await server.createRoom(['A', 'B']);
        const [a, b] = clients;
        await a.send('setSettings', { settings: { variant: 'pair', size: '9', clock: '5m' } });
        expect(a.last('lobby').settings.clock).toBe('none');
        await a.send('start');
        expect(a.last('lobby').status).toBe('lobby');
        await a.send('addCpu');
        await a.send('addCpu');
        await a.send('start');
        expect(a.last('state').view.pair.members[0].map(m => m.name)).toEqual(['A', 'CPU1']);
        await b.send('command', { command: { type: 'resign' } });
        expect(a.last('lobby').status).toBe('ended');
        const room = await server.store.getRoom(clients.code);
        expect(resultOf(definition, definition.restore(room.game), room)).toEqual({ ranks: [1, 2, 1, 2] });
    });

    it('2人の遊び方は、4人では始められない', () => {
        const seats = [0, 1, 2, 3].map(() => ({}));
        expect(definition.canStart({ settings: { variant: 'normal' }, players: seats })).toBeTruthy();
        expect(definition.canStart({ settings: {}, players: seats.slice(0, 2) })).toBeNull();
    });
});
