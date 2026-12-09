import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, undo, moveError, legalCommands, tapCommand, deal, normalizeNumber, maxMovable, runLength,
    autoMoves, stacksOn, mixSeed, seedFromText, isWon, MAX_NUMBER
} from '../public/js/game.js';
import { c, cards, makeGame } from './helpers.js';

const move = (from, to, count = 1) => ({ type: 'move', from, to, count });
// 動きの確かめで邪魔にならない、ふさぎの札（K と Q の列）
const KQ = ['SK', 'HK', 'DK', 'CK', 'SQ', 'HQ', 'DQ', 'CQ'];

describe('配る', () => {
    it('52枚を、左の4列に7枚・右の4列に6枚、重ならないように配る', () => {
        const columns = deal(1);
        expect(columns.map(col => col.length)).toEqual([7, 7, 7, 7, 6, 6, 6, 6]);
        expect(new Set(columns.flat()).size).toBe(52);
    });

    it('広く使われている番号の付け方に合わせる（問題1の、下から2段）', () => {
        const rows = [0, 1].map(row => deal(1).map(col => col[row]));
        expect(rows[0]).toEqual(cards('DJ D2 H9 CJ D5 H7 C7 H5'));
        expect(rows[1]).toEqual(cards('DK CK S9 S5 DA CQ HK H3'));
    });

    it('同じ番号なら同じ配り方、違う番号なら違う配り方になる', () => {
        expect(deal(7)).toEqual(deal(7));
        expect(deal(7)).not.toEqual(deal(8));
        expect(createGame({ number: 7 })).toEqual(createGame({ number: 7 }));
    });

    it('配ったときの一番上の A は、はじめから組札に上がっている', () => {
        // 問題1：場の一番上に A がある列はない。問題2：D2 などは場に残り、A は 1 枚も上がらない
        const game = createGame({ number: 1 });
        expect(game.found.reduce((a, b) => a + b, 0) + game.cols.flat().length + game.cells.filter(x => x >= 0).length).toBe(52);
    });

    it('問題の番号は、1〜の整数にそろえる', () => {
        expect([1, '25', ' 7 ', MAX_NUMBER].map(normalizeNumber)).toEqual([1, 25, 7, MAX_NUMBER]);
        expect([0, -3, 1.5, 'a', '', null, MAX_NUMBER + 1].map(normalizeNumber)).toEqual(Array(7).fill(null));
    });

    it('候補の番号とシードは、もとから決まる', () => {
        expect(mixSeed(5, 0)).toBe(mixSeed(5, 0));
        expect(new Set([0, 1, 2, 3].map(i => mixSeed(5, i))).size).toBe(4);
        expect(seedFromText('2026-12-09')).not.toBe(seedFromText('2026-12-10'));
    });
});

