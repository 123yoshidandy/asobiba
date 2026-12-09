import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cloneGame, undo, moveError, legalCommands, tapCommand, canAutoComplete, autoCompleteCommands,
    stacksOn, mixSeed, seedFromText, normalizeDraw, PILES
} from '../public/js/game.js';
import { solve } from '../public/js/solver.js';
import { c, makeGame, trapGame, stuckGame } from './helpers.js';

const move = (from, to, count = 1) => ({ type: 'move', from, to, count });
const draw = { type: 'draw' };

describe('配る', () => {
    it('52枚を、列に 1〜7 枚（一番上だけ表）と山札24枚に分ける', () => {
        const game = createGame({ seed: 1, draw: 1 });
        game.tableau.forEach((pile, i) => {
            expect(pile.down).toHaveLength(i);
            expect(pile.up).toHaveLength(1);
        });
        expect(game.stock).toHaveLength(24);
        expect(game.waste).toHaveLength(0);
        const all = [...game.stock, ...game.tableau.flatMap(pile => [...pile.down, ...pile.up])];
        expect(new Set(all).size).toBe(52);
    });

    it('同じシードなら同じ配置、違うシードなら違う配置になる', () => {
        expect(createGame({ seed: 7 })).toEqual(createGame({ seed: 7 }));
        expect(createGame({ seed: 7 }).stock).not.toEqual(createGame({ seed: 8 }).stock);
    });

    it('めくる枚数は 1 か 3 にそろえる', () => {
        expect([1, 3, '3', 2, undefined].map(normalizeDraw)).toEqual([1, 3, 3, 1, 1]);
    });

    it('候補のシードは、もとのシードと番号から決まる', () => {
        expect(mixSeed(5, 0)).toBe(mixSeed(5, 0));
        expect(new Set([0, 1, 2, 3].map(i => mixSeed(5, i))).size).toBe(4);
        expect(seedFromText('2026-12-09')).not.toBe(seedFromText('2026-12-10'));
    });
});

describe('山札', () => {
    it('1枚めくりは、1枚ずつめくる', () => {
        const game = createGame({ seed: 3, draw: 1 });
        const top = game.stock[game.stock.length - 1];
        expect(applyCommand(game, draw).ok).toBe(true);
        expect(game.waste).toEqual([top]);
        expect(game.stock).toHaveLength(23);
    });

    it('3枚めくりは、3枚ずつめくり、3枚目が一番上になる', () => {
        const game = createGame({ seed: 3, draw: 3 });
        const three = game.stock.slice(-3).reverse();
        applyCommand(game, draw);
        expect(game.waste).toEqual(three);
        expect(game.stock).toHaveLength(21);
    });

    it('山札がなくなったら、めくった札を同じ順のまま山札に戻す', () => {
        const game = createGame({ seed: 3, draw: 3 });
        const order = game.stock.slice();
        for (let i = 0; i < 8; i++) applyCommand(game, draw);
        expect(game.stock).toHaveLength(0);
        const result = applyCommand(game, draw);
        expect(result.events).toEqual([{ type: 'recycle' }]);
        expect(game.stock).toEqual(order);
        expect(game.waste).toHaveLength(0);
    });

    it('山札もめくった札もなければ、めくれない', () => {
        const game = stuckGame();
        expect(applyCommand(game, draw).ok).toBe(false);
    });
});

describe('場の列', () => {
    it('色が違って、数字が1つ小さい札だけ重ねられる', () => {
        expect(stacksOn(c('H7'), c('S8'))).toBe(true);
        expect(stacksOn(c('C7'), c('S8'))).toBe(false);
        expect(stacksOn(c('H6'), c('S8'))).toBe(false);
        expect(stacksOn(c('H9'), c('S8'))).toBe(false);
    });

    it('表の札を途中からまとめて動かし、伏せた札を表にする', () => {
        const game = makeGame({
            stock: 'SA S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SQ SK HA H2 H3 H4 H5 H6 H7 H8 HJ HQ HK DA D2 D3 D4 D5 D6 D8 D9 DT DJ DQ DK CA C2 C3 C4 C5 C6 C7 CT CJ CQ CK',
            tableau: [['C8', 'C9 D7'], ['', 'HT'], ['', 'H9']]
        });
        expect(moveError(game, move('t0', 't1', 1))).toBeTruthy();
        const result = applyCommand(game, move('t0', 't1', 2));
        expect(result.ok).toBe(true);
        expect(game.tableau[1].up).toEqual([c('HT'), c('C9'), c('D7')]);
        expect(game.tableau[0]).toEqual({ down: [], up: [c('C8')] });
        expect(result.events.map(event => event.type)).toEqual(['move', 'flip']);
    });

    it('空いた列には K（と、K から続く札）だけ置ける', () => {
        const game = makeGame({
            stock: 'SA S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SK HA H2 H3 H4 H5 H6 H7 H8 H9 HT HJ HQ DA D2 D3 D4 D5 D6 D7 D8 D9 DT DJ DQ DK CA C2 C3 C4 C5 C6 C7 C8 C9 CT CJ CQ CK',
            tableau: [['', 'HK SQ']]
        });
        expect(moveError(game, move('t0', 't1', 1))).toBe('空いた列には K だけ置けます');
        expect(applyCommand(game, move('t0', 't1', 2)).ok).toBe(true);
        expect(game.tableau[1].up).toEqual([c('HK'), c('SQ')]);
    });
});

