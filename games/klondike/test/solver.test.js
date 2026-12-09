import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed } from '../public/js/game.js';
import { solve, drawsTo, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_TRIES, _internals } from '../public/js/solver.js';
import { trapGame, stuckGame, c } from './helpers.js';

describe('ソルバー', () => {
    it.each([1, 3])('見つけた手順は、ルールに通して本当に上がる（%i枚めくり）', (draw) => {
        let solved = 0;
        for (let i = 0; i < 30; i++) {
            const game = createGame({ seed: mixSeed(777, i), draw });
            const result = solve(game, { maxNodes: 20000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        // 30配置のうち、半分より多くは解ける
        expect(solved).toBeGreaterThan(15);
    });

    it('同じ局面からは、いつも同じ答えを返す（時間ではなく、調べた数で打ち切る）', () => {
        const a = solve(createGame({ seed: 31, draw: 3 }), { maxNodes: 3000 });
        const b = solve(createGame({ seed: 31, draw: 3 }), { maxNodes: 3000 });
        expect(a).toEqual(b);
        expect(a.nodes).toBeLessThanOrEqual(3000);
    });

    it('局面を書き換えない', () => {
        const game = createGame({ seed: 31, draw: 1 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 2000 });
        expect(JSON.stringify(game)).toBe(before);
    });

    it('動かせる札がなければ、上がれないと答える', () => {
        expect(solve(stuckGame()).status).toBe('unsolvable');
    });

    it('上がれる局面と、1手で上がれなくなった局面を見分ける', () => {
        const game = trapGame();
        expect(solve(game).status).toBe('solved');
        applyCommand(game, { type: 'move', from: 'w', to: 't0', count: 1 });
        expect(solve(game).status).toBe('unsolvable');
    });

    it('上限が小さければ、決まらないと答える', () => {
        expect(solve(createGame({ seed: 31, draw: 1 }), { maxNodes: 1 }).status).toBe('unknown');
    });

    it('最初に調べる手は、ルールに通る', () => {
        const game = createGame({ seed: 12, draw: 3 });
        const command = firstChoice(game);
        expect(applyCommand(game, command).ok).toBe(true);
        expect(firstChoice(stuckGame())).toBe(null);
    });
});

describe('山札のめくり方', () => {
    it('めくる回数を数える（山札を戻す1回を含む）', () => {
        // 24枚・3枚めくり：めくった枚数 0 から 3 へは1回、6 へは2回
        expect(drawsTo(0, 3, 24, 3)).toBe(1);
        expect(drawsTo(0, 6, 24, 3)).toBe(2);
        expect(drawsTo(6, 6, 24, 3)).toBe(0);
        // 5枚目まで進んでいて3枚目を使う：終わりまで7回、戻すのに1回、3枚目まで1回
        expect(drawsTo(5, 3, 24, 3)).toBe(7 + 1 + 1);
        // 端数のある山札（23枚）の最後
        expect(drawsTo(21, 23, 23, 3)).toBe(1);
        expect(drawsTo(4, 2, 10, 1)).toBe(6 + 1 + 2);
    });

    it('3枚めくりで使える札は、3枚ごとの一番上と、最後の札', () => {
        const game = createGame({ seed: 4, draw: 3 });
        const state = _internals.fromGame(game);
        expect(_internals.reachable(state, 3)).toEqual([3, 6, 9, 12, 15, 18, 21, 24]);
        expect(_internals.reachable({ ...state, pos: 5 }, 3)).toEqual([5, 8, 11, 14, 17, 20, 23, 24, 3, 6, 9, 12, 15, 18, 21]);
        expect(_internals.reachable(state, 1)).toHaveLength(24);
    });

    it('山札の並びは、めくった札の下から上、続いて山札の上から', () => {
        const game = createGame({ seed: 4, draw: 3 });
        const order = game.stock.slice().reverse();
        applyCommand(game, { type: 'draw' });
        const state = _internals.fromGame(game);
        expect(state.talon).toEqual(order);
        expect(state.pos).toBe(3);
        expect(c('SA')).toBe(0);
    });
});

describe('解ける配置を選ぶ', () => {
    it.each([1, 3])('選んだ配置は解け、同じもとのシードからは同じ配置になる（%i枚めくり）', (draw) => {
        for (const base of [1, 2, 3]) {
            const seed = pickSolvableSeed(base, draw);
            expect(pickSolvableSeed(base, draw)).toBe(seed);
            expect(solve(createGame({ seed, draw })).status).toBe('solved');
        }
    });

    it('候補を順に調べ、解けた最初の候補で終わる', () => {
        const tries = [...solvableCandidates(8, 1)];
        expect(tries.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(tries.at(-1).solved).toBe(true);
        expect(tries.slice(0, -1).every(t => !t.solved)).toBe(true);
        expect(tries.map(t => t.seed)).toEqual(tries.map((_, i) => mixSeed(8, i)));
    });
});