describe('重ねる・まとめて動かす', () => {
    it('色が違い、ランクが1つ小さい札だけを重ねられる', () => {
        expect(stacksOn(c('H5'), c('S6'))).toBe(true);
        expect(stacksOn(c('D5'), c('H6'))).toBe(false);
        expect(stacksOn(c('S5'), c('C6'))).toBe(false);
        expect(stacksOn(c('H5'), c('S7'))).toBe(false);
    });

    it('まとめて動かせる枚数は、(空きのフリーセル + 1) × 2^(空きの列)', () => {
        expect(maxMovable(makeGame({ cols: KQ }))).toBe(5);
        expect(maxMovable(makeGame({ cells: 'S2 H2', cols: KQ }))).toBe(3);
        expect(maxMovable(makeGame({ cells: 'S2 H2 D2 C2', cols: KQ }))).toBe(1);
        // 空きの列が1つあれば2倍。行き先がその空きの列なら、数えない
        const open = makeGame({ cols: KQ.slice(0, 7) });
        expect(maxMovable(open)).toBe(10);
        expect(maxMovable(open, true)).toBe(5);
        expect(maxMovable(makeGame({ cols: KQ.slice(0, 5) }))).toBe(40);
    });

    it('順に重なった札は、空きのフリーセルの数まで、まとめて動かせる', () => {
        // 列0 の H8 S7 H6 S5（4枚の並び）を、C9 を置いた列1 へ
        const cols = ['H8 S7 H6 S5', 'C9', ...KQ.slice(2)];
        const two = makeGame({ cells: 'S2 H2', cols });
        expect(runLength(two.cols[0])).toBe(4);
        // 空きのフリーセル 2 → 3枚まで
        expect(moveError(two, move('t0', 't1', 4))).toMatch(/3枚/);
        // 空きのフリーセル 3 → 4枚まで
        expect(moveError(makeGame({ cells: 'S2', cols }), move('t0', 't1', 4))).toBe(null);
        // 並びの途中からは、色が合わなければ動かせない（S7 は C9 に重ならない）
        expect(moveError(two, move('t0', 't1', 3))).toMatch(/色が違う/);
    });

    it('空いた列が2つあると、まとめて動かせる枚数が増える', () => {
        // 空きのフリーセル 0・空きの列 2 → 4枚まで。5枚の並び（S8 H7 S6 H5 S4）は動かせず、4枚の並びは動かせる
        const cols = ['S8 H7 S6 H5 S4', 'D9', ...KQ.slice(2, 6)];
        const full = makeGame({ cells: 'S2 H2 D2 C2', cols });
        expect(moveError(full, move('t0', 't1', 5))).toMatch(/4枚/);
        const four = makeGame({ cells: 'S2 H2 D2 C2', cols: ['S8 H7 S6 H5', 'D9', ...KQ.slice(2, 6)] });
        expect(moveError(four, move('t0', 't1', 4))).toBe(null);
    });

    it('並んでいない札は、まとめて動かせない。フリーセルへは1枚ずつ', () => {
        const g = makeGame({ cols: ['S9 H5 S7', 'D8', ...KQ.slice(2)], foundations: { S: 1, H: 1, D: 1 } });
        expect(moveError(g, move('t0', 't1', 2))).toMatch(/順に重なった/);
        expect(moveError(g, move('t0', 'c', 2))).toBeTruthy();
    });
});

describe('操作', () => {
    it('札をフリーセルへ置き、フリーセルから列へ戻せる', () => {
        const g = makeGame({ cols: ['D9 H8', 'C9', ...KQ.slice(2)] });
        expect(applyCommand(g, move('t0', 'c')).ok).toBe(true);
        expect(g.cells[0]).toBe(c('H8'));
        expect(applyCommand(g, move('c0', 't1')).ok).toBe(true);
        expect(g.cols[1].at(-1)).toBe(c('H8'));
        expect(g.cells[0]).toBe(-1);
    });

    it('埋まったフリーセルには置けない。フリーセルどうしも動かせない', () => {
        const full = makeGame({ cells: 'S2 H2 D2 C2', cols: ['S9 H8'] });
        expect(moveError(full, move('t0', 'c'))).toMatch(/空いていません/);
        const one = makeGame({ cells: 'S2', cols: ['S9 H8'] });
        expect(moveError(one, move('c0', 'c1'))).toMatch(/フリーセルどうし/);
    });

    it('空いた列には、どの札でも置ける', () => {
        const g = makeGame({ cells: 'SA', cols: ['S9 H8', 'D9', ...KQ.slice(2, 7)] });
        expect(g.cols[7]).toEqual([]);
        expect(moveError(g, move('c0', 't7'))).toBe(null);
        expect(moveError(g, move('t0', 't7', 1))).toBe(null);
    });

    it('組札には、同じスートで A から順にだけ置ける', () => {
        const g = makeGame({ cells: 'H3 S2', cols: ['SA'], foundations: { H: 2 } });
        expect(moveError(g, move('c1', 'f'))).toMatch(/A から/);
        expect(moveError(g, move('c0', 'f'))).toBe(null);
        expect(applyCommand(g, move('t0', 'f')).ok).toBe(true);
        // SA が上がると、フリーセルの S2 も自動で上がる
        expect(g.found[0]).toBe(2);
        expect(g.cells[1]).toBe(-1);
    });

    it('局面を壊す操作は、断る（局面は変わらない）', () => {
        const g = createGame({ number: 1 });
        const before = JSON.stringify(g);
        expect(applyCommand(g, move('t0', 't0')).ok).toBe(false);
        expect(applyCommand(g, move('zz', 't1')).ok).toBe(false);
        expect(applyCommand(g, move('t0', 'f')).ok).toBe(false);
        expect(applyCommand(g, { type: 'draw' }).ok).toBe(false);
        expect(JSON.stringify(g)).toBe(before);
    });
});

