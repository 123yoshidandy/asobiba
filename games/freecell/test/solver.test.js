import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, replay, MAX_NUMBER } from '../public/js/game.js';
import { solve, firstChoice, movesOf, solvableCandidates, candidateNumber } from '../public/js/solver.js';
import { makeGame, stuckGame } from './helpers.js';

describe('ソルバー', () => {
    it('見つけた手順は、ルールに通して本当に上がる', () => {
        let solved = 0;
        for (let number = 1; number <= 30; number++) {
            const result = solve(createGame({ number }));
            if (result.status !== 'solved') continue;
            solved++;
            expect(replay({ number, commands: result.commands }).won).toBe(true);
        }
        expect(solved).toBeGreaterThan(25);
    });

    it('同じ局面からは、いつも同じ答えを返す（時間ではなく、調べた数で打ち切る）', () => {
        const a = solve(createGame({ number: 31 }), { maxNodes: 300 });
        const b = solve(createGame({ number: 31 }), { maxNodes: 300 });
        expect(a).toEqual(b);
        expect(a.nodes).toBeLessThanOrEqual(300);
    });

    it('局面を書き換えない', () => {
        const game = createGame({ number: 31 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 200 });
        expect(JSON.stringify(game)).toBe(before);
    });

    it('動かせる札がなければ、上がれないと答える', () => {
        const game = stuckGame();
        expect(movesOf(game)).toEqual([]);
        expect(solve(game).status).toBe('unsolvable');
        expect(firstChoice(game)).toBe(null);
    });

    it('上限が小さければ、決まらないと答える', () => {
        expect(solve(createGame({ number: 31 }), { maxNodes: 1 }).status).toBe('unknown');
    });

    it('もう上がっている局面は、手順なしで解ける', () => {
        const game = makeGame({ foundations: { S: 13, H: 13, D: 13, C: 13 }, strict: true });
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('最後の1手で上がる局面は、その1手を返す', () => {
        const game = makeGame({ cols: ['CQ SK', 'CK'], foundations: { S: 12, H: 13, D: 13, C: 11 }, strict: true });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(result.commands.length).toBeLessThanOrEqual(2);
    });

    it('手の一覧は、ルールに通る', () => {
        const game = createGame({ number: 12 });
        const moves = movesOf(game);
        expect(moves.length).toBeGreaterThan(0);
        const command = firstChoice(game);
        expect(applyCommand(game, command).ok).toBe(true);
    });
});

describe('解ける問題を選ぶ', () => {
    it('候補の番号は、もとのシードと順番から決まり、1〜の範囲に入る', () => {
        expect(candidateNumber(5, 0)).toBe(candidateNumber(5, 0));
        expect(candidateNumber(5, 0)).not.toBe(candidateNumber(5, 1));
        for (let i = 0; i < 50; i++) {
            const n = candidateNumber(123456 + i, i);
            expect(Number.isInteger(n) && n >= 1 && n <= MAX_NUMBER).toBe(true);
        }
    });

    it('候補は解けたところで止まり、その番号は本当に解ける', () => {
        const list = [...solvableCandidates(99)];
        expect(list.length).toBeGreaterThan(0);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
        const last = list.at(-1);
        expect(last.solved).toBe(true);
        expect(solve(createGame({ number: last.number })).status).toBe('solved');
        expect([...solvableCandidates(99)]).toEqual(list);
    });
});
