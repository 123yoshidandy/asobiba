import { describe, it, expect } from 'vitest';
import { createState, applyTo, legalCommands, findRoad, commandError } from '../public/js/rules.js';
import Game from '../public/js/game.js';

const players = [{ name: 'a' }, { name: 'b' }];
// 最初の2手を済ませた盤。cells は { マス: 下からの石の並び }
const at = (cells, over = {}) => ({ ...createState(5), moves: 2, stacks: Array.from({ length: 25 }, (_, i) => cells[i] ?? ''), ...over });
const movesFrom = (state, from) => legalCommands(state).filter(c => c.type === 'move' && c.from === from);

describe('動かせる形', () => {
    it('持てるのは盤の一辺の数まで', () => {
        const state = at({ 0: 'ffffffF' + 'f' });
        const counts = movesFrom(state, 0).map(c => c.drops.reduce((a, b) => a + b, 0));
        expect(Math.max(...counts)).toBe(5);
    });

    it('盤の外へは進めず、角からは右と下だけ', () => {
        expect([...new Set(movesFrom(at({ 0: 'ff' }), 0).map(c => c.dir))].sort()).toEqual([1, 2]);
    });

    it('かしら石の上には、かしら石も乗れない', () => {
        const state = at({ 0: 'c', 1: 'C' });
        expect(commandError(state, { type: 'move', from: 0, dir: 1, drops: [1] })).toBeTruthy();
    });

    it('立石を倒せるのは、最後にかしら石1個だけで進み入るとき', () => {
        const state = at({ 0: 'fc', 2: 'S' });
        expect(commandError(state, { type: 'move', from: 0, dir: 1, drops: [1, 1] })).toBe(null);
        expect(applyTo(state, { type: 'move', from: 0, dir: 1, drops: [1, 1] }).stacks[2]).toBe('Fc');
        expect(commandError(at({ 0: 'fc', 1: 'S' }), { type: 'move', from: 0, dir: 1, drops: [2] })).toBeTruthy();
    });
});

describe('道', () => {
    it('斜めはつながらず、曲がった道と縦の道はつながる', () => {
        expect(findRoad(at({ 0: 'f', 6: 'f', 12: 'f', 18: 'f', 24: 'f' }), 1)).toBe(null);
        expect(findRoad(at({ 0: 'f', 1: 'f', 6: 'f', 7: 'f', 8: 'f', 9: 'c' }), 1)).toBeTruthy();
        expect(findRoad(at({ 2: 'F', 7: 'F', 12: 'C', 17: 'F', 22: 'F' }), 2)).toBeTruthy();
    });

    it('塔はいちばん上の石の持ち主のものになる', () => {
        const cells = { 0: 'f', 1: 'f', 2: 'fF', 3: 'f', 4: 'f' };
        expect(findRoad(at(cells), 1)).toBe(null);
        expect(findRoad(at({ ...cells, 2: 'Ff' }), 1)).toBeTruthy();
    });

    it('塔を動かして相手の道だけができたら、相手の勝ち', () => {
        const state = at({ 0: 'F', 1: 'F', 2: 'Ff', 3: 'F', 4: 'F' });
        const after = applyTo(state, { type: 'move', from: 2, dir: 2, drops: [1] });
        expect(after.winner).toBe(2);
        expect(after.reason).toBe('road');
    });
});

describe('石が尽きる・引き分け', () => {
    it('石が尽きたら上の寝石の数で決め、同じなら引き分け', () => {
        const state = at({ 0: 'F' }, { reserve: [[1, 0], [5, 0]] });
        const after = applyTo(state, { type: 'place', kind: 'F', at: 12 });
        expect(after.reason).toBe('flats');
        expect(after.winner).toBe(3);
    });

    it('かしら石が残っていれば、ふつうの石がなくなっても続く', () => {
        const after = applyTo(at({}, { reserve: [[1, 1], [5, 1]] }), { type: 'place', kind: 'F', at: 0 });
        expect(after.winner).toBe(0);
        const mine = legalCommands({ ...after, turn: 1 }).filter(c => c.type === 'place');
        expect(mine.every(c => c.kind === 'C')).toBe(true);
    });

    it('最後の石で道ができたら、数えずに道の勝ち', () => {
        const state = at({ 0: 'f', 1: 'f', 2: 'f', 3: 'f', 10: 'F', 11: 'F', 12: 'F' }, { reserve: [[1, 0], [5, 0]] });
        const after = applyTo(state, { type: 'place', kind: 'F', at: 4 });
        expect(after.reason).toBe('road');
        expect(after.winner).toBe(1);
    });

    it('同じ局面が3回出たら引き分け', () => {
        const game = new Game(players);
        game.state = at({ 0: 'f', 24: 'F' });
        const go = (seat, from, dir) => game.applyCommand(seat, { type: 'move', from, dir, drops: [1] });
        for (let i = 0; i < 3 && !game.isOver(); i++) {
            go(0, 0, 1);
            go(1, 24, 3);
            go(0, 1, 3);
            go(1, 23, 1);
        }
        expect(game.reason).toBe('repeat');
        expect(game.winner).toBe(null);
    });

    it('先手が席1なら、黒の道は席1の勝ち', () => {
        const game = new Game(players, { firstSeat: 1 });
        game.state = at({ 0: 'f', 1: 'f', 2: 'f', 3: 'f' });
        expect(game.applyCommand(1, { type: 'place', kind: 'F', at: 4 })).toBe(true);
        expect(game.winner).toBe(1);
    });
});
