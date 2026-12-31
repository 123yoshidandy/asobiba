import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, PROFILES } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';

// 読みの速さを変えても、結果が変わらないことを、固定の局面の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の局面の読みの結果は変わらない', () => {
        const results = [1, 2, 3].map(seed => {
            const game = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }], { seed, rounds: 1 });
            const random = createRandom(seed);
            const log = [];
            for (let k = 0; k < 30 && !game.isOver(); k++) {
                const seat = game.actors()[0];
                const command = decide(createGameView(game, seat), random, PROFILES.strong);
                log.push(command);
                if (!command || !game.applyCommand(seat, command)) break;
            }
            return log;
        });
        expect(results.map(hash)).toEqual([2870804008, 2825154862, 3800724739]);
    });
});
