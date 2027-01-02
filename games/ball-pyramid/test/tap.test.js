import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

const players = [{ name: 'a' }, { name: 'b' }];

// 画面の作り（DOM）は使わず、盤の押し方だけを本物の UI で動かす
function screen(game) {
    const ui = Object.create(UI.prototype);
    const look = () => { ui.view = createGameView(game, game.current); };
    Object.assign(ui, {
        review: { apply: (view) => view }, render: () => {}, toast: () => {}, hint: null, pick: null,
        controller: { send: (command) => { game.applyCommand(game.current, command); look(); } }
    });
    look();
    return ui;
}

describe('二度押し', () => {
    it('四角ができる手を素早く2回押しても、置いた玉は戻らない', () => {
        const game = new Game(players);
        for (const pt of [0, 2, 1, 3, 4, 6]) game.applyCommand(game.current, { type: 'place', pt });
        const ui = screen(game);
        ui.onBoard({ act: 'pt', pt: '5' }, 1);
        expect(game.step()).toBe('take');
        ui.onBoard({ act: 'pt', pt: '5' }, 2);
        expect(game.state.pts[5]).toBe(1);
        expect(game.step()).toBe('take');
        // 別の玉は、すぐ戻せる
        ui.onBoard({ act: 'pt', pt: '4' }, 1);
        expect(game.state.pts[4]).toBe(0);
    });
});
