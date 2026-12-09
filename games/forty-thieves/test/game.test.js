import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, undo, legalCommands, moveError, foundError, drawError, foundationFor, tapCommand, topCard,
    stacksOn, suitOf, rankOf, foundationCount, cloneGame, CARDS, PILES, FOUNDATIONS, PILE_START
} from '../public/js/game.js';
import { makeGame, c, foundRun } from './helpers.js';

describe('配る', () => {
    it('104枚を、10列に4枚ずつ（すべて表）・山札に64枚', () => {
        const game = createGame({ seed: 1 });
        const all = [...game.stock, ...game.tableau.flat()];
        expect(new Set(all).size).toBe(CARDS);
        expect(game.tableau).toHaveLength(PILES);
        expect(game.tableau.every(pile => pile.length === PILE_START)).toBe(true);
        expect(game.stock).toHaveLength(CARDS - PILES * PILE_START);
        expect(game.waste).toEqual([]);
        expect(game.found).toEqual(Array.from({ length: FOUNDATIONS }, () => []));
    });

    it('同じシードなら同じ配置、違うシードなら違う配置', () => {
        expect(createGame({ seed: 7 })).toEqual(createGame({ seed: 7 }));
        expect(createGame({ seed: 7 }).tableau).not.toEqual(createGame({ seed: 8 }).tableau);
    });

    it('4つのマークが26枚ずつ、A から K が8枚ずつ', () => {
        const suits = new Array(4).fill(0);
        const ranks = new Array(13).fill(0);
        for (let card = 0; card < CARDS; card++) {
            suits[suitOf(card)]++;
            ranks[rankOf(card)]++;
        }
        expect(suits).toEqual([26, 26, 26, 26]);
        expect(new Set(ranks)).toEqual(new Set([8]));
    });
});

describe('列に重ねる', () => {
    it('同じマークで、数字が1つ小さい札だけ重ねられる', () => {
        expect(stacksOn(c('S6'), c('S7'))).toBe(true);
        expect(stacksOn(c('H6'), c('S7'))).toBe(false);
        expect(stacksOn(c('S5'), c('S7'))).toBe(false);
        expect(stacksOn(c('S8'), c('S7'))).toBe(false);
        expect(stacksOn(c('SK'), c('SA'))).toBe(false);
        // 2組のどちらの札でも同じ
        expect(stacksOn(c("'S6"), c('S7'))).toBe(true);
    });

    it('列の一番下の1枚が、重ねられる列へ動く', () => {
        const game = makeGame({ tableau: ['H3 S9 S7', 'D2 S8'] });
        expect(moveError(game, { from: 0, to: 1 })).toBeNull();
        const result = applyCommand(game, { type: 'move', from: 0, to: 1 });
        expect(result.ok).toBe(true);
        expect(result.events).toEqual([{ type: 'move', card: c('S7'), from: 0, to: 1 }]);
        expect(game.tableau[1]).toEqual([c('D2'), c('S8'), c('S7')]);
        expect(topCard(game, 0)).toBe(c('S9'));
        expect(game.commands).toEqual([{ type: 'move', from: 0, to: 1 }]);
    });

    it('合わない列・同じ列・範囲外・空の列からは動かせない', () => {
        const game = makeGame({ tableau: ['S5', 'H9'] });
        expect(moveError(game, { from: 0, to: 1 })).toMatch('同じマーク');
        expect(moveError(game, { from: 0, to: 0 })).toMatch('同じ列');
        expect(moveError(game, { from: 0, to: 12 })).toMatch('場所');
        expect(moveError(game, { from: 5, to: 1 })).toMatch('動かす札がありません');
        expect(applyCommand(game, { type: 'move', from: 0, to: 1 }).ok).toBe(false);
        expect(game.commands).toEqual([]);
    });

    it('空いた列には、どの札でも置ける', () => {
        const game = makeGame({ tableau: ['S9 S8', 'H3'], waste: 'D4' });
        expect(moveError(game, { from: 0, to: 2 })).toBeNull();
        expect(moveError(game, { from: 1, to: 2 })).toBeNull();
        expect(moveError(game, { from: 'w', to: 2 })).toBeNull();
    });
});

describe('山札と捨て札', () => {
    it('山札を1枚めくると、捨て札の一番上になる', () => {
        const game = makeGame({ stock: 'S2 H3 D4' });
        const result = applyCommand(game, { type: 'draw' });
        expect(result.events).toEqual([{ type: 'draw', card: c('D4') }]);
        expect(game.stock).toEqual([c('S2'), c('H3')]);
        expect(game.waste).toEqual([c('D4')]);
        applyCommand(game, { type: 'draw' });
        expect(topCard(game, 'w')).toBe(c('H3'));
    });

    it('捨て札の一番上は、列や組札へ動かせる', () => {
        const game = makeGame({ waste: 'S9 S8', tableau: ["'S9"] });
        expect(moveError(game, { from: 'w', to: 0 })).toBeNull();
        applyCommand(game, { type: 'move', from: 'w', to: 0 });
        expect(game.waste).toEqual([c('S9')]);
        expect(game.tableau[0]).toEqual([c("'S9"), c('S8')]);
    });

    it('山札がなければ、めくれない（めくり直しはない）', () => {
        const game = makeGame({ waste: 'S9', tableau: ['H2'] });
        expect(drawError(game)).toMatch('山札がありません');
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
        expect(game.waste).toEqual([c('S9')]);
    });
});

