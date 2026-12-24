import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createState, BOARDS, cellOf, sizeOf, legalWalls } from '../public/js/rules.js';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';

const players = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isCPU: true }));

describe('盤の広さと壁の数', () => {
    it('広さに合わせて、開始の位置と壁の数が決まる', () => {
        for (const [board, { size, walls }] of Object.entries(BOARDS)) {
            const s = createState({ players: 4, board });
            const mid = (size - 1) / 2;
            expect(sizeOf(s.h)).toBe(size);
            expect(s.pawns).toEqual([cellOf(mid, size - 1, size), cellOf(0, mid, size), cellOf(mid, 0, size), cellOf(size - 1, mid, size)]);
            expect(s.walls).toEqual(Array(4).fill(walls[4]));
            expect(legalWalls(s).length).toBe(2 * (size - 1) * (size - 1));
        }
    });

    it('9×9 の記録は前と同じ（オプションはシードだけ）', () => {
        expect(new Game(players(2), { seed: 1 }).options).toEqual({ seed: 1 });
        expect(new Game(players(2), { seed: 1, board: 'x' }).options).toEqual({ seed: 1 });
    });

    it('どの広さでも自動対局が最後まで進み、記録から再現できる', () => {
        for (const board of ['small', 'large']) {
            const game = new Game(players(2), { seed: 3, board });
            let steps = 0;
            while (!game.isOver() && steps++ < 400) expect(runCpuStep(game, game.current, PROFILES.normal)).toBe(true);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
        }
    });
});