describe('組札', () => {
    it('スートごとに A から順に置く。組札から場へ戻すこともできる', () => {
        const game = trapGame();
        expect(moveError(game, move('w', 'f'))).toBe('組札は A から順に置きます');
        expect(applyCommand(game, move('t0', 'f')).ok).toBe(true);
        expect(game.foundations[0]).toBe(5);
        expect(game.tableau[0].up).toEqual([c('HA')]);
        // 組札の 5♠ は、赤の 6 がないので戻せない。組札どうしも動かせない
        expect(moveError(game, move('f0', 't1'))).toBeTruthy();
        expect(moveError(game, move('f0', 'f'))).toBe('組札どうしは動かせません');
    });

    it('違うスートの組札を指定したら置けない', () => {
        const game = trapGame();
        expect(moveError(game, move('t0', 'f1'))).toBe('スートが違います');
        expect(moveError(game, move('t0', 'f0'))).toBe(null);
    });

    it('52枚すべてを組札に置いたら上がり', () => {
        const game = trapGame();
        const { status, commands } = solve(game);
        expect(status).toBe('solved');
        let last;
        for (const command of commands) last = applyCommand(game, command);
        expect(game.won).toBe(true);
        expect(last.events.at(-1)).toEqual({ type: 'win' });
        expect(applyCommand(game, draw).ok).toBe(false);
        expect(legalCommands(game)).toEqual([]);
    });
});

describe('操作', () => {
    it('できる操作の一覧は、どれも通る', () => {
        const game = createGame({ seed: 11, draw: 3 });
        for (let i = 0; i < 5; i++) applyCommand(game, draw);
        const commands = legalCommands(game);
        expect(commands.length).toBeGreaterThan(0);
        for (const command of commands) expect(applyCommand(cloneGame(game), command).ok).toBe(true);
    });

    it('正しくない操作は、局面を変えない', () => {
        const game = createGame({ seed: 11, draw: 1 });
        const before = cloneGame(game);
        expect(applyCommand(game, move('w', 't0')).ok).toBe(false);
        expect(applyCommand(game, move('t0', 't0')).ok).toBe(false);
        expect(applyCommand(game, move('t0', 'x9')).ok).toBe(false);
        expect(applyCommand(game, { type: 'jump' }).ok).toBe(false);
        expect(applyCommand(game, move('t6', 't0', 5)).ok).toBe(false);
        expect(game).toEqual(before);
    });

    it('元に戻すと、1手前の局面になる（何手でも）', () => {
        const game = createGame({ seed: 5, draw: 3 });
        const start = cloneGame(game);
        applyCommand(game, draw);
        const afterOne = cloneGame(game);
        applyCommand(game, draw);
        const back = undo(game);
        expect(back).toEqual(afterOne);
        expect(undo(back)).toEqual(start);
        expect(undo(start)).toBe(null);
    });

    it('札を押したときは、組札を先に、次に札のある列を選ぶ', () => {
        const game = trapGame();
        expect(tapCommand(game, 't0', 1)).toEqual(move('t0', 'f'));
        expect(tapCommand(game, 'w', 1)).toEqual(move('w', 't0'));
        expect(tapCommand(game, 't1', 1)).toBe(null);
    });

    it('列の一番下の K を、空いた列へ移すだけの手は選ばない', () => {
        const game = makeGame({
            stock: 'SA S2 S3 S4 S5 S6 S7 S8 S9 ST SJ SQ SK HA H2 H3 H4 H5 H6 H7 H8 H9 HT HJ HQ DA D2 D3 D4 D5 D6 D7 D8 D9 DT DJ DQ CA C2 C3 C4 C5 C6 C7 C8 C9 CT CJ CQ',
            tableau: [['', 'HK'], ['CK', 'DK']]
        });
        expect(tapCommand(game, 't0', 1)).toBe(null);
        expect(tapCommand(game, 't1', 1)).toEqual(move('t1', 't2'));
    });
});

describe('自動で上がる', () => {
    it('伏せた札があるうちは出ない', () => {
        expect(canAutoComplete(createGame({ seed: 1 }))).toBe(false);
        expect(autoCompleteCommands(createGame({ seed: 1 }))).toEqual([]);
    });

    it.each([1, 3])('伏せた札がなくなったら、残りを組札まで運ぶ（%i枚めくり）', (drawCount) => {
        // 解ける配置を、伏せた札がなくなるところまでソルバーの手順で進める
        let game;
        let commands;
        for (let i = 0; ; i++) {
            game = createGame({ seed: mixSeed(99, i), draw: drawCount });
            const result = solve(game);
            if (result.status !== 'solved') continue;
            commands = result.commands;
            break;
        }
        for (const command of commands) {
            if (canAutoComplete(game)) break;
            applyCommand(game, command);
        }
        expect(canAutoComplete(game)).toBe(true);
        const before = cloneGame(game);
        const rest = autoCompleteCommands(game);
        expect(game).toEqual(before);
        for (const command of rest) expect(applyCommand(game, command).ok).toBe(true);
        if (drawCount === 1) expect(game.won).toBe(true);
        else expect(rest.length === 0 || rest.at(-1).type === 'move').toBe(true);
    });

    it('列の数は7', () => {
        expect(PILES).toBe(7);
    });
});
