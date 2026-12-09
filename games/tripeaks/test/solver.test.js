import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, replay } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_TRIES } from '../public/js/solver.js';
import { bottomRow } from './helpers.js';

// 手順を、ルール（game.js）に通して上がることを確かめる
function play(game, commands) {
    for (const command of commands) expect(applyCommand(game, command).ok).toBe(true);
    return game;
}

describe('ソルバー', () => {
    it('上がれる局面では、上がりまでの手順を返す', () => {
        const game = bottomRow('H6 D7 C8', { foundation: 'S5' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(play(game, result.commands).won).toBe(true);
    });

    it('山札をめくらないと上がれない局面は、めくる手を含む手順を返す', () => {
        const game = bottomRow('H6', { foundation: 'S9', stock: 'D2 C5' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(result.commands).toEqual([{ type: 'draw' }, { type: 'take', index: 18 }]);
        expect(play(game, result.commands).won).toBe(true);
    });

    it('A と K のつながりも使って上がる', () => {
        const game = bottomRow('HA HK DQ', { foundation: 'S2' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(play(game, result.commands).won).toBe(true);
    });

    it('上がれない局面は、調べ尽くして「上がれない」と答える', () => {
        const result = solve(bottomRow('H2 H9', { foundation: 'S7', stock: 'D3' }));
        expect(result.status).toBe('unsolvable');
        expect(result.commands).toEqual([]);
    });

    it('上限の局面数までに決まらなければ「決まらない」と答える', () => {
        const result = solve(createGame({ seed: 1 }), { maxNodes: 1 });
        expect(result.status).toBe('unknown');
        expect(result.nodes).toBe(1);
    });

    it('上がっている局面は、手順なしで上がれる', () => {
        const game = bottomRow('H6', { foundation: 'S5' });
        applyCommand(game, { type: 'take', index: 18 });
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('同じ局面は、いつも同じ答え（時間や乱数に左右されない）', () => {
        const game = createGame({ seed: mixSeed(9, 3) });
        expect(solve(game, { maxNodes: 5000 })).toEqual(solve(game, { maxNodes: 5000 }));
    });

    it('配りから解かせた手順は、本当に上がりまで届く', () => {
        let solved = 0;
        for (let i = 0; i < 12; i++) {
            const seed = mixSeed(20261210, i);
            const result = solve(createGame({ seed }), { maxNodes: 50000 });
            if (result.status !== 'solved') continue;
            solved++;
            const game = play(createGame({ seed }), result.commands);
            expect(game.won).toBe(true);
            expect(replay({ seed, commands: game.commands })).toEqual(game);
        }
        expect(solved).toBeGreaterThan(5);
    });
});

describe('解ける配置を選ぶ', () => {
    it('選んだ配置は、上限までに手順が見つかる', () => {
        const seed = pickSolvableSeed(12345);
        expect(solve(createGame({ seed }), { maxNodes: 20000 }).status).toBe('solved');
        expect(pickSolvableSeed(12345)).toBe(seed);
    });

    it('候補を1つずつ返し、上がれる候補で止まる', () => {
        const list = [...solvableCandidates(777)];
        expect(list.length).toBeGreaterThan(0);
        expect(list.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
        expect(list.at(-1).solved).toBe(true);
    });

    it('最初に調べる手は、取れる札があれば取る手', () => {
        expect(firstChoice(bottomRow('H6', { foundation: 'S5', stock: 'D2' }))).toEqual({ type: 'take', index: 18 });
        expect(firstChoice(bottomRow('H9', { foundation: 'S5', stock: 'D2' }))).toEqual({ type: 'draw' });
        expect(firstChoice(bottomRow('H9', { foundation: 'S5' }))).toBe(null);
    });
});
