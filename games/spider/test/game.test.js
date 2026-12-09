import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cloneGame, undo, legalCommands, moveError, dealError, canDeal, runLength, cardsAt, tapCommand, scoreOf,
    stacksOn, follows, suitOf, rankOf, normalizeSuits, CARDS, PILES, SETS, DEAL_COUNTS
} from '../public/js/game.js';
import { makeGame, c, suitRun } from './helpers.js';

describe('配る', () => {
    it('104枚を、左の4列に6枚・残りの6列に5枚、山札に50枚', () => {
        const game = createGame({ seed: 1, suits: 4 });
        const all = [...game.stock, ...game.tableau.flatMap(pile => [...pile.down, ...pile.up])];
        expect(new Set(all).size).toBe(CARDS);
        expect(game.stock).toHaveLength(CARDS - DEAL_COUNTS.reduce((a, b) => a + b, 0));
        expect(game.tableau.map(pile => pile.down.length + pile.up.length)).toEqual(DEAL_COUNTS);
        expect(game.tableau.every(pile => pile.up.length === 1)).toBe(true);
        expect(game.sets).toEqual([]);
    });

    it('同じシードなら同じ配置、違うシードなら違う配置', () => {
        expect(createGame({ seed: 7, suits: 2 })).toEqual(createGame({ seed: 7, suits: 2 }));
        expect(createGame({ seed: 7, suits: 2 }).tableau).not.toEqual(createGame({ seed: 8, suits: 2 }).tableau);
    });

    it('マークの種類の数だけのマークを使い、どのマークも同じ枚数になる', () => {
        for (const suits of [1, 2, 4]) {
            const counts = new Array(4).fill(0);
            for (let card = 0; card < CARDS; card++) counts[suitOf(card, suits)]++;
            const used = counts.filter(n => n > 0);
            expect(used).toHaveLength(suits);
            expect(new Set(used).size).toBe(1);
            // どのマークも、A から K が同じ枚数ずつ
            const ranks = new Array(13).fill(0);
            for (let card = 0; card < CARDS; card++) ranks[rankOf(card)]++;
            expect(new Set(ranks)).toEqual(new Set([8]));
        }
    });

    it('マークの種類の数は、1・2・4 にそろえる', () => {
        expect(normalizeSuits(2)).toBe(2);
        expect(normalizeSuits('4')).toBe(4);
        expect(normalizeSuits(3)).toBe(1);
        expect(normalizeSuits(undefined)).toBe(1);
    });
});

describe('重ねる・まとめて動かす', () => {
    it('数字が1つ小さい札は、マークを問わず重ねられる。まとめて動かせるのは、同じマークで続いた札だけ', () => {
        expect(stacksOn(c('H6'), c('S7'))).toBe(true);
        expect(follows(makeGame({}), c('H6'), c('S7'))).toBe(false);
        expect(follows(makeGame({}), c('S6'), c('S7'))).toBe(true);
        expect(stacksOn(c('S5'), c('S7'))).toBe(false);
        expect(stacksOn(c('SK'), c('SA'))).toBe(false);
    });

    it('列の上の、同じマークで続いている枚数だけ、まとめて動かせる', () => {
        const game = makeGame({ tableau: [['HA', 'SK SQ H9 S8 S7'], ['', 'S9']] });
        expect(runLength(game, 0)).toBe(2);
        expect(cardsAt(game, 0, 2)).toEqual([c('S8'), c('S7')]);
        expect(cardsAt(game, 0, 3)).toBeNull();
        expect(moveError(game, { from: 0, to: 1, count: 2 })).toBeNull();
        expect(moveError(game, { from: 0, to: 1, count: 3 })).toMatch('同じマーク');
    });

    it('動かすと、元の列の伏せた札が表になる', () => {
        const game = makeGame({ tableau: [['HA', 'S7'], ['', 'H8']] });
        const result = applyCommand(game, { type: 'move', from: 0, to: 1, count: 1 });
        expect(result.ok).toBe(true);
        expect(result.events.map(e => e.type)).toEqual(['move', 'flip']);
        expect(game.tableau[0]).toEqual({ down: [], up: [c('HA')] });
        expect(game.tableau[1].up).toEqual([c('H8'), c('S7')]);
        expect(game.commands).toEqual([{ type: 'move', from: 0, to: 1, count: 1 }]);
    });

    it('数字が合わない列・同じ列・範囲外には動かせない', () => {
        const game = makeGame({ tableau: [['', 'S5'], ['', 'H9']] });
        expect(moveError(game, { from: 0, to: 1, count: 1 })).toMatch('1つ大きい');
        expect(moveError(game, { from: 0, to: 0, count: 1 })).toMatch('同じ列');
        expect(moveError(game, { from: 0, to: 12, count: 1 })).toMatch('場所');
        expect(applyCommand(game, { type: 'move', from: 0, to: 1, count: 1 }).ok).toBe(false);
        expect(game.commands).toEqual([]);
    });

    it('空いた列には、どの札でも、続いた札ごと置ける', () => {
        const game = makeGame({ tableau: [['', 'S9 S8 S7'], ['', 'H3']] });
        expect(moveError(game, { from: 0, to: 2, count: 3 })).toBeNull();
        expect(moveError(game, { from: 1, to: 2, count: 1 })).toBeNull();
    });
});

