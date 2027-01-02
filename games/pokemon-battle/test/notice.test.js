import { describe, it, expect } from 'vitest';
import { rivalAttacks } from '../public/js/game-view.js';
import { judgeText, percentText, percentPair } from '../public/js/describe.js';

describe('相手の番の攻撃', () => {
    const log = (seat, text, extra = {}) => ({ seat, text, ...extra });

    it('自分が最後に動かしたあとの攻撃だけを、ルールの番号を除いて返す', () => {
        const logs = [
            log(1, '前の攻撃', { unit: 0, target: 0 }),
            log(0, 'じぶん は待機した'),
            log(1, 'A の 技（ルール2） → B に 10', { unit: 1, target: 2 }),
            log(1, 'CPU はフェイズを終えた'),
            log(0, 'ターン 2：あなた のフェイズ')
        ];
        expect(rivalAttacks({ you: 0, logs })).toEqual([{ unit: 1, target: 2, text: 'A の 技 → B に 10' }]);
    });
});

describe('時間切れの判定の数', () => {
    const view = (reason) => ({
        you: 0,
        players: [{ name: 'じぶん' }, { name: 'CPU' }],
        sides: [{ units: Array(6).fill({}) }, { units: Array(6).fill({}) }],
        result: { winner: 0, reason, scores: [3.12, 1.5] }
    });
    it('残りHPの平均を、自分から添える。全員たおした決着には出さない', () => {
        expect(judgeText(view('time'))).toBe('残りHPの平均：あなた 52%・CPU 25%');
        expect(judgeText(view('ko'))).toBe('');
    });
});

describe('割合の表示', () => {
    it('少しでもあれば0%にせず、違う値は同じ表示にしない', () => {
        expect(percentText(0.001)).toBe('1%');
        expect(percentText(0.999)).toBe('99%');
        expect(percentText(1)).toBe('100%');
        expect(percentPair(0.5, 0.501)).toEqual(['50.0%', '50.1%']);
        expect(percentPair(0.4, 0.4)).toEqual(['40%', '40%']);
    });
});

describe('相手の番のまとめ', () => {
    it('相手が自分に使った技の行も出す', () => {
        const logs = [
            { seat: 0, text: 'A は待機した' },
            { seat: 1, text: 'B の じこさいせい：HPが 60 回復した', unit: 3 }
        ];
        expect(rivalAttacks({ you: 0, logs }).map(a => a.unit)).toEqual([3]);
    });
});
