import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

// 画面の作り（DOM）は使わず、山の押し方だけを本物の UI で動かす
function screen(game, seat) {
    const ui = Object.create(UI.prototype);
    const look = () => { ui.view = createGameView(game, seat); };
    Object.assign(ui, {
        render: () => {}, toast: () => {},
        controller: { send: (command) => { const ok = game.applyCommand(seat, command); look(); return ok; } }
    });
    look();
    return ui;
}

describe('二度押し', () => {
    it('相手の山を素早く2回押しても、2枚はめくらない', () => {
        let game;
        for (let seed = 1; !game || game.start !== 0; seed++) {
            game = new Game([{ name: 'a' }, { name: 'b' }, { name: 'c' }], { seed });
        }
        const send = (seat, command) => expect(game.applyCommand(seat, command)).toBe(true);
        for (const seat of [0, 1, 2]) send(seat, { type: 'place', disc: 'F' });
        for (const seat of [0, 1, 2]) send(seat, { type: 'place', disc: 'F' });
        send(0, { type: 'challenge', bid: 5 });
        send(1, { type: 'pass' });
        send(2, { type: 'pass' });
        const ui = screen(game, 0);
        ui.flip(0, 1);
        ui.flip(0, 1);
        const shown = () => game.players[1].revealed;
        ui.flip(1, 1);
        ui.flip(1, 2);
        expect(shown()).toBe(1);
        // キーボードの操作は待たせない
        ui.flip(1, 0);
        expect(shown()).toBe(2);
    });
});
