import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest, chooseCpuCommand, PROFILES } from '../public/js/cpu-player.js';
import { fleetProblem } from '../public/js/rules.js';

const newGame = (seed) => new Game([{ name: 'P0' }, { name: 'P1' }], { seed });

describe('ヒント（おすすめの手）', () => {
    it('配置の途中は、決まりに合う配置を返し、それを送れば置ける。状態は変えない', () => {
        const game = newGame(1);
        const before = JSON.stringify(game.persist());
        const command = suggest(game, 0);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(command.type).toBe('place');
        expect(fleetProblem(command.ships)).toBe(null);
        expect(game.applyCommand(0, command), game.lastError).toBe(true);
        // 置いたあとは、もう配置のヒントはない
        expect(suggest(game, 0)).toBe(null);
    });

    it('おすすめのマスは撃てるマスで、それだけを打っても最後まで進む', () => {
        const game = newGame(2);
        game.applyCommand(0, suggest(game, 0));
        game.applyCommand(1, suggest(game, 1));
        for (let i = 0; i < 200 && !game.isOver(); i++) {
            const seat = game.current;
            const before = JSON.stringify(game.persist());
            const command = suggest(game, seat);
            expect(JSON.stringify(game.persist())).toBe(before); // 求めるだけでは状態を変えない
            expect(game.legalActions().some(a => a.x === command.x && a.y === command.y)).toBe(true);
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
        expect(game.isOver()).toBe(true);
    });

    it('手番でない人には出さない', () => {
        const game = newGame(3);
        game.applyCommand(0, suggest(game, 0));
        game.applyCommand(1, suggest(game, 1));
        expect(suggest(game, 1 - game.current)).toBe(null);
    });

    it('CPU の強さによらない（つよいと同じ読みで、揺れなしに選ぶ）', () => {
        const game = newGame(4);
        game.applyCommand(0, suggest(game, 0));
        game.applyCommand(1, suggest(game, 1));
        const first = suggest(game, game.current);
        game.level = 'easy'; // ゲームに持たせた強さは、ヒントに関わらない
        expect(suggest(game, game.current)).toEqual(first);
        expect(first).toEqual(chooseCpuCommand(game, game.current, PROFILES.strong));
    });
});
