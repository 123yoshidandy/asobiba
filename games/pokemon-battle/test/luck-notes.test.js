import { describe, it, expect } from 'vitest';
import { luckNotes } from '../public/js/review.js';

const unit = (name) => ({ name, moves: ['thunderbolt'] });
const game = (events, logs = [], logTotal = logs.length) => ({ events, logs, logTotal, sides: [{ units: [unit('A')] }, { units: [unit('B')] }] });
const attack = (more) => ({ type: 'attack', seat: 0, unit: 0, target: 0, move: 'thunderbolt', eff: 1, ...more });

describe('ふり返りの「運」の文', () => {
    it('記録が上限まで埋まった対戦でも、まひで動けなかったことを出す', () => {
        const logs = Array.from({ length: 200 }, (_, i) => ({ text: i === 199 ? 'B は体がしびれて動けない' : 'A は待機した' }));
        const after = game([], logs, 231);
        expect(luckNotes({ logCount: 230 }, 0, null, after, game([]))).toEqual(['Bは体がしびれて動けなかった']);
    });

    it('真ん中の乱数なら外れる技が当たってたおしたときは、ダメージの高さのせいにしない', () => {
        const after = game([attack({ hit: true, damage: 90, fainted: true })]);
        const notes = luckNotes({ logCount: 0 }, 0, null, after, game([attack({ hit: false, damage: 0 })]));
        expect(notes).toHaveLength(1);
        expect(notes[0]).toMatch(/^当たりにくい/);
    });
});
