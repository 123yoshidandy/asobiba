import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep } from '../public/js/cpu.js';

// 読みの速さを変えても、結果が変わらないことを、固定の対局の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の対局で選ぶ手は変わらない', () => {
        const results = [1, 2, 3].map(seed => {
            const game = new Game([{ name: 'P0', isCPU: true }, { name: 'P1', isCPU: true }, { name: 'P2', isCPU: true }, { name: 'P3', isCPU: true }], { seed, mission: seed * 3 });
            for (let k = 0; k < 80 && !game.isOver; k++) if (!runCpuStep(game, 'normal')) break;
            return game.commands;
        });
        expect(results.map(hash)).toEqual([2311869184, 1656593516, 3619715338]);
    }, 60000);
});
