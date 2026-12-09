import { describe, it, expect } from 'vitest';
import {
    COLS, ROWS, KIND_COUNT, KIND_STAR, SPECIAL, MODES, MODE_IDS, POINTS, createGame, applyCommand, findGroups, isLegalSwap, legalMoves, hasMove,
    reshuffleIfStuck, normalizeMode, normalizeSeed, seedFromText, movesLeft, isCleared, adjacent
} from '../public/js/game.js';
import { customGame, playRandomly } from './helpers.js';

const [A, B, C, D, E, F] = [0, 1, 2, 3, 4, 5];

describe('並びの検出', () => {
    it('横に3つ並んだところを見つける', () => {
        const groups = findGroups([A, A, A, B, C], 5, 1);
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({ kind: A, cells: [0, 1, 2], hLen: 3, vLen: 0 });
    });

    it('縦に3つ並んだところを見つける', () => {
        const groups = findGroups([B, A, B, A, B, C], 2, 3);
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({ kind: B, cells: [0, 2, 4], hLen: 0, vLen: 3 });
    });

    it('2つでは並びにならない', () => {
        expect(findGroups([A, A, B, B, C, C], 3, 2)).toEqual([]);
    });

    it('縦と横が交わる並び（L字）は、1つの組になる', () => {
        const groups = findGroups([A, B, C, A, D, E, A, A, A], 3, 3);
        expect(groups).toHaveLength(1);
        expect(groups[0]).toMatchObject({ cells: [0, 3, 6, 7, 8], hLen: 3, vLen: 3 });
    });

    it('離れた同じ種類の並びは、別の組になる', () => {
        const groups = findGroups([A, A, A, B, A, A, A], 7, 1);
        expect(groups).toHaveLength(2);
    });

    it('金平糖は、並びに数えない', () => {
        expect(findGroups([KIND_STAR, KIND_STAR, KIND_STAR], 3, 1)).toEqual([]);
    });
});

describe('入れ替え', () => {
    it('並ぶ入れ替えだけができる', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        expect(isLegalSwap(game, 2, 3)).toBe(true);
        expect(isLegalSwap(game, 0, 1)).toBe(false);
        expect(applyCommand(game, { type: 'swap', a: 0, b: 1 })).toMatchObject({ ok: false });
        expect(game.moves).toBe(0);
        expect(game.commands).toEqual([]);
    });

    it('隣り合っていないマスは入れ替えられない', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        expect(adjacent(0, 7, 5)).toBe(false);
        expect(isLegalSwap(game, 2, 4)).toBe(false);
        expect(isLegalSwap(game, 2, 99)).toBe(false);
        expect(isLegalSwap(game, 2.5, 3)).toBe(false);
    });

    it('3つ並べると消えて、1つ10点', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        const { ok, events } = applyCommand(game, { type: 'swap', a: 2, b: 3 });
        expect(ok).toBe(true);
        expect(events.map(e => e.type).slice(0, 3)).toEqual(['swap', 'clear', 'fall']);
        const clear = events.find(e => e.type === 'clear');
        expect(clear.cells).toEqual([0, 1, 2]);
        expect(clear.points).toBe(3 * POINTS.piece);
        expect(clear.spawns).toEqual([]);
        expect(game.score).toBeGreaterThanOrEqual(30);
        expect(game.moves).toBe(1);
    });

    it('消えたあとは、上の和菓子が落ちて、盤が埋まる', () => {
        const game = customGame([[A, A, B, A, C], [C, D, E, B, D]]);
        const { events } = applyCommand(game, { type: 'swap', a: 2, b: 3 });
        const fall = events.find(e => e.type === 'fall');
        expect(fall.fresh.length).toBeGreaterThanOrEqual(3);
        expect(game.tiles.every(kind => kind >= 0 && kind < KIND_COUNT)).toBe(true);
        expect(findGroups(game.tiles, game.cols, game.rows)).toEqual([]);
    });

    it('落ちるとき、上の和菓子が、消えた段の分だけ下へ動く', () => {
        const game = customGame([[D, E, F], [C, D, E], [F, C, A], [A, A, B]]);
        const { events } = applyCommand(game, { type: 'swap', a: 8, b: 11 });
        const fall = events.find(e => e.type === 'fall');
        expect(fall.moves).toHaveLength(9);
        for (const { from, to } of fall.moves) expect(to).toBe(from + 3);
        expect(fall.fresh.map(f => f.to)).toEqual([0, 1, 2]);
    });
});

