import { describe, it, expect, vi, afterEach } from 'vitest';
import UI from '../public/js/ui.js';
import { createGame, applyCommand } from '../public/js/game.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

afterEach(() => vi.unstubAllGlobals());

describe('記録を付ける時', () => {
    it('勝ち負けが決まる1発は、玉が着く前に記録する', () => {
        vi.stubGlobal('document', { querySelector: () => null });
        const options = { mode: 'endless', seed: 1 };
        // 同じ向きに撃ち続けて、終わりになる発数を調べる
        const probe = createGame(options);
        let shots = 0;
        while (!probe.over && shots < 500) {
            applyCommand(probe, { type: 'shoot', a: 0 });
            shots++;
        }
        expect(probe.over).toBeTruthy();
        const game = createGame(options);
        for (let i = 0; i < shots - 1; i++) applyCommand(game, { type: 'shoot', a: 0 });

        const record = vi.fn();
        const ui = { game, canAct: () => true, keep: () => {}, record, kick: () => {}, reduceMotion: { matches: false }, race: null };
        UI.prototype.shoot.call(ui, 0);
        expect(game.over).toBeTruthy();
        expect(record).toHaveBeenCalledTimes(1);
    });
});
