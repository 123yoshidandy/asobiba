import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, findRoad, commandError, SUPPLY } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { onTap } from '../public/js/board-view.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
const at = (cells, over = {}) => ({ ...createState(5), moves: 2, stacks: Array.from({ length: 25 }, (_, i) => cells[i] ?? ''), ...over });

describe('石の道の決まり', () => {
    it('石の数は、5×5 が21個とかしら石1個、6×6 が30個と1個', () => {
        expect(SUPPLY[5]).toEqual([21, 1]);
        expect(SUPPLY[6]).toEqual([30, 1]);
    });

    it('最初の1手は、相手の寝石を置く', () => {
        const start = createState(5);
        expect(legalCommands(start).every(c => c.type === 'place' && c.kind === 'F')).toBe(true);
        const next = applyTo(start, { type: 'place', kind: 'F', at: 0 });
        expect(next.stacks[0]).toBe('F');
        expect(next.reserve[1]).toEqual([20, 1]);
    });

    it('道がつながると勝ち。立石は道にならない', () => {
        const state = at({ 0: 'f', 1: 'f', 2: 'f', 3: 'f' });
        expect(applyTo(state, { type: 'place', kind: 'F', at: 4 }).winner).toBe(1);
        expect(applyTo(state, { type: 'place', kind: 'S', at: 4 }).winner).toBe(0);
        expect(findRoad(state, 1)).toBeNull();
    });

    it('1手で両者の道ができたら、打った側の勝ち', () => {
        // 黒の塔（下が白の寝石、上が黒）を動かして、両方の道を同時につなぐ
        const state = at({ 0: 'f', 1: 'f', 2: 'f', 3: 'f', 5: 'F', 6: 'F', 7: 'F', 8: 'F', 14: 'Ff' });
        const after = applyTo(state, { type: 'move', from: 14, dir: 0, drops: [1, 1] });
        expect(after.stacks[9]).toBe('F');
        expect(after.stacks[4]).toBe('f');
        expect(after.winner).toBe(1);
    });

    it('塔は1マスに1個以上ずつ落とし、立石はかしら石1個でだけ倒せる', () => {
        const state = at({ 0: 'Ffc', 3: 'S' });
        expect(commandError(state, { type: 'move', from: 0, dir: 1, drops: [1, 1, 1] })).toBeNull();
        const after = applyTo(state, { type: 'move', from: 0, dir: 1, drops: [1, 1, 1] });
        expect([after.stacks[0], after.stacks[1], after.stacks[2], after.stacks[3]]).toEqual(['', 'F', 'f', 'Fc']);
        expect(commandError(state, { type: 'move', from: 0, dir: 1, drops: [1, 2] })).toBeNull();
        expect(commandError(at({ 0: 'f', 1: 'S' }), { type: 'move', from: 0, dir: 1, drops: [1] })).toBeTruthy();
    });

    it('盤が埋まったら、上に見える寝石の数で決める', () => {
        const cells = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [i, (i + Math.floor(i / 5)) % 2 ? 'S' : 's']));
        cells[0] = 'F';
        const after = applyTo(at(cells), { type: 'place', kind: 'S', at: 24 });
        expect(after.winner).toBe(2);
        expect(after.reason).toBe('flats');
    });

    it('画面の段階の操作で、途中でやめられ、落とす数を決めて打てる', () => {
        const game = new Game(players);
        game.state = at({ 0: 'Ffc' });
        const view = createGameView(game, 0);
        const first = onTap(view, null, { act: 'cell', pt: '0' }).pick;
        expect(first).toEqual({ from: 0, count: 3 });
        expect(onTap(view, first, { act: 'cancel' }).pick).toBeNull();
        const moving = onTap(view, first, { act: 'cell', pt: '1' }).pick;
        const next = onTap(view, moving, { act: 'go' }).pick;
        expect(onTap(view, next, { act: 'finish' }).command).toEqual({ type: 'move', from: 0, dir: 1, drops: [1, 2] });
    });
});

describe('記録からの再現', () => {
    it.each([5, 6])('%d×%d の対局が最後まで進み、記録から同じ局面になる', (size) => {
        const game = new Game(players, { size });
        for (let i = 0; i < 500 && !game.isOver(); i++) {
            const list = game.legal();
            game.applyCommand(game.current, list[(i * 13) % list.length]);
        }
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(Game.replay(saved.players, saved.options, saved.commands).state).toEqual(game.state);
    });
});
