import { describe, it, expect } from 'vitest';
import { chooseCommand, tilesValue } from '../public/js/cpu-player.js';
import Game from '../public/js/game.js';

// 読みの速さを変えても、結果が変わらないことを、固定の対局の指紋で確かめる
const hash = (x) => { let h = 2166136261; for (const c of JSON.stringify(x)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

describe('読みの指紋', () => {
    it('固定の対局で選ぶ手は変わらない', () => {
        const results = [2, 5].map(count => {
            const game = new Game(Array.from({ length: count }, (_, i) => ({ name: 'P' + i, isCPU: true })), { seed: 7 });
            const log = [];
            for (let k = 0; k < 60 && !game.isOver(); k++) {
                const seat = game.actors()[0];
                const command = chooseCommand(game, seat, k % 5 === 0 ? 'strong' : 'normal');
                log.push(command);
                if (!command || !game.applyCommand(seat, command)) break;
            }
            return log;
        });
        expect(results.map(hash)).toEqual([249038949, 4101886200]);
    });
});
