import { describe, it, expect } from 'vitest';
import { createDuel, openCell, replayDuel, isDuelOver, duelView, DUEL_BOARDS, CLOSED } from '../public/js/duel.js';
import { cpuCell, DUEL_LEVELS } from '../public/js/duel-cpu.js';

describe('地雷取り', () => {
    it('地雷を開けると点になって続けて開け、外れると番が替わる', () => {
        const duel = createDuel({ seed: 1 });
        const mine = duel.mines.indexOf(1);
        expect(openCell(duel, mine).mine).toBe(true);
        expect([duel.turn, duel.scores[0]]).toEqual([0, 1]);
        expect(openCell(duel, mine)).toBeNull();
        openCell(duel, duel.mines.indexOf(0));
        expect(duel.turn).toBe(1);
    });

    it('どの強さでも、半分を超えるまで進み、記録から再現できる', () => {
        for (const board of Object.keys(DUEL_BOARDS)) {
            for (const level of DUEL_LEVELS) {
                const duel = createDuel({ seed: 9, board, first: 1 });
                while (!isDuelOver(duel)) expect(openCell(duel, cpuCell(duel, level).cell)).not.toBeNull();
                expect(duel.scores[duel.winner] * 2).toBeGreaterThan(duel.mineCount);
                expect(replayDuel(duel).scores).toEqual(duel.scores);
            }
        }
    });

    it('CPU が見るものに、閉じたマスの中身はない', () => {
        const duel = createDuel({ seed: 3 });
        expect(duelView(duel).cells.every(c => c === CLOSED)).toBe(true);
        expect(duelView(duel)).not.toHaveProperty('mines');
    });
});
