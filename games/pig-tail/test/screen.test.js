// 画面の部品は読み込みの時点で document を使うので、ui.js より先に読み込む
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, setup } from './helpers.js';

const takeEvent = () => {
    const game = makeGame(1, 2);
    setup(game, { ring: { 0: '9S', 1: '2H' }, table: ['3D', '5S'] });
    game.applyCommand(0, { type: 'flip', slot: 0 });
    return { game, event: game.events.find(e => e.type === 'play') };
};
const screen = (game, queue) => Object.assign(Object.create(UI.prototype), {
    view: createGameView(game, 0), queue, taking: null, render: () => {}, handCard: () => null, seatEl: () => null
});

describe('そろって引き取る前', () => {
    it('だれの何と何がそろって何枚かを出して、止める。履歴の文と同じ札', () => {
        const { game, event } = takeEvent();
        const ui = screen(game, []);
        expect(ui.stepPlay(event)).toBe(1560);
        expect(ui.taking).toBe('P1：♠5 と ♠9 がそろった（3枚を引き取る）');
        expect(game.logs.at(-1)).toBe('P1がめくった♠9が♠5とそろい、3枚を引き取った');
        expect(ui.queue[0].type).toBe('collect');
    });

    it('次の出来事がたまっているときは、止めない', () => {
        const { game, event } = takeEvent();
        expect(screen(game, [{}, {}, {}]).stepPlay(event)).toBe(560);
    });
});
