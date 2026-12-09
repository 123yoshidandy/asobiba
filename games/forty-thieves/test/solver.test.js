import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, legalCommands, mixSeed } from '../public/js/game.js';
import { solve, firstChoice, solvableCandidates, pickSolvableSeed } from '../public/js/solver.js';
import { makeGame, foundRun } from './helpers.js';

describe('ソルバー', () => {
    it('見つけた手順は、ルールに通して本当に上がる', () => {
        let solved = 0;
        for (let i = 0; i < 12; i++) {
            const game = createGame({ seed: mixSeed(777, i) });
            const result = solve(game, { maxNodes: 12000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        // 解ける配置は少ないが、12配置のうち、1つは見つかる
        expect(solved).toBeGreaterThan(0);
    });

    it('同じ局面からは、いつも同じ答えを返す（時間ではなく、調べた数で打ち切る）', () => {
        const a = solve(createGame({ seed: 31 }), { maxNodes: 3000 });
        const b = solve(createGame({ seed: 31 }), { maxNodes: 3000 });
        expect(a).toEqual(b);
        expect(a.nodes).toBeLessThanOrEqual(3001);
    });

    it('局面を書き換えない', () => {
        const game = createGame({ seed: 31 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 2000 });
        expect(JSON.stringify(game)).toBe(before);
    });

    it('あと1手で上がれる局面は、その1手を返す', () => {
        const found = Array.from({ length: 8 }, (_, f) => foundRun(f, f === 7 ? 12 : 13));
        const game = makeGame({ found, tableau: ["'CK"] });
        expect(solve(game)).toMatchObject({ status: 'solved', commands: [{ type: 'found', from: 0 }] });
    });

    it('山札をめくって初めて見える札も、使って解く', () => {
        // 山札の一番上が ♠2。場の ♠A と合わせて、2枚を積んで終わる（あとは組札がそろっている）
        const found = Array.from({ length: 8 }, (_, f) => (f === 0 ? '' : foundRun(f, f === 7 ? 13 : 13)));
        const rest = foundRun(0, 13).split(' ');
        const game = makeGame({ found, tableau: [rest[0]], stock: rest.slice(2).reverse().join(' ') + ' ' + rest[1] });
        const result = solve(game, { maxNodes: 5000 });
        expect(result.status).toBe('solved');
        const replayGame = makeGame({ found, tableau: [rest[0]], stock: rest.slice(2).reverse().join(' ') + ' ' + rest[1] });
        for (const command of result.commands) expect(applyCommand(replayGame, command).ok).toBe(true);
        expect(replayGame.won).toBe(true);
    });

    it('上がっている局面は、手順なしで解けている', () => {
        expect(solve({ ...createGame({ seed: 1 }), won: true })).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('調べる手は、実際に打てる手', () => {
        const game = createGame({ seed: 9 });
        const choice = firstChoice(game);
        expect(choice).not.toBeNull();
        expect(JSON.stringify(legalCommands(game))).toContain(JSON.stringify(choice));
    });

    it('解ける配置を、順に調べて見つける', () => {
        const options = { tries: 40, maxNodes: 12000 };
        const candidates = [...solvableCandidates(2026, options)];
        expect(candidates.length).toBeGreaterThan(0);
        expect(candidates.at(-1).solved).toBe(true);
        const seed = pickSolvableSeed(2026, options);
        expect(solve(createGame({ seed }), { maxNodes: 12000 }).status).toBe('solved');
        expect(pickSolvableSeed(2026, options)).toBe(seed);
    });
});
