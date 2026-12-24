import { describe, it, expect } from 'vitest';
import Game, { configOf, lieOptions, score } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/hint.js';

const duel = () => new Game([{ name: 'あお' }, { name: 'みどり' }], { level: 'normal', seed: 8, lie: true });

describe('1回だけ嘘', () => {
    it('出題した人が選んだ回だけ嘘になり、回答側のビューには本当の数が入らない', () => {
        const game = duel();
        expect(game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3], lie: 2 })).toBe(true);
        game.applyCommand(1, { type: 'guess', code: [0, 0, 4, 4] });
        game.applyCommand(1, { type: 'guess', code: [1, 0, 2, 5] });
        const [first, second] = game.leg.guesses;
        expect(first.truth).toBeUndefined();
        expect(second.truth).toEqual({ hit: 1, blow: 2 });
        expect({ hit: second.hit, blow: second.blow }).not.toEqual(second.truth);
        const view = createGameView(game, 1);
        expect(view.leg.lieAt).toBeNull();
        expect(JSON.stringify(view)).not.toContain('truth');
        expect(createGameView(game, 0).leg.guesses[1].truth).toEqual(second.truth);
        game.applyCommand(1, { type: 'guess', code: [0, 1, 2, 3] });
        expect(createGameView(game, 1).legs[0].guesses[1].truth).toEqual(second.truth);
    });

    it('嘘の数は、ありえる組だけ。当たりは含まない', () => {
        const config = configOf('easy');
        const truth = score([0, 1, 2, 3], [0, 1, 2, 4]);
        for (const option of lieOptions(config, [0, 1, 2, 4], truth)) {
            expect(option).not.toEqual(truth);
            expect(option.hit).toBeLessThan(4);
            expect(option.hit + option.blow).toBeGreaterThanOrEqual(3); // 5色で同じ色なしなら、3色は重なる
        }
    });

    it('正しくない嘘の回は断る。嘘のない古い記録は、そのまま再現できる', () => {
        const game = duel();
        expect(game.applyCommand(0, { type: 'setCode', code: [0, 1, 2, 3], lie: 11 })).toBe(false);
        expect(game.commands).toEqual([]);
        const old = Game.replay([{ name: 'a' }], { level: 'normal', seed: 4 }, [{ seat: 0, type: 'guess', code: [0, 1, 2, 3] }]);
        expect(old.lie).toBe(false);
        expect(old.leg.guesses[0].truth).toBeUndefined();
    });

    it('1人用は、ヒントに従えば最後まで進み、記録から同じ嘘を再現できる', () => {
        for (let seed = 1; seed <= 20; seed++) {
            const game = new Game([{ name: 'あお' }], { level: 'normal', seed, lie: true });
            while (!game.isOver) {
                const move = suggest(game, 0);
                expect(move).not.toBeNull(); // 本当の答えは、候補から消えない
                expect(game.applyCommand(0, move)).toBe(true);
            }
            expect(Game.replay(game.players, { level: 'normal', seed, lie: true }, game.commands).legs).toEqual(game.legs);
        }
    });
});
