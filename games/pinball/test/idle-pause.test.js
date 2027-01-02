import { describe, it, expect, vi } from 'vitest';
import UI from '../public/js/ui.js';
import { applyCommand, createGame } from '../public/js/game.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));
vi.mock('../public/js/vibrate.js', () => ({ initVibrate: () => {}, vibrate: () => {}, HIT: 0, MISS: 0 }));

// 画面の作り（DOM）は使わず、本物の UI のループを1コマだけ動かす。最後の操作は 30 秒前
function screen(game) {
    const ui = Object.create(UI.prototype);
    Object.assign(ui, {
        game, paused: false, resumeLeft: 0, inRace: false, resultShown: false, acc: 0, last: 30000, lastInput: 0,
        shake: 0, drawnStill: true, flash: { bumpers: [], slings: [], targets: [], lanes: [] },
        render: () => {}, updateHud: () => {}, pause: vi.fn()
    });
    return ui;
}

describe('放置の一時停止', () => {
    it('フリッパーを押して球を受け止めている間は止めない。離していれば止める', () => {
        const game = createGame(1);
        game.phase = 'play';
        Object.assign(game.world.ball, { x: 100, y: 300 });   // 台の中ほどで止めておく（打ち出しの通路にあると、戻った扱いになる）
        applyCommand(game, { type: 'flipper', side: 'left', down: true });
        const ui = screen(game);
        ui.frame(30000);
        expect(ui.pause).not.toHaveBeenCalled();
        applyCommand(game, { type: 'flipper', side: 'left', down: false });
        ui.frame(49000);
        expect(ui.pause).not.toHaveBeenCalled();   // 離してから 20 秒は待つ
        ui.frame(50001);
        expect(ui.pause).toHaveBeenCalledTimes(1);
    });
});
