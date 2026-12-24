import { describe, it, expect } from 'vitest';
import { createTestServer } from 'netplay-kit/server/testing.js';
import Game, { normalizeOptions } from '../public/js/game.js';
import { RED } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import definition from '../server/src/game-definition.js';

const players = (level = 'normal') => [0, 1, 2].map(i => ({ name: `CPU${i + 1}`, isCPU: true, cpuLevel: level }));
const playOut = (game) => {
    for (let i = 0; i < 400 && !game.isOver(); i++) runCpuStep(game);
    return game;
};

describe('3人の五目並べ', () => {
    it('黒 → 白 → 赤 の順に打ち、赤も5つ並べたら勝ち。投了はない', () => {
        const game = new Game(players(), { size: 15, black: 0, trio: true });
        expect([0, 1, 2].map(seat => game.colorOf(seat))).toEqual([1, 2, RED]);
        for (let i = 0; i < 4; i++) for (let seat = 0; seat < 3; seat++) expect(game.applyCommand(seat, { type: 'move', sq: (seat * 2) * 15 + i * (seat === 2 ? 1 : 2) })).toBe(true);
        expect(game.applyCommand(0, { type: 'resign' })).toBe(false);
        game.applyCommand(0, { type: 'move', sq: 224 });
        game.applyCommand(1, { type: 'move', sq: 222 });
        game.applyCommand(2, { type: 'move', sq: 4 * 15 + 4 });
        expect(game.result).toMatchObject({ winner: 2, color: RED, reason: 'five' });
    });

    it('2人の決まりとは組み合わせない', () => {
        for (const extra of [{ coop: true }, { swap: true }, { variant: 'misere' }, { clock: { main: 60000 } }]) {
            expect(() => normalizeOptions({ trio: true, ...extra })).toThrow('3人では');
        }
    });

    it('CPU の自動対局が最後まで進み、記録から同じ局面になる（消える石・穴あき・端がつながる・重力も）', () => {
        for (const options of [{}, { variant: 'vanish' }, { field: 'holes' }, { field: 'torus' }, { field: 'gravity' }]) {
            const game = playOut(new Game(players('strong'), { size: 10, seed: 5, trio: true, ...options }));
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).board).toEqual(game.board);
        }
    });

    it('オンライン：3人そろわないと始められず、抜けた席は CPU が引き継ぐ。合わない設定は理由を出して断る', async () => {
        const server = createTestServer(definition);
        const [a, b] = await server.createRoom(['あ', 'い']);
        await a.send('setSettings', { settings: { count: '3' } });
        await a.send('setSettings', { settings: { swap: 'on' } });
        expect(a.last('error').message).toContain('スワップ');
        await a.send('start');
        expect(a.last('lobby').status).toBe('lobby');
        await a.send('addCpu');
        await a.send('start');
        expect(b.last('state').view.trio).toBe(true);
        await b.send('leave');
        expect(a.last('state').view.over).toBe(false);
        expect(a.last('state').view.players[1].isCPU).toBe(true);
    });

    it('2人の対局のビューは今までどおり', () => {
        const view = createGameView(new Game([{}, {}], {}), 0);
        expect(view.trio).toBeUndefined();
        expect(view.colors).toHaveLength(2);
    });
});
