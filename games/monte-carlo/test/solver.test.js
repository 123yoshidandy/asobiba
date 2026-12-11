import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, replay } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_NODES } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

describe('ソルバー', () => {
    it('上がれる局面では、ルールに通すと本当に上がる手順を返す', () => {
        let solved = 0;
        for (let i = 0; i < 30; i++) {
            const game = createGame({ seed: mixSeed(20261211, i) });
            const result = solve(game);
            if (result.status !== 'solved') continue;
            solved++;
            expect(result.commands).toHaveLength(26);
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        expect(solved).toBeGreaterThan(15);
    });

    it('途中の局面からも、残りの手順を返す', () => {
        const start = createGame({ seed: mixSeed(1, 3) });
        const result = solve(start);
        expect(result.status).toBe('solved');
        const half = replay({ seed: start.seed, commands: result.commands.slice(0, 10) });
        const rest = solve(half);
        expect(rest.status).toBe('solved');
        expect(rest.commands).toHaveLength(16);
    });

    it('取れる組がなければ、上がれないと答える', () => {
        expect(solve(makeGame({ grid: 'S7 H8 D9', stock: 'C7 D7' })).status).toBe('unsolvable');
    });

    it('山札からの補充も見て、手順を探す', () => {
        // 7が3枚並ぶ。どの2枚を取っても、山札の C7 が補充されて、残った1枚と組になる
        const game = makeGame({ grid: 'S7 H7 D7', stock: 'C7' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
        expect(game.won).toBe(true);
    });

    it('打ち切りの局面数に届いたら、決まらないと答える。同じ入力には同じ答え', () => {
        const game = createGame({ seed: 1 });
        const a = solve(game, { maxNodes: 1 });
        expect(['unknown', 'solved']).toContain(a.status);
        expect(solve(game, { maxNodes: 5 })).toEqual(solve(game, { maxNodes: 5 }));
    });

    it('上がっていれば、何もせずに解けている', () => {
        expect(solve({ won: true })).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });
});

describe('解ける配置を選ぶ', () => {
    it('同じもとのシードからは、同じ配置が選ばれて、解ける', () => {
        for (let i = 0; i < 10; i++) {
            const base = mixSeed(99, i);
            const seed = pickSolvableSeed(base);
            expect(pickSolvableSeed(base)).toBe(seed);
            expect(solve(createGame({ seed }), { maxNodes: SELECT_MAX_NODES }).status).toBe('solved');
        }
    });

    it('候補は、解けたところで終わる', () => {
        const list = [...solvableCandidates(1234)];
        expect(list.at(-1).solved).toBe(true);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
    });

    it('ソルバーが最初に調べる手は、取れる手のどれか', () => {
        const game = createGame({ seed: mixSeed(1, 3) });
        const command = firstChoice(game);
        expect(applyCommand(game, command).ok).toBe(true);
        expect(firstChoice(makeGame({ grid: 'S7 H8' }))).toBeNull();
    });
});
