// 先に読み込む（ui.js が使う document の代わりを置く）
import '../../../packages/test-kit/solo-restart.js';
import { describe, it, expect } from 'vitest';
import UI from '../public/js/ui.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { makeGame } from './helpers.js';

describe('記録と取り札', () => {
    const finished = () => {
        const game = makeGame(3, 2);
        while (!game.isOver()) game.applyCommand(game.turn, suggest(game, game.turn));
        return game;
    };

    it('新しく届いた行だけを足していく', () => {
        const game = finished();
        const ui = Object.assign(Object.create(UI.prototype), { logLines: [], logSeen: 0 });
        ui.view = createGameView(game, 0);
        ui.collectLogs();
        ui.collectLogs();
        expect(ui.logLines).toEqual(game.logs);
    });

    it('記録には、山札から引いた札が出ない', () => {
        const game = finished();
        const view = createGameView(game, 0);
        const drawn = view.events.filter(e => e.type === 'draw' && e.seat !== 0);
        expect(drawn.every(e => e.card === null)).toBe(true);
        expect(view.logs.some(line => line.includes('引い'))).toBe(false);
    });
});
