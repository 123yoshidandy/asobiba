import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { players } from './helpers.js';

describe('札を隠す遊び方', () => {
    const create = (seed = 1) => new Game(players([true, true], 'easy'), { seed, hidden: true });

    it('相手の伏せた札はビューに入らず、脇に出たカードは見える', () => {
        const game = create();
        const view = createGameView(game, 0);
        expect(view.hands[0]).toEqual(game.hands[0]);
        expect(view.hands[1]).toEqual([null, null]);
        expect(createGameView(game, null).hands).toEqual([[null, null], [null, null]]);
        game.hands[1].forEach(card => expect(JSON.stringify(view)).not.toContain(`"${card}"`));
        const side = game.side;
        runCpuStep(game);
        const other = 1 - game.current;
        expect(createGameView(game, game.current).hands[other]).toContain(side);
    });

    it('自動対局が最後まで進み、終局のあとは全部見える。記録から再現できる', () => {
        const game = create(5);
        let steps = 0;
        while (!game.isOver() && steps++ < 400) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(createGameView(game, 0).hands).toEqual(game.hands);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).hands).toEqual(game.hands);
    });

    it('前からある部屋と設定は、札が見える', () => {
        expect(definition.settings.validate({}, {}).cards).toBe('open');
        const game = new Game(players(), { seed: 1 });
        expect(game.options).toEqual({ seed: 1 });
        expect(createGameView(game, 0).hands).toEqual(game.hands);
    });
});
