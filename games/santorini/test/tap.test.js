import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';

// 音は鳴らさない
vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

// 画面の作り（DOM）は使わず、マスの押し方だけを本物の UI で動かす
function screen(game) {
    const ui = Object.create(UI.prototype);
    const look = () => {
        ui.view = createGameView(game, game.current);
        ui.updateChoice();
    };
    Object.assign(ui, {
        render: () => {}, toast: () => {}, selected: null, mode: null, domeMode: false, choiceKey: null,
        controller: { send: (command) => { const ok = game.applyCommand(game.current, command); look(); return ok; } }
    });
    look();
    return ui;
}

describe('二度押し', () => {
    it('ヘファイストスで建てるマスを素早く2回押しても、2段目は建たない', () => {
        const game = new Game([{ name: 'a' }, { name: 'b' }], { gods: ['hephaestus', 'atlas'], seed: 1 });
        // どちらの番でも、ヘファイストスの側から建てられるように、盤を置いた状態にする
        game.state.phase = 'turn';
        game.state.current = 0;
        game.state.workers = [[0, 4], [20, 24]];
        game.cachedSteps = null;
        const ui = screen(game);
        ui.onCell(0, 1);
        ui.onCell(1, 1);
        ui.selected = 1;
        ui.onCell(6, 1);
        expect(game.state.height[6]).toBe(1);
        ui.onCell(6, 2);
        expect(game.state.height[6]).toBe(1);
        // キーボードの操作は待たせない
        ui.onCell(6, 0);
        expect(game.state.height[6]).toBe(2);
    });
});
