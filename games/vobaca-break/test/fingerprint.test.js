import { describe, it, expect } from 'vitest';
import { runCpuStep, PROFILES } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';

// 読みの速さを変えても、結果が変わらないことを、固定の対局の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の対局で選ぶ手は変わらない', () => {
        const results = [3, 4].map(seed => {
            const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed });
            for (let k = 0; k < 60 && !game.isOver(); k++) runCpuStep(game, game.actors()[0], PROFILES.strong);
            return game.commands;
        });
        expect(results.map(hash)).toEqual([802840829, 61615769]);
    });
});