describe('山札', () => {
    it('10枚を、各列に1枚ずつ配る', () => {
        const game = createGame({ seed: 3, suits: 1 });
        const top = game.stock.slice(-PILES);
        const before = game.tableau.map(pile => pile.up.length);
        const result = applyCommand(game, { type: 'deal' });
        expect(result.ok).toBe(true);
        expect(result.events[0]).toEqual({ type: 'deal', cards: top.slice().reverse() });
        expect(game.stock).toHaveLength(40);
        game.tableau.forEach((pile, i) => expect(pile.up.length).toBe(before[i] + 1));
        expect(game.commands).toEqual([{ type: 'deal' }]);
    });

    it('空いた列があるときは配れない。山札が空でも配れない', () => {
        const game = makeGame({ stock: 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ', tableau: [['', "'D3 'D2"], ['', 'H8'], ['', 'H7'], ['', 'H6'], ['', 'H5'], ['', 'H4'], ['', 'H3'], ['', 'H2'], ['', 'HA'], []] });
        expect(dealError(game)).toMatch('空いた列');
        expect(canDeal(game)).toBe(false);
        expect(applyCommand(game, { type: 'deal' }).ok).toBe(false);
        expect(dealError(makeGame({ tableau: [['', 'H9']] }))).toMatch('山札がありません');
    });

    it('場の札が列の数より少なく、列を埋められないときだけは、空いた列があっても配れる', () => {
        const game = makeGame({ stock: 'S2 S3 S4 S5 S6 S7 S8 S9 ST SJ', tableau: [['', 'H9'], ['', 'H8']] });
        expect(canDeal(game)).toBe(true);
    });
});

describe('組を取り除く・上がり', () => {
    it('同じマークの K から A がそろうと取り除かれ、下の伏せた札が表になる', () => {
        const game = makeGame({ tableau: [['HQ', suitRun('S').replace(/ SA$/, '')], ['', 'SA']] });
        const result = applyCommand(game, { type: 'move', from: 1, to: 0, count: 1 });
        expect(result.ok).toBe(true);
        expect(result.events.map(e => e.type)).toEqual(['move', 'set', 'flip']);
        expect(game.sets).toHaveLength(1);
        expect(game.sets[0]).toHaveLength(13);
        expect(game.tableau[0]).toEqual({ down: [], up: [c('HQ')] });
        expect(game.won).toBe(false);
    });

    it('違うマークが混ざった K から A は、取り除かれない', () => {
        const game = makeGame({ tableau: [['', suitRun('S').replace('SJ', 'HJ').replace(/ SA$/, '')], ['', 'SA']] });
        applyCommand(game, { type: 'move', from: 1, to: 0, count: 1 });
        expect(game.sets).toHaveLength(0);
        expect(game.tableau[0].up).toHaveLength(13);
    });

    it('山札を配って、そろった組が取り除かれることもある', () => {
        // 配ると、一番上の SA が列 0 に載る（列 0 は K から 2 まで）
        const game = makeGame({
            stock: "'C2 'C3 'C4 'C5 'C6 'C7 'C8 'C9 'CT SA",
            tableau: [['', suitRun('S').replace(/ SA$/, '')], ...["'HK", "'HQ", "'HJ", "'HT", "'H9", "'H8", "'H7", "'H6", "'H5"].map(card => ['', card])]
        });
        const result = applyCommand(game, { type: 'deal' });
        expect(result.ok).toBe(true);
        expect(result.events.some(e => e.type === 'set')).toBe(true);
        expect(game.sets).toHaveLength(1);
        expect(game.tableau[0].up).toEqual([]);
    });

    it('8組を取り除くと上がり。上がったあとは動かせない', () => {
        const game = makeGame({ sets: SETS - 1, tableau: [['', suitRun('S').replace(/ SA$/, '')], ['', 'SA']] });
        const result = applyCommand(game, { type: 'move', from: 1, to: 0, count: 1 });
        expect(result.events.map(e => e.type)).toContain('win');
        expect(game.won).toBe(true);
        expect(legalCommands(game)).toEqual([]);
        expect(applyCommand(game, { type: 'deal' }).ok).toBe(false);
    });
});

describe('元に戻す・操作の一覧・押したときの行き先・点', () => {
    it('元に戻すと、最後の操作を除いた局面になる。何手でも戻せる', () => {
        let game = createGame({ seed: 11, suits: 1 });
        const first = cloneGame(game);
        applyCommand(game, { type: 'deal' });
        const second = cloneGame(game);
        const move = legalCommands(game).find(command => command.type === 'move');
        applyCommand(game, move);
        game = undo(game);
        expect(game).toEqual(second);
        game = undo(game);
        expect(game).toEqual(first);
        expect(undo(game)).toBeNull();
    });

    it('操作の一覧は、どれも実際に打てる。配るも含む', () => {
        const game = createGame({ seed: 5, suits: 2 });
        const commands = legalCommands(game);
        expect(commands.length).toBeGreaterThan(0);
        for (const command of commands) expect(applyCommand(cloneGame(game), command).ok).toBe(true);
    });

    it('札を押すと、同じマークの札の上を先に選ぶ', () => {
        const game = makeGame({ tableau: [['', 'S7'], ['', 'H8'], ['', 'S8'], []] });
        expect(tapCommand(game, 0, 1)).toEqual({ type: 'move', from: 0, to: 2, count: 1 });
        // 続きをそっくり空いた列へ移すだけの手は選ばない
        const lone = makeGame({ tableau: [['', 'S7 S6'], ['', 'D3']] });
        expect(tapCommand(lone, 0, 2)).toBeNull();
        // 動かせない札は null
        expect(tapCommand(makeGame({ tableau: [['', 'H7 S6']] }), 0, 2)).toBeNull();
    });

    it('点は500点から、1手ごとに1点減り、1組取り除くごとに100点増える', () => {
        expect(scoreOf({})).toBe(500);
        expect(scoreOf({ moves: 100, undos: 10 })).toBe(390);
        expect(scoreOf({ moves: 100, undos: 10, sets: 8 })).toBe(1190);
        expect(scoreOf({ moves: 9999 })).toBe(0);
    });
});