describe('特別な和菓子', () => {
    it('4つ並べると、ラインができる（横なら横のライン）。消すのは3つで、できた分はおまけ', () => {
        const game = customGame([[A, A, B, A, D], [E, B, A, C, E]]);
        const { events } = applyCommand(game, { type: 'swap', a: 2, b: 7 });
        const clear = events.find(e => e.type === 'clear');
        expect(clear.spawns).toEqual([{ cell: 2, special: SPECIAL.ROW, kind: A }]);
        expect(clear.cells).toEqual([0, 1, 3]);
        expect(clear.points).toBe(3 * POINTS.piece + POINTS.special);
        expect(clear.specials[2]).toBe(SPECIAL.ROW);
    });

    it('縦に4つ並べると、縦のラインができる', () => {
        const game = customGame([[A, B], [A, C], [B, A], [A, D], [C, E]]);
        const { events } = applyCommand(game, { type: 'swap', a: 4, b: 5 });
        expect(events.find(e => e.type === 'clear').spawns[0]).toMatchObject({ special: SPECIAL.COL, kind: A });
    });

    it('L字に並べると、花火ができる', () => {
        const game = customGame([[A, C, D, B], [A, D, B, C], [A, A, B, D], [C, B, A, E]]);
        const { events } = applyCommand(game, { type: 'swap', a: 10, b: 14 });
        const clear = events.find(e => e.type === 'clear');
        expect(clear.spawns).toEqual([{ cell: 10, special: SPECIAL.BOMB, kind: A }]);
        expect(clear.cells).toHaveLength(4);
    });

    it('5つ並べると、金平糖ができる（種類を持たない）', () => {
        const game = customGame([[A, A, B, A, A], [C, D, A, C, D]]);
        const { events } = applyCommand(game, { type: 'swap', a: 2, b: 7 });
        const clear = events.find(e => e.type === 'clear');
        expect(clear.spawns).toEqual([{ cell: 2, special: SPECIAL.STAR, kind: KIND_STAR }]);
        expect(clear.tiles[2]).toBe(KIND_STAR);
    });

    it('並べて消すとき、ラインが働いて、その行がまるごと消える', () => {
        const game = customGame([[C, D, A, E, F], [A, A, B, C, D], [B, E, F, C, D]], { specials: { 5: SPECIAL.ROW } });
        const { events } = applyCommand(game, { type: 'swap', a: 2, b: 7 });
        const clear = events.find(e => e.type === 'clear');
        expect(clear.cells).toEqual([5, 6, 7, 8, 9]);
        expect(clear.points).toBe(5 * POINTS.piece);
    });

    it('縦のラインは、その列がまるごと消える', () => {
        const game = customGame([[C, B, D], [A, A, E], [F, D, A], [B, F, C], [D, C, F]], { specials: { 4: SPECIAL.COL } });
        const { events } = applyCommand(game, { type: 'swap', a: 5, b: 8 });
        expect(events.find(e => e.type === 'clear').cells).toEqual([1, 3, 4, 5, 7, 10, 13]);
    });

    it('花火が働くと、まわりの 3×3 が消える', () => {
        const game = customGame([[C, D, E, F, C], [D, A, A, B, E], [E, F, B, A, D], [A, C, A, D, F], [F, E, D, C, B]], { specials: { 6: SPECIAL.BOMB } });
        const { events } = applyCommand(game, { type: 'swap', a: 8, b: 13 });
        expect(events.find(e => e.type === 'clear').cells).toEqual([0, 1, 2, 5, 6, 7, 8, 10, 11, 12]);
    });

    it('金平糖は、どの和菓子とも入れ替えられ、相手と同じ種類を盤から全部消す', () => {
        const game = customGame([[B, A, B, C], [D, KIND_STAR, E, A], [C, A, B, E]], { specials: { 5: SPECIAL.STAR } });
        expect(isLegalSwap(game, 5, 1)).toBe(true);
        const { events } = applyCommand(game, { type: 'swap', a: 5, b: 1 });
        // 入れ替えたあと、A は 5・7・9 に、金平糖は 1 にある
        expect(events.find(e => e.type === 'clear').cells).toEqual([1, 5, 7, 9]);
    });

    it('金平糖どうしを入れ替えると、盤が全部消える', () => {
        const game = customGame([[A, B, C], [D, E, F], [B, C, D]], { specials: { 0: SPECIAL.STAR, 1: SPECIAL.STAR } });
        game.tiles[0] = KIND_STAR;
        game.tiles[1] = KIND_STAR;
        const { events } = applyCommand(game, { type: 'swap', a: 0, b: 1 });
        expect(events.find(e => e.type === 'clear').cells).toHaveLength(9);
    });

    it('連鎖のたびに、点は連鎖の回数ぶん増える', () => {
        let chained = 0;
        for (let seed = 1; seed <= 30; seed++) {
            const game = createGame({ seed, mode: 'relax' });
            for (let i = 0; i < 15; i++) {
                const { events } = applyCommand(game, { type: 'swap', ...legalMoves(game)[0] });
                for (const clear of events.filter(e => e.type === 'clear')) {
                    expect(clear.points).toBe((clear.cells.length * POINTS.piece + clear.spawns.length * POINTS.special) * clear.chain);
                    if (clear.chain > 1) chained++;
                }
            }
        }
        expect(chained).toBeGreaterThan(0);
    });
});

