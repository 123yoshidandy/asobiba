import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createState, pieceFor, BOARD } from '../public/js/rules.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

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
    it('2人で1台：動かした先を素早く2回押しても、相手の押し出しは打たない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }]);
        const to = 35;
        const tint = BOARD[to];
        const other = (tint + 1) % 8;
        const state = { ...createState(), board: Array(64).fill(0), color: null };
        state.board[43] = pieceFor(1, other);
        state.board[27] = pieceFor(2, tint);
        state.sumo[pieceFor(2, tint)] = true;
        game.state = state;
        const ui = screen(game);
        ui.pick = { color: other };
        ui.onBoard({ act: 'pt', pt: String(to) }, 1);
        expect(game.state.board[to]).toBe(pieceFor(1, other));
        ui.onBoard({ act: 'pt', pt: String(to) }, 2);
        expect(game.state.board[to]).toBe(pieceFor(1, other));
        // キーボードの操作は待たせない
        ui.onBoard({ act: 'pt', pt: String(to) }, 0);
        expect(game.state.board[to]).toBe(pieceFor(2, tint));
    });
});
