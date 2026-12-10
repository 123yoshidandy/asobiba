import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, PROFILES, chooseCpuCommand } from '../public/js/cpu-player.js';
import { runThrow, HOG_Y } from '../public/js/physics.js';

const newGame = (seed) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed });

describe('ヒント（狙う位置と強さの目安）', () => {
    it('自分の番に、向き・強さ・カールと、止まる位置の見込みを返す。状態は変えない', () => {
        const game = newGame(1);
        const before = JSON.stringify(game.persist());
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(hint.type).toBe('throw');
        expect(hint.aim).toBeGreaterThanOrEqual(-1);
        expect(hint.aim).toBeLessThanOrEqual(1);
        expect(hint.power).toBeGreaterThan(0);
        expect(['in', 'out']).toContain(hint.curl);
        expect(hint.sweeps).toEqual([]);
        // 止まる位置の見込みは、その投げを実際に計算した結果と同じ
        const result = runThrow(game.state.stones, { aim: hint.aim, power: hint.power, curl: hint.curl, sweeps: [] }, game.current, game.state.nextId);
        expect(result.thrown.out).toBe(null);
        expect(hint.target).toEqual({ x: Math.round(result.thrown.x * 10000) / 10000, y: Math.round(result.thrown.y * 10000) / 10000 });
        expect(hint.target.y).toBeGreaterThan(HOG_Y);
    });

    it('ヒントの投げだけを打っても、最後まで進む', () => {
        const game = newGame(2);
        for (let i = 0; i < 100 && !game.isOver(); i++) {
            const seat = game.current;
            const before = JSON.stringify(game.persist());
            const hint = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before);
            expect(game.applyCommand(seat, hint), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('手番でない人・終わったあとには出さない', () => {
        const game = newGame(3);
        expect(suggest(game, 1 - game.current)).toBe(null);
        game.state.result = { winners: [0], totals: [1, 0] };
        expect(suggest(game, 0)).toBe(null);
    });

    it('CPU の強さによらない（つよいの読みから、ぶれを除いた投げ）', () => {
        const game = newGame(4);
        const first = suggest(game, game.current);
        game.level = 'easy'; // ゲームに持たせた強さは、ヒントに関わらない
        expect(suggest(game, game.current)).toEqual(first);
        const strong = chooseCpuCommand(game, game.current, PROFILES.strong);
        expect(Math.abs(strong.aim - first.aim)).toBeLessThan(0.05);
        expect(Math.abs(strong.power - first.power)).toBeLessThan(0.03);
    });
});
