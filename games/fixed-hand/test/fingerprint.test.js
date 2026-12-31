import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';

// 読みの速さを変えても、結果が変わらないことを、固定の対局の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の対局で選ぶ手は変わらない', () => {
        const results = [1, 2].map(seed => {
            const game = new Game([{ name: 'P0', isCPU: true }, { name: 'P1', isCPU: true }, { name: 'P2', isCPU: true }, { name: 'P3', isCPU: true }], { seed });
            const log = [];
            for (let k = 0; k < 40 && !game.isOver(); k++) {
                const seat = game.actors()[0];
                const command = decide(createGameView(game, seat), 'strong', { candidates: 8, rollouts: 200 });
                log.push(command);
                if (!command || !game.applyCommand(seat, command)) break;
            }
            return log;
        });
        expect(results.map(hash)).toEqual([2395710316, 4112999288]);
    }, 60000);
});
