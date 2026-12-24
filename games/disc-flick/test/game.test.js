import { describe, it, expect } from 'vitest';
import Game, { DISCS_PER_PLAYER } from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { playMatch } from '../scripts/cpu-match.mjs';

const newGame = (options = {}) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed: 1, ...options });
const flick = { type: 'flick', pos: 0, aim: 0, power: 0.44 };

describe('進行', () => {
    it('交互に8個ずつ弾くと回が終わり、差だけが入り、先手が入れ替わる', () => {
        const game = newGame();
        const first = game.current;
        for (let i = 0; i < DISCS_PER_PLAYER * 2; i++) expect(game.applyCommand(game.current, { ...flick, power: 0.36 })).toBe(true);   // 目標点に届かない強さ
        expect(game.state.history).toHaveLength(1);
        const { points, gain } = game.state.history[0];
        expect(gain).toEqual([Math.max(0, points[0] - points[1]), Math.max(0, points[1] - points[0])]);
        expect(game.current).toBe(1 - first);
    });

    it('手番でない席と、誤った操作は断り、状態を変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.persist());
        expect(game.applyCommand(1 - game.current, flick)).toBe(false);
        expect(game.applyCommand(game.current, { ...flick, power: 2 })).toBe(false);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('CPU どうしの対戦は最後まで進み、記録から同じ局面になる', () => {
        for (const levels of [['easy', 'easy'], ['normal', 'normal']]) {
            const { game } = playMatch({ levels, seed: 3, target: 50 });
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(again.state).toEqual(game.state);
        }
    });

    it('ビューにシードと記録を入れない', () => {
        const view = createGameView(newGame(), 0);
        expect(JSON.stringify(view)).not.toMatch(/"seed"|commands/);
    });
});

describe('ヒント', () => {
    it('自分の番に打ち方を返し、状態は変えない', () => {
        const game = newGame();
        const before = JSON.stringify(game.persist());
        const hint = suggest(game, game.current);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(game.applyCommand(game.current, hint)).toBe(true);
        expect(suggest(game, 1 - game.current)).toBe(null);
    });
});
