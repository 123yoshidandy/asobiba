import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { margin, pullable, withPull } from '../public/js/tower.js';
import { pullFromDrag } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, snapshot } from './helpers.js';

describe('塔のルール', () => {
    it('3本ずつの段で始まり、いちばん上の段は抜けない', () => {
        const game = makeGame(1, 2, { height: '9' });
        expect(game.tower).toHaveLength(9);
        expect(pullable(game.tower).some(p => p.layer === 8)).toBe(false);
        expect(pullable(game.tower)).toHaveLength(24);
    });

    it('端の1本だけを残すと倒れ、真ん中の1本なら立つ', () => {
        const game = makeGame(1);
        const only = (slot) => [0, 1, 2].filter(s => s !== slot).reduce((t, s) => withPull(t, { layer: 2, slot: s }), game.tower);
        expect(margin(only(1))).toBeGreaterThan(0);
        expect(margin(only(0))).toBeLessThan(0);
    });

    it('抜いて載せると番が移る。同じ操作なら同じ塔になる', () => {
        const run = () => {
            const game = makeGame(3, 3);
            expect(game.applyCommand(0, { type: 'pull', layer: 3, slot: 1, speed: 2, dir: 1 })).toBe(true);
            expect(game.applyCommand(0, { type: 'place', slot: 1 })).toBe(true);
            return game;
        };
        const game = run();
        expect(game.turn).toBe(1);
        expect(game.tower).toHaveLength(13);
        expect(JSON.stringify(game.tower)).toBe(JSON.stringify(run().tower));
    });

    it('倒した人の負けで、ほかの全員が勝ち', () => {
        const game = makeGame(1, 3);
        game.tower = withPull(game.tower, { layer: 2, slot: 1 });
        expect(game.applyCommand(0, { type: 'pull', layer: 2, slot: 2, speed: 1, dir: 1 })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.loser).toBe(0);
        expect(game.winners).toEqual([1, 2]);
    });

    it('速さと向きと番を確かめ、断った操作は状態を変えない。ビューにシードは入らない', () => {
        const game = makeGame(5);
        const before = snapshot(game);
        const base = { type: 'pull', layer: 0, slot: 0, speed: 2, dir: 1 };
        for (const bad of [{ speed: 0 }, { speed: 2.5 }, { speed: '2' }, { dir: 0 }, { layer: 11 }, { slot: 3 }]) {
            expect(game.applyCommand(0, { ...base, ...bad })).toBe(false);
        }
        expect(game.applyCommand(1, base)).toBe(false);
        expect(game.applyCommand(0, { type: 'place', slot: 0 })).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(JSON.stringify(createGameView(game, 0))).not.toContain('seed');
    });

    it('指で引いた長さと時間は、向きと1〜5の速さになる', () => {
        expect(pullFromDrag(10, 100)).toBe(null);
        expect(pullFromDrag(100, 1000)).toEqual({ speed: 1, dir: 1 });
        expect(pullFromDrag(-200, 100)).toEqual({ speed: 5, dir: -1 });
    });

    it('知らない高さは、12段', () => {
        expect(new Game([{ name: 'a' }, { name: 'b' }], { seed: 1, height: '99' }).options.height).toBe('12');
    });
});
