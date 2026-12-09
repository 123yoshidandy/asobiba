import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, mixSeed } from '../public/js/game.js';
import { solve, firstChoice, orderedMoves, solvableCandidates, pickSolvableSeed } from '../public/js/solver.js';
import { makeGame, suitRun } from './helpers.js';

describe('ソルバー', () => {
    it.each([1, 2])('見つけた手順は、ルールに通して本当に上がる（%i種類）', (suits) => {
        let solved = 0;
        for (let i = 0; i < 8; i++) {
            const game = createGame({ seed: mixSeed(777, i), suits });
            const result = solve(game, { maxNodes: 30000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        // マーク1種類は、ほとんどの配置が解ける。2種類は、解けるものがある
        expect(solved).toBeGreaterThan(suits === 1 ? 4 : 0);
    });

    it('同じ局面からは、いつも同じ答えを返す（時間ではなく、調べた数で打ち切る）', () => {
        const a = solve(createGame({ seed: 31, suits: 2 }), { maxNodes: 3000 });
        const b = solve(createGame({ seed: 31, suits: 2 }), { maxNodes: 3000 });
        expect(a).toEqual(b);
        expect(a.nodes).toBeLessThanOrEqual(3001);
    });

    it('局面を書き換えない', () => {
        const game = createGame({ seed: 31, suits: 1 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 2000 });
        expect(JSON.stringify(game)).toBe(before);
    });

    it('あと1手で上がれる局面は、その1手を返す', () => {
        const game = makeGame({ sets: 7, tableau: [['', suitRun('S').replace(/ SA$/, '')], ['', 'SA']] });
        expect(solve(game)).toMatchObject({ status: 'solved', commands: [{ type: 'move', from: 1, to: 0, count: 1 }] });
    });

    it('上がっている局面は、手順なしで解けている', () => {
        expect(solve({ ...createGame({ seed: 1, suits: 1 }), won: true })).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('調べる手は、どれも実際に打てる手', () => {
        const game = createGame({ seed: 9, suits: 2 });
        const legal = JSON.stringify(legalCommands(game));
        const choice = firstChoice(game);
        expect(choice).not.toBeNull();
        expect(legal).toContain(JSON.stringify(choice));
        expect(orderedMoves).toBeTypeOf('function');
    });

    it('上がれる配置を、順に調べて見つける', () => {
        const candidates = [...solvableCandidates(2026, 1, { tries: 6, maxNodes: 20000 })];
        expect(candidates.length).toBeGreaterThan(0);
        expect(candidates.at(-1).solved || candidates.length === 6).toBe(true);
        const seed = pickSolvableSeed(2026, 1, { tries: 6, maxNodes: 20000 });
        expect(solve(createGame({ seed, suits: 1 }), { maxNodes: 20000 }).status).toBe('solved');
        expect(pickSolvableSeed(2026, 1, { tries: 6, maxNodes: 20000 })).toBe(seed);
    });
});
