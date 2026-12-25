import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { board, winPath, distance, resistance, SIZES } from '../public/js/board.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = (options = {}) => new Game([{ name: 'a' }, { name: 'b' }], { seed: 1, ...options });
const at = (size, x, y) => board(size).points.findIndex(p => p.x === x && p.y === y);

describe('盤', () => {
    it('橋の場所の数は n² + (n-1)²', () => {
        for (const n of SIZES) expect(board(n).points).toHaveLength(n * n + (n - 1) * (n - 1));
    });

    it('赤は縦につなぐと勝ちで、青の橋は赤の道を塞ぐ', () => {
        const owner = board(5).points.map(() => null);
        for (const y of [1, 3, 5, 7, 9]) owner[at(5, 1, y)] = 0;
        expect(winPath(owner, 0, 5)).toHaveLength(6);
        expect(resistance(owner, 0, 5)).toBe(0);
        expect(distance(owner, 0, 5)).toBe(0);
        owner[at(5, 1, 5)] = 1;
        expect(winPath(owner, 0, 5)).toBeNull();
        expect(distance(owner, 0, 5)).toBe(3);   // 隣の列へ回る3本
    });

    it('空の盤は、どちらの色も同じ通りにくさ', () => {
        const owner = board(6).points.map(() => null);
        expect(resistance(owner, 0, 6)).toBeCloseTo(resistance(owner, 1, 6), 6);
    });
});

describe('進行', () => {
    it('後手の最初の番だけ色を入れ替えられ、次は元の先手が打つ', () => {
        const game = newGame();
        const first = game.current;
        expect(game.applyCommand(first, { type: 'swap' })).toBe(false);
        game.applyCommand(first, { type: 'place', at: 12 });
        const second = game.current;
        expect(game.applyCommand(second, { type: 'swap' })).toBe(true);
        expect([game.colorOf(second), game.current, game.colorOf(first)]).toEqual([0, first, 1]);
        expect(game.applyCommand(first, { type: 'place', at: 12 })).toBe(false);
    });

    it('入れ替えなしの対局では、入れ替えられない', () => {
        const game = newGame({ swap: false });
        game.applyCommand(game.current, { type: 'place', at: 0 });
        expect(game.applyCommand(game.current, { type: 'swap' })).toBe(false);
    });

    it('CPU どうしはどの大きさ・強さでも勝ち負けが付き、記録から同じ局面になる', () => {
        for (const size of SIZES) {
            for (const level of ['easy', 'normal']) {
                const game = playMatch({ levels: [level, level], seed: size, options: { size } });
                expect(game.isOver()).toBe(true);
                expect(game.state.result.winners).toHaveLength(1);
                const saved = game.persist();
                expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
            }
        }
    });

    it('ビューにシードと記録を入れない', () => {
        expect(JSON.stringify(createGameView(newGame(), 0))).not.toMatch(/"seed"|commands/);
    });
});

describe('ヒント', () => {
    it('打てる手を返し、状態は変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.state);
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.state)).toBe(before);
        expect(game.applyCommand(game.current, hint)).toBe(true);
    });
});
