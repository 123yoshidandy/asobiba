import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, DEAL_MAX } from '../public/js/game.js';
import { solve, firstChoice, solvableCandidates } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

describe('ソルバー', () => {
    it('上がれる局面では、ルールに通すと本当に上がる手順を返す', () => {
        const game = makeGame('S5 S6 H6 H7 H8');
        const result = solve(game);
        expect(result.status).toBe('solved');
        for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
        expect(game.won).toBe(true);
    });

    it('どこかで詰まる局面は、調べ尽くして「上がれない」と答える', () => {
        // ♦3 は、同じ数字の ♥3 にしか重ねられず、それは行き止まり
        expect(solve(makeGame('S5 H6 D7 C8')).status).toBe('unsolvable');
        expect(solve(makeGame('S2 D9 C3')).status).toBe('unsolvable');
    });

    it('打ち切りまでに決まらなければ「決まらない」と答える', () => {
        expect(solve(createGame({ seed: mixSeed(3, 0) }), { maxNodes: 1 }).status).toBe('unknown');
    });

    it('同じ局面からは、いつも同じ手順を返す（時刻や乱数を使わない）', () => {
        const game = createGame({ seed: 4242 });
        expect(solve(game, { maxNodes: 50000 })).toEqual(solve(game, { maxNodes: 50000 }));
    });

    it('局面を書き換えない。上がったあとは「上がれる」（手順なし）', () => {
        const game = createGame({ seed: 11 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 2000 });
        expect(JSON.stringify(game)).toBe(before);
        expect(solve({ ...game, won: true })).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('最初に調べる手を返す。動かせる手がなければ null', () => {
        expect(firstChoice(makeGame('S5 S6 S7'))).toEqual({ type: 'move', from: 1, to: 0 });
        expect(firstChoice(makeGame('S5 H6 D7 C8'))).toBeNull();
    });

    it('多くの配置は、ふつうの上限で手順が見つかり、その手順で上がれる', () => {
        let solved = 0;
        for (let i = 0; i < 12; i++) {
            const game = createGame({ seed: mixSeed(2026, i) });
            const result = solve(game, { maxNodes: 100000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        expect(solved).toBeGreaterThanOrEqual(6);
    });
});

describe('解ける配置を選ぶ', () => {
    it('候補は、最初が指定の番号で、以降は 1〜上限の番号。解けるものが出たらそこで終わる', () => {
        const seen = [];
        for (const candidate of solvableCandidates(1234)) seen.push(candidate);
        expect(seen[0].seed).toBe(1234);
        expect(seen.every(c => Number.isInteger(c.seed) && c.seed >= 1 && c.seed <= DEAL_MAX)).toBe(true);
        expect(seen.slice(0, -1).every(c => !c.solved)).toBe(true);
        expect(seen[seen.length - 1].solved).toBe(true);
        // 選ばれた配置は、本当に解ける
        expect(solve(createGame({ seed: seen[seen.length - 1].seed }), { maxNodes: 20000 }).status).toBe('solved');
    });

    it('同じ番号からは、同じ候補が同じ順に出る', () => {
        expect([...solvableCandidates(777)]).toEqual([...solvableCandidates(777)]);
    });
});
