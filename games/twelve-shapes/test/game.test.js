import { describe, it, expect } from 'vitest';
import Game, { DIFFICULTIES, stageCount } from '../public/js/game.js';
import { PUZZLES } from '../public/js/puzzles.js';
import { NAMES, ORIENTATIONS, rotated, flipped } from '../public/js/shapes.js';
import { solveNow } from '../public/js/solver.js';

describe('形', () => {
    it('12種で、向きは全部で63通り。回すと4回で、裏返すと2回で戻る', () => {
        expect(NAMES).toHaveLength(12);
        expect(NAMES.reduce((sum, name) => sum + ORIENTATIONS[name].length, 0)).toBe(63);
        for (const name of NAMES) {
            for (let o = 0; o < ORIENTATIONS[name].length; o++) {
                expect(rotated(name, rotated(name, rotated(name, rotated(name, o))))).toBe(o);
                expect(flipped(name, flipped(name, o))).toBe(o);
            }
        }
    });
});

describe('枠', () => {
    it.each(DIFFICULTIES)('%s：面積が合い、解ける', (level) => {
        for (const p of PUZZLES[level]) {
            expect(p.width * p.height - p.holes.length).toBe(p.pieces.length * 5);
            expect(solveNow(p.width, p.height, new Set(p.holes), [...p.pieces]).status).toBe('found');
        }
    });

    it('打ち切りの節の数を超えたら limit', () => {
        const p = PUZZLES.strong[3];
        expect(solveNow(p.width, p.height, new Set(), [...p.pieces], 3).status).toBe('limit');
    });
});

describe('置き方', () => {
    it('はみ出しと重なりは置けない。置き直し・外す・戻すができる', () => {
        const game = new Game({ level: 'strong', stage: 3 });
        expect(game.applyCommand({ type: 'place', piece: 'I', o: 0, x: 5, y: 0 })).toBe(false);
        expect(game.applyCommand({ type: 'place', piece: 'X', o: 0, x: 0, y: 0 })).toBe(true);
        expect(game.applyCommand({ type: 'place', piece: 'U', o: 0, x: 0, y: 0 })).toBe(false);
        expect(game.applyCommand({ type: 'place', piece: 'X', o: 0, x: 1, y: 0 })).toBe(true);
        expect(game.applyCommand({ type: 'remove', piece: 'X' })).toBe(true);
        expect(game.applyCommand({ type: 'undo' })).toBe(true);
        expect(game.placed.X).toEqual({ o: 0, x: 1, y: 0 });
    });
});

describe('記録からの再現', () => {
    it('解の順に置くと完成し、記録から同じ置き方になる', () => {
        for (const level of DIFFICULTIES) {
            for (let stage = 0; stage < stageCount(level); stage++) {
                const game = new Game({ level, stage });
                for (const place of solveNow(...game.searchArgs()).solution) game.applyCommand({ type: 'place', ...place });
                expect(game.solved).toBe(true);
                expect(Game.replay(game.options, game.commands).placed).toEqual(game.placed);
            }
        }
    });
});
