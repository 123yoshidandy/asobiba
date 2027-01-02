import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

const players = [{ name: 'a' }, { name: 'b' }];

// 画面の作り（DOM）は使わず、盤の押し方だけを本物の UI で動かす（押した点は盤の目の単位で渡す）
function screen(game) {
    const ui = Object.create(UI.prototype);
    const look = () => { ui.view = createGameView(game, game.current); };
    Object.assign(ui, {
        drag: null, previewEdge: null, boardPoint: (e) => e.at, renderPreview: () => {}, toast: () => {}, hint: null,
        send: (command) => { game.applyCommand(game.current, command); look(); }
    });
    look();
    return ui;
}
const tap = (ui, at) => {
    const e = { button: 0, pointerId: 1, pointerType: 'touch', at };
    ui.onPointerDown(e);
    ui.onPointerUp(e);
};
const drawn = (ui) => ui.view.edges.filter(owner => owner >= 0).length;

describe('二度押し', () => {
    it('線の端寄りを素早く2回押しても、隣の線までは引かない', () => {
        const ui = screen(new Game(players));
        tap(ui, { x: 0.8, y: 0.05 });
        tap(ui, { x: 0.8, y: 0.05 });
        expect(drawn(ui)).toBe(1);
        // 離れた線は、すぐ引ける
        tap(ui, { x: 2.5, y: 2 });
        expect(drawn(ui)).toBe(2);
    });
});
