import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, pickerOf, reachableRows } from '../public/js/game.js';
import { cpuCommand, chooseRow } from '../public/js/cpu-player.js';

const SHOWN = 8;   // 画面に出る、列の手前の宝石の数

describe('つよい CPU の列の選び方', () => {
    it('画面に出ていない奥の宝石とシードを変えても、選ぶ列は変わらない', () => {
        const state = createGame({ players: ['A', 'B', 'C'].map(name => ({ name, isCPU: true })), seed: 5, level: 'strong' });
        let compared = 0;
        while (state.phase !== 'end') {
            const seat = pickerOf(state);
            const next = cpuCommand(state);
            const other = structuredClone(state);
            const deep = other.gemRows.flatMap(row => row.slice(SHOWN)).reverse();
            other.gemRows = other.gemRows.map(row => row.slice(0, SHOWN).concat(deep.splice(0, Math.max(0, row.length - SHOWN))));
            other.seed = 1;
            other.rng = 2;
            expect(chooseRow(other, seat)).toBe(next.command.row);
            expect(reachableRows(state)).toContain(next.command.row);
            expect(applyCommand(state, next.seat, next.command).ok).toBe(true);
            compared++;
        }
        expect(compared).toBeGreaterThan(15);
    });
});
