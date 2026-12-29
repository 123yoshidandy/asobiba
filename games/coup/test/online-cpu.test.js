import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import definition from '../server/src/game-definition.js';
import { chooseCommand, ONLINE_SEARCH } from '../public/js/cpu-player.js';

// 席0を人（やさしいの手で打つ）、残りをつよいの CPU にして進め、CPU の番ごとに check を呼ぶ。check が true を返したら終える
function play(check) {
    const players = Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: `p${i}`, isCPU: i > 0, cpuLevel: 'strong' }));
    const game = new Game(players, { seed: 1 });
    for (let n = 0; n < 3000 && !game.isOver(); n++) {
        const seat = game.actors()[0];
        if (seat === 0) game.applyCommand(0, chooseCommand(game, 0, 'easy'));
        else if (check(game, seat)) return true;
    }
    return false;
}

const clone = (game) => definition.restore(definition.persist(game));

describe('オンラインの CPU の読みの量', () => {
    it('生きている人がいる間は、減らした設定で打つ', () => {
        expect(play((game, seat) => {
            const reduced = chooseCommand(clone(game), seat, undefined, ONLINE_SEARCH);
            const full = chooseCommand(clone(game), seat);
            expect(definition.cpu.step(game)).toEqual(reduced);
            return JSON.stringify(reduced) !== JSON.stringify(full);
        })).toBe(true);
    });

    it('人が脱落したあとは、読まずに打つ', () => {
        expect(play((game, seat) => {
            if (game.players[0].hand.length) {
                definition.cpu.step(game);
                return false;
            }
            const rule = chooseCommand(clone(game), seat, undefined, null);
            const searched = chooseCommand(clone(game), seat, undefined, ONLINE_SEARCH);
            expect(definition.cpu.step(game)).toEqual(rule);
            return JSON.stringify(rule) !== JSON.stringify(searched);
        })).toBe(true);
    });
});
