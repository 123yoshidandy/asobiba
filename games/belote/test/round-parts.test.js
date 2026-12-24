// 回の結果の内訳：行の足し算が、入る点と合う
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import { roundParts } from '../public/js/ui.js';
import { handResult } from '../public/js/game.js';

describe('回の結果の内訳', () => {
    it('成功・失敗・カペ・ベロットのどれでも、足すと入る点になる', () => {
        for (const takerTeam of [0, 1]) {
            for (const beloteTeam of [null, 0, 1]) {
                for (let points = 0; points <= 162; points++) {
                    for (const tricks of [[4, 4], [8, 0], [0, 8]]) {
                        const trickPts = tricks[0] === 8 ? [162, 0] : tricks[1] === 8 ? [0, 162] : [points, 162 - points];
                        const result = handResult({ takerTeam, trickPts, tricks, beloteTeam });
                        const event = { ...result, taker: takerTeam, trickPts, beloteTeam };
                        for (const team of [0, 1]) {
                            expect(roundParts(event, team).reduce((sum, p) => sum + p.points, 0)).toBe(result.gained[team]);
                        }
                    }
                }
            }
        }
    });
});