describe('組札', () => {
    it('組札は各マークに2つ。同じマークの A から順に積む', () => {
        const game = makeGame({ tableau: ['SA', 'S2', 'HA'] });
        expect(foundationFor(game, c('SA'))).toBe(0);
        expect(foundationFor(game, c('HA'))).toBe(2);
        expect(foundationFor(game, c('S2'))).toBe(-1);
        expect(foundError(game, { from: 1 })).toMatch('Aから');
        const result = applyCommand(game, { type: 'found', from: 0 });
        expect(result.events).toEqual([{ type: 'found', card: c('SA'), from: 0, to: 0 }]);
        expect(game.found[0]).toEqual([c('SA')]);
        expect(foundationFor(game, c('S2'))).toBe(0);
        applyCommand(game, { type: 'found', from: 1 });
        expect(game.found[0]).toEqual([c('SA'), c('S2')]);
    });

    it('2枚目の A は、同じマークのもう1つの組札へ積む', () => {
        const game = makeGame({ found: [foundRun(0, 3)], tableau: ["'SA"] });
        expect(foundationFor(game, c("'SA"))).toBe(1);
        applyCommand(game, { type: 'found', from: 0 });
        expect(game.found[1]).toEqual([c("'SA")]);
        // ♠4 は、♠3 まで積んだ組札へ
        expect(foundationFor(makeGame({ found: [foundRun(0, 3)] }), c('S4'))).toBe(0);
    });

    it('組札に積んだ札は、動かせない', () => {
        const game = makeGame({ found: [foundRun(0, 3)], tableau: ['S4'] });
        expect(topCard(game, 'f')).toBeUndefined();
        expect(moveError(game, { from: 'f', to: 0 })).toMatch('場所');
    });

    it('104枚すべて積むと上がり', () => {
        const found = Array.from({ length: FOUNDATIONS }, (_, f) => foundRun(f, f === 7 ? 12 : 13));
        const game = makeGame({ found, tableau: ["'CK"] });
        expect(foundationCount(game)).toBe(103);
        const result = applyCommand(game, { type: 'found', from: 0 });
        expect(result.events.map(e => e.type)).toEqual(['found', 'win']);
        expect(game.won).toBe(true);
        expect(legalCommands(game)).toEqual([]);
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
    });
});

describe('操作の一覧・押したときの行き先・元に戻す', () => {
    it('今できる操作を、めくる・列への移動・組札への積みまで、すべて数える', () => {
        const game = makeGame({ stock: 'D5', waste: 'S7', tableau: ['SA', 'S8', 'H3'] });
        const commands = legalCommands(game);
        expect(commands).toContainEqual({ type: 'draw' });
        expect(commands).toContainEqual({ type: 'found', from: 0 });
        expect(commands).toContainEqual({ type: 'move', from: 'w', to: 1 });
        expect(commands).toContainEqual({ type: 'move', from: 0, to: 3 });
        expect(commands.every(command => (command.type === 'move' ? !moveError(game, command) : command.type === 'found' ? !foundError(game, command) : !drawError(game)))).toBe(true);
    });

    it('札を押したときは、組札・同じマークの札の上・空いた列の順に行き先を選ぶ', () => {
        const game = makeGame({ tableau: ['S9 H3 SA', 'S2', "D5 'S2"], waste: 'D6' });
        // SA は組札へ
        expect(tapCommand(game, 0)).toEqual({ type: 'found', from: 0 });
        // 捨て札の D6 は、置ける列がなく、空いた列へ
        expect(tapCommand(game, 'w')).toEqual({ type: 'move', from: 'w', to: 3 });
        // 1枚だけの列の札を、空いた列へ移すだけの手は選ばない
        expect(tapCommand(makeGame({ tableau: ['S5'] }), 0)).toBeNull();
        // 同じマークの札の上へ
        expect(tapCommand(makeGame({ tableau: ['H9 S4', 'S5'] }), 0)).toEqual({ type: 'move', from: 0, to: 1 });
        expect(tapCommand(makeGame({}), 0)).toBeNull();
    });

    it('元に戻すと、最後の操作を除いた局面になる。何手でも戻せる', () => {
        const game = createGame({ seed: 3 });
        const start = cloneGame(game);
        applyCommand(game, { type: 'draw' });
        applyCommand(game, { type: 'draw' });
        let back = undo(game);
        expect(back.waste).toHaveLength(1);
        back = undo(back);
        expect(back.commands).toEqual([]);
        expect(back).toEqual(start);
        expect(undo(back)).toBeNull();
    });
});
