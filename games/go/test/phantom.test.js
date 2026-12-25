import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { decide, runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { newGame, at } from './helpers.js';

const OPTIONS = { size: 9, phantom: true };
const move = (game, seat, r, c) => game.applyCommand(seat, { type: 'move', sq: at(9, r, c) });

describe('ファントム碁', () => {
    it('相手の石と打った点は、ビューに入らない。観戦する人には石を見せない', () => {
        const game = newGame([false, false], OPTIONS);
        move(game, 0, 2, 2);
        const view = createGameView(game, 1);
        expect(view.board.every(c => c === 0)).toBe(true);
        expect(view.lastMove.sq).toBe(null);
        expect(view.events.every(e => !('sq' in e))).toBe(true);
        expect(view.logs.join()).not.toContain('C7');
        expect(createGameView(game, null).board.every(c => c === 0)).toBe(true);
        expect(createGameView(game, 0).board[at(9, 2, 2)]).toBe(1);
        expect(createGameView(game, null, { reveal: true }).board[at(9, 2, 2)]).toBe(1);
    });

    it('相手の石の点を選ぶと、番は移らず本人だけが知る。記録から同じ状態になる', () => {
        const game = newGame([false, false], OPTIONS);
        move(game, 0, 2, 2);
        expect(move(game, 1, 2, 2)).toBe(true);
        expect(game.current).toBe(1);
        expect(createGameView(game, 1).board[at(9, 2, 2)]).toBe(1);
        expect(createGameView(game, 1).refused).toEqual([at(9, 2, 2)]);
        expect(createGameView(game, 0).events.some(e => e.type === 'bump')).toBe(false);
        expect(move(game, 1, 2, 2)).toBe(false);
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).known).toEqual(game.known);
        move(game, 1, 4, 4);
        expect(game.refused).toEqual([]);
    });

    it('取られた点は2人に分かり、分かっていた石からも外れる。対局再開はできない', () => {
        const game = newGame([false, false], OPTIONS);
        move(game, 0, 0, 1);
        move(game, 1, 0, 0);
        move(game, 0, 1, 0);
        expect(game.prisoners[1]).toBe(1);
        expect(createGameView(game, 1).events.at(-1).captured).toEqual([at(9, 0, 0)]);
        game.applyCommand(1, { type: 'pass' });
        game.applyCommand(0, { type: 'pass' });
        expect(game.phase).toBe('scoring');
        expect(createGameView(game, 1).board[at(9, 0, 1)]).toBe(1);
        expect(game.applyCommand(0, { type: 'resume' })).toBe(false);
    });

    it('設定がなければ今までどおり。合わない組み合わせは断り、部屋は 9路になる', () => {
        expect(new Game([{}, {}], { size: 9 }).options.phantom).toBeUndefined();
        expect(() => new Game([{}, {}], { size: 19, phantom: true })).toThrow();
        expect(() => new Game([{}, {}], { size: 9, phantom: true, capture: 1 })).toThrow();
        expect(definition.settings.validate({ variant: 'phantom' }, { size: '19', variant: 'normal', clock: 'none', level: 'normal' }).size).toBe('9');
        const game = definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { size: '19', variant: 'phantom' }, firstSeat: 0, now: 0 });
        expect(game.options).toMatchObject({ size: 9, phantom: true });
    });

    it('CPU は見えない石に左右されない', () => {
        const a = newGame([false, false], OPTIONS);
        const b = newGame([false, false], OPTIONS);
        move(a, 0, 2, 2);
        move(b, 0, 6, 6);
        expect(decide(createGameView(a, 1), 'normal')).toEqual(decide(createGameView(b, 1), 'normal'));
    });

    it('CPU どうしの対局が最後まで進む', () => {
        const game = newGame([true, true], OPTIONS);
        let steps = 0;
        while (!game.isOver() && steps++ < 1000) runCpuStep(game);
        expect(game.isOver()).toBe(true);
    });
});
