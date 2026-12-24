// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { breakdownOf, endReason } from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { players } from './helpers.js';

describe('結果の表示', () => {
    it('内訳の合計は、勝ち負けの額と同じ', () => {
        for (let seed = 1; seed <= 100; seed++) {
            const game = new Game(players(1), { seed, rounds: 1 });
            game.applyCommand(0, { type: 'bet', ante: 50, pairPlus: 10 });
            game.applyCommand(0, { type: seed % 3 ? 'play' : 'fold' });
            const hand = game.players[0].hand;
            expect(breakdownOf(hand).reduce((sum, part) => sum + part.value, 0)).toBe(hand.net);
        }
    });

    it('終わった理由：回数の終わりと、チップ切れ', () => {
        expect(endReason({ round: 20, rules: { rounds: 20 } })).toBe('20回戦が終了');
        expect(endReason({ round: 6, rules: { rounds: 20 } })).toBe('チップが足りなくなったので、6回戦で終了');
    });
});