describe('盤とモード', () => {
    it('はじめの盤は、並びがなく、動かせる手がある', () => {
        for (let seed = 1; seed <= 100; seed++) {
            const game = createGame({ seed });
            expect(game.tiles).toHaveLength(COLS * ROWS);
            expect(game.tiles.every(kind => kind >= 0 && kind < KIND_COUNT)).toBe(true);
            expect(findGroups(game.tiles, COLS, ROWS)).toEqual([]);
            expect(hasMove(game)).toBe(true);
        }
    });

    it('同じシードからは、同じ盤になる', () => {
        expect(createGame({ seed: 9 }).tiles).toEqual(createGame({ seed: 9 }).tiles);
        expect(createGame({ seed: 9 }).tiles).not.toEqual(createGame({ seed: 10 }).tiles);
    });

    it('どんな手を打っても、並びが残らず、動かせる手がある（終わるまで）', () => {
        for (const mode of MODE_IDS) {
            for (let seed = 1; seed <= 12; seed++) {
                const game = createGame({ seed, mode });
                for (let i = 0; i < 25 && !game.over; i++) {
                    const before = game.score;
                    expect(applyCommand(game, { type: 'swap', ...legalMoves(game)[(i * 7 + seed) % legalMoves(game).length] }).ok).toBe(true);
                    expect(findGroups(game.tiles, COLS, ROWS)).toEqual([]);
                    expect(game.tiles.every(kind => kind >= 0 && kind <= KIND_STAR)).toBe(true);
                    expect(game.score).toBeGreaterThan(before);
                    if (!game.over) expect(hasMove(game)).toBe(true);
                }
            }
        }
    });

    it('手数制限：決まった手数で終わり、目標点で達成かどうかが決まる', () => {
        const spec = MODES.moves;
        const game = createGame({ seed: 4, mode: 'moves' });
        expect(game.movesLimit).toBe(spec.moves);
        expect(game.target).toBe(spec.target);
        expect(movesLeft(game)).toBe(spec.moves);
        for (let i = 0; i < spec.moves; i++) {
            expect(game.over).toBe(false);
            applyCommand(game, { type: 'swap', ...legalMoves(game)[0] });
        }
        expect(game.over).toBe(true);
        expect(movesLeft(game)).toBe(0);
        expect(isCleared(game)).toBe(game.score >= spec.target);
        expect(applyCommand(game, { type: 'swap', ...(legalMoves(game)[0] ?? { a: 0, b: 1 }) }).ok).toBe(false);
    });

    it('手数制限は、手数と目標点を決めて始められる', () => {
        const game = createGame({ seed: 4, mode: 'moves', movesLimit: 2, target: 50 });
        applyCommand(game, { type: 'swap', ...legalMoves(game)[0] });
        applyCommand(game, { type: 'swap', ...legalMoves(game)[0] });
        expect(game.over).toBe(true);
        expect(isCleared(game)).toBe(game.score >= 50);
    });

    it('時間制限・ゆっくりは手数で終わらず、end の操作で終わる', () => {
        for (const mode of ['time', 'relax']) {
            const game = playRandomly(5, 30, mode);
            expect(game.over).toBe(false);
            expect(game.movesLimit).toBeNull();
            expect(game.target).toBeNull();
            expect(applyCommand(game, { type: 'end' }).ok).toBe(true);
            expect(game.over).toBe(true);
            expect(applyCommand(game, { type: 'end' }).ok).toBe(false);
        }
    });

    it('知らない操作は受けない', () => {
        const game = createGame({ seed: 1 });
        expect(applyCommand(game, { type: 'jump' })).toMatchObject({ ok: false });
        expect(applyCommand(game, null)).toMatchObject({ ok: false });
    });

    it('動かせる手がなくなったら、自動でならべ直す（種類の数は変わらない）', () => {
        // どこを入れ替えても3つ並ばない盤
        const dead = createGame({ seed: 8 });
        dead.tiles = dead.tiles.map((_, i) => ((i % COLS) + 2 * Math.floor(i / COLS)) % 6);
        expect(hasMove(dead)).toBe(false);
        const counts = (tiles) => tiles.reduce((m, k) => (m[k]++, m), new Array(7).fill(0));
        const before = counts(dead.tiles);
        const events = [];
        expect(reshuffleIfStuck(dead, events)).toBe(true);
        expect(events.map(e => e.type)).toEqual(['reshuffle']);
        expect(hasMove(dead)).toBe(true);
        expect(findGroups(dead.tiles, COLS, ROWS)).toEqual([]);
        expect(counts(dead.tiles)).toEqual(before);
        expect(dead.reshuffles).toBe(1);
        // 動かせる手があるときは、並べ直さない
        expect(reshuffleIfStuck(createGame({ seed: 8 }), [])).toBe(false);
    });

    it('モードとシードの正規化', () => {
        expect(MODE_IDS).toEqual(['moves', 'time', 'relax']);
        expect(normalizeMode('time')).toBe('time');
        expect(normalizeMode('hard')).toBe('moves');
        expect(normalizeSeed('12')).toBe(12);
        expect(normalizeSeed(-1)).toBeNull();
        expect(normalizeSeed(1.5)).toBeNull();
        expect(seedFromText('a')).toBe(seedFromText('a'));
        expect(seedFromText('a')).not.toBe(seedFromText('b'));
    });
});