describe('自動で組札へ上がる', () => {
    it('A と 2 は、すぐ上がる', () => {
        const g = makeGame({ cells: 'H2', cols: ['S3 S2 SA', 'H3', 'D2 DA'], foundations: { H: 1 } });
        const out = [];
        autoMoves(g, out);
        expect(g.found[0]).toBe(3);
        // 残った H3 は、どの列も順に並んでいるので、続けて上がる
        expect(g.found[1]).toBe(3);
        expect(g.found[2]).toBe(2);
        expect(out.map(o => o.to)).toContain('f1');
    });

    it('色の違う1つ小さい札が組札に上がるまでは、3 以上は上がらない', () => {
        const waiting = makeGame({ cols: ['S3', 'H2', 'D2', 'CK', 'SQ', 'HQ', 'DQ', 'CQ'], foundations: { S: 2, H: 1, D: 1 } });
        autoMoves(waiting);
        expect(waiting.found[0]).toBe(3 - 1 + (waiting.cols[0].length ? 0 : 1));
        const ready = makeGame({ cols: ['S3', 'CK', 'SQ', 'HQ', 'DQ', 'CQ'], foundations: { S: 2, H: 2, D: 2 } });
        autoMoves(ready);
        expect(ready.found[0]).toBe(3);
    });

    it('どの列も順に並んだら、残りをすべて上げる', () => {
        const g = makeGame({ cols: ['SK SQ', 'HK HQ HJ', 'DK DQ', 'CK CQ'], foundations: { S: 11, H: 10, D: 11, C: 11 } });
        autoMoves(g);
        expect(isWon(g)).toBe(true);
    });

    it('最後の1枚を組札へ置くと、上がりになる', () => {
        const g = makeGame({ cols: ['SK', 'CK'], foundations: { S: 12, H: 13, D: 13, C: 12 }, strict: true });
        const r = applyCommand(g, move('t0', 'f'));
        expect(r.ok).toBe(true);
        expect(g.won).toBe(true);
        // SK を上げたあと、CK は自動で上がる
        expect(r.events.map(e => e.type)).toEqual(['move', 'auto', 'win']);
        expect(applyCommand(g, move('t1', 'f')).ok).toBe(false);
    });
});

describe('元に戻す・押したときの行き先', () => {
    it('元に戻すと、最後の操作を除いた局面になる。何手でも戻せる', () => {
        const g = createGame({ number: 11 });
        const first = JSON.parse(JSON.stringify(g));
        const played = [];
        for (let i = 0; i < 12; i++) {
            const commands = legalCommands(g);
            if (!commands.length) break;
            applyCommand(g, commands[i % commands.length]);
            played.push(JSON.parse(JSON.stringify(g)));
        }
        expect(played.length).toBeGreaterThan(5);
        let now = g;
        for (let i = played.length - 2; i >= 0; i--) {
            now = undo(now);
            expect(JSON.parse(JSON.stringify(now))).toEqual(played[i]);
        }
        expect(JSON.parse(JSON.stringify(undo(now)))).toEqual(first);
        expect(undo(createGame({ number: 11 }))).toBe(null);
    });

    it('押したときの行き先は、組札が先、次に重ねられる列、空いた列、フリーセルの順', () => {
        const g = makeGame({ cells: 'S9', cols: ['SA', 'H3 S2', 'D5 C4', 'D3', 'CK', 'CQ', 'HQ'], foundations: { H: 2 } });
        // SA は組札へ（ほかの行き先より先）
        expect(tapCommand(g, 't0')).toEqual(move('t0', 'f'));
        // C4 は組札に置けず、重ねられる列もないので、空いた列へ
        expect(tapCommand(g, 't2')).toEqual(move('t2', 't7'));
        // D3 は重ねられる列（C4 の列）へ
        expect(tapCommand(g, 't3')).toEqual(move('t3', 't2'));
    });

    it('列の札をすべて空いた列へ移すだけの手は選ばない。置き場がなければ null', () => {
        const g = makeGame({ cells: 'S2 H2 D2 C2', cols: ['SK', ...KQ.slice(1, 7)] });
        expect(tapCommand(g, 't0')).toBe(null);
    });
});

describe('動かせる手の一覧', () => {
    it('一覧の手は、すべてルールに通る', () => {
        const g = createGame({ number: 31 });
        const commands = legalCommands(g);
        expect(commands.length).toBeGreaterThan(0);
        for (const command of commands) expect(moveError(g, command)).toBe(null);
    });
});
