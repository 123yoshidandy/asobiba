import { describe, it, expect } from 'vitest';
import { rivalAttacks } from '../public/js/game-view.js';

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
