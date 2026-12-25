import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, undo, legalCommands, moveError, variantId, stacksOn, cardOf, maxMovable } from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { variantDeals, dealNumber } from '../public/js/variant-deals.js';
import adapter from '../public/js/race-adapter.js';
import { emptyStats, normalizeStats, recordGame, rowOf } from '../public/js/stats.js';

const VARIANTS = [{ cells: 3 }, { cells: 2 }, { sameSuit: true }, { sameSuit: true, cells: 3 }, { sameSuit: true, cells: 2 }];

describe('ベイカーズとフリーセルの数', () => {
    it('ベイカーズは、同じマークの1つ小さい札だけ重ねられる', () => {
        expect(stacksOn(cardOf(0, 4), cardOf(0, 5), true)).toBe(true);
        expect(stacksOn(cardOf(1, 4), cardOf(0, 5), true)).toBe(false);
        expect(stacksOn(cardOf(1, 4), cardOf(0, 5))).toBe(true);
    });

    it('指定がなければ、今までの決まり', () => {
        const game = createGame({ number: 1 });
        expect(game.sameSuit).toBe(false);
        expect(game.cells).toHaveLength(4);
        expect(variantId({})).toBe('color-4');
    });

    it('ない数のフリーセルには置けない', () => {
        const game = createGame({ number: 1, cells: 2 });
        const from = 't0';
        expect(moveError(game, { from, to: 'c3' })).toBeTruthy();
        expect(moveError(game, { from, to: 'c1' })).toBeNull();
    });

    it('一覧の番号は上がれる。手順は元に戻しても再現できる', () => {
        for (const variant of VARIANTS) {
            const id = variantId(variant);
            expect(variantDeals(id)).toHaveLength(500);
            const number = dealNumber(id, 7);
            const game = createGame({ ...variant, number });
            const result = solve(game, { maxNodes: 20000 });
            expect(result.status).toBe('solved');
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
            expect(replay({ ...variant, number, commands: game.commands }).won).toBe(true);
            const half = replay({ ...variant, number, commands: game.commands.slice(0, 3) });
            expect(undo(half).cells).toHaveLength(half.cells.length);
            expect(legalCommands(half).every(command => !moveError(half, command))).toBe(true);
        }
    });

    it('オンライン：部屋の設定で配る。設定がない古い部屋は今までの配り方', () => {
        expect(adapter.create({ seed: 11, settings: { minutes: 10 } }).number).toBe(12);
        const game = adapter.create({ seed: 11, settings: { minutes: 10, rule: 'suit', cells: 2 } });
        expect(game.sameSuit).toBe(true);
        expect(game.number).toBe(dealNumber('suit-2', 11));
        let steps = 0;
        while (adapter.cpu.step(game, { level: 'strong', random: () => 0.5 }) !== false && steps < 2000) steps++;
        expect(game.won).toBe(true);
    });

    it('記録は遊び方ごとに別', () => {
        const stats = emptyStats();
        recordGame(stats, { won: true, moves: 90, ms: 1000, variant: 'suit-4' });
        expect(stats.free.played).toBe(0);
        expect(rowOf(normalizeStats(stats), 'suit-4').bestMoves).toBe(90);
        expect(rowOf(stats, 'color-2').played).toBe(0);
    });
});

describe('エイト・オフ', () => {
    const start = () => createGame({ number: 1, eightOff: true });

    it('置き場は8つで、始めから4枚。どの列も6枚', () => {
        const game = start();
        expect(game.sameSuit).toBe(true);
        expect(game.cells).toHaveLength(8);
        expect(game.cells.filter(card => card >= 0).length).toBeGreaterThanOrEqual(1);
        expect(game.cols.flat().length + game.cells.filter(card => card >= 0).length + game.found.reduce((a, b) => a + b, 0)).toBe(52);
        expect(variantId({ eightOff: true })).toBe('eightoff');
    });

    it('空いた列には K だけ置け、まとめて動かせる枚数は空きの置き場 + 1', () => {
        const game = { ...start(), cells: [cardOf(0, 11), cardOf(0, 12), -1, -1, -1, -1, -1, -1], cols: [[], ...Array.from({ length: 7 }, () => [])] };
        expect(moveError(game, { from: 'c0', to: 't0' })).toContain('K だけ');
        expect(moveError(game, { from: 'c1', to: 't0' })).toBeNull();
        expect(maxMovable(game)).toBe(7);
    });

    it('一覧の番号は上がれて、操作の列から再現できる。オンラインの部屋でも配る', () => {
        expect(variantDeals('eightoff')).toHaveLength(500);
        const number = dealNumber('eightoff', 7);
        const game = createGame({ number, eightOff: true });
        for (const command of solve(game, { maxNodes: 20000 }).commands) expect(applyCommand(game, command).ok).toBe(true);
        expect(game.won).toBe(true);
        expect(replay({ number, eightOff: true, commands: game.commands }).won).toBe(true);
        const race = adapter.create({ seed: 11, settings: { minutes: 10, rule: 'eight', cells: 4 } });
        expect([race.eightOff, race.cells.length]).toEqual([true, 8]);
        let steps = 0;
        while (adapter.cpu.step(race, { level: 'strong', random: () => 0.5 }) !== false && steps < 2000) steps++;
        expect(race.won).toBe(true);
        expect(adapter.replay({ seed: 11, settings: { minutes: 10, rule: 'eight' }, log: adapter.logOf(race) }).won).toBe(true);
    });
});
