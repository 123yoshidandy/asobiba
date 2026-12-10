import { describe, it, expect } from 'vitest';
import Game, { configOf, score } from '../public/js/game.js';
import { suggest } from '../public/js/hint.js';

describe('ヒント', () => {
    it('回答側には、これまでのヒントと矛盾しない並びを出す', () => {
        const game = new Game([{ name: 'あお' }], { level: 'normal', seed: 21 });
        for (let i = 0; i < 6 && !game.isOver; i++) {
            const move = suggest(game, 0);
            expect(move.type).toBe('guess');
            // 答えを知らなくても、いま正解でありうる並びだけを出す
            for (const g of game.leg.guesses) expect(score(move.code, g.code)).toEqual({ hit: g.hit, blow: g.blow });
            expect(game.applyCommand(0, move)).toBe(true);
        }
    });

    it('ヒントに従えば、かんたんは必ず回数内に当たる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game([{ name: 'あお' }], { level: 'easy', seed });
            while (!game.isOver) game.applyCommand(0, suggest(game, 0));
            expect(game.result.winners).toEqual([0]);
            expect(game.leg.guesses.length).toBeLessThanOrEqual(configOf('easy').tries);
        }
    });

    it('ヒントに従えば、むずかしいも回数内に当たる', () => {
        for (let seed = 1; seed <= 4; seed++) {
            const game = new Game([{ name: 'あお' }], { level: 'hard', seed });
            while (!game.isOver) game.applyCommand(0, suggest(game, 0));
            expect(game.result.winners).toEqual([0]);
        }
    });

    it('ヒントは手を打たず、記録にも入れない。同じ局面なら同じ手', () => {
        const game = new Game([{ name: 'あお' }], { level: 'normal', seed: 3 });
        const before = JSON.stringify(game.commands);
        expect(suggest(game, 0)).toEqual(suggest(game, 0));
        expect(JSON.stringify(game.commands)).toBe(before);
    });

    it('2人対戦では、出題側に並びを、回答側に予想を出す。自分の番でなければ出さない', () => {
        const game = new Game([{ name: 'あお' }, { name: 'みどり' }], { level: 'easy', seed: 2 });
        expect(suggest(game, 1)).toBeNull();
        const set = suggest(game, 0);
        expect(set.type).toBe('setCode');
        expect(game.applyCommand(0, set)).toBe(true);
        expect(suggest(game, 0)).toBeNull();
        expect(suggest(game, 1).type).toBe('guess');
    });

    it('終わったあとは出さない', () => {
        const game = new Game([{ name: 'あお' }], { level: 'easy', seed: 2 });
        while (!game.isOver) game.applyCommand(0, suggest(game, 0));
        expect(suggest(game, 0)).toBeNull();
    });
});
