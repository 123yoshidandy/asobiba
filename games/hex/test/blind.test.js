import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, suggest } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { players, newGame, playSquares } from './helpers.js';

const blind = () => newGame([false, false], { blind: true, swap: true });

describe('目隠し', () => {
    it('相手の石があるマスを選ぶと、分かって、番は移らない。記録から同じ状態になる', () => {
        const game = playSquares(blind(), [60]);
        expect(game.applyCommand(1, { type: 'place', sq: 60 })).toBe(true);
        expect([game.current, game.ply, game.known[1]]).toEqual([1, 1, [60]]);
        expect(game.applyCommand(1, { type: 'place', sq: 60 })).toBe(false);
        expect(game.canSwap(1)).toBe(false);
        playSquares(game, [61]);
        expect(game.applyCommand(0, { type: 'place', sq: 60 })).toBe(false);
        const { players: list, options, commands } = game.persist();
        const again = Game.replay(list, options, commands);
        expect([again.board, again.known, again.current]).toEqual([game.board, game.known, game.current]);
    });

    it('ビューには、相手の隠れた石もマスの名前も入らない', () => {
        const game = playSquares(blind(), [60, 61]);
        const view = createGameView(game, 0);
        expect([view.board[60], view.board[61]]).toEqual([1, 0]);
        expect(view.moves).toContain(61);
        expect(view.lastMove).toBe(null);
        expect(view.events.at(-1)).toEqual({ type: 'place', seat: 1, seq: 2 });
        expect(view.logs.join()).not.toMatch(/[A-K]\d/);
        const watcher = createGameView(game, null);
        expect(watcher.board.every(c => c === 0)).toBe(true);
        expect(createGameView(game, null, { reveal: true }).board[61]).toBe(2);
        game.applyCommand(0, { type: 'place', sq: 61 });
        expect(createGameView(game, 0).board[61]).toBe(2);
        expect(createGameView(game, 1).events.at(-1)).toEqual({ type: 'bump', seat: 0, seq: 3 });
    });

    it('ヒントと CPU は知っている石だけで考え、対局は最後まで進んで全部見える', () => {
        const hidden = playSquares(blind(), [60]);
        const empty = playSquares(blind(), [0]);
        expect(suggest(hidden, 1)).toEqual(suggest(empty, 1));
        const game = new Game(players([true, true]), { blind: true });
        let steps = 0;
        while (!game.isOver() && steps++ < 300) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(createGameView(game, 0).board).toEqual(game.board);
    });

    it('部屋の設定で目隠しになる。設定のない古い部屋は、なし', () => {
        const create = (settings) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings, firstSeat: 0 });
        expect(create({ blind: 'on', swap: 'on' }).blind).toBe(true);
        expect(create({ swap: 'on' }).blind).toBe(false);
    });
});
