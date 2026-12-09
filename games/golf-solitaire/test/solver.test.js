import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, replay, remainingCount } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_TRIES } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

// 手順を、ルール（game.js）に通す
function play(game, commands) {
    for (const command of commands) expect(applyCommand(game, command).ok).toBe(true);
    return game;
}

describe('ソルバー', () => {
    it('上がれる局面では、上がりまでの手順を返す', () => {
        const game = makeGame({ columns: 'H6 | D7 | C8', waste: 'S5' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(play(game, result.commands).won).toBe(true);
    });

    it('列の奥の札は、手前を取ってから取る', () => {
        const game = makeGame({ columns: 'H7 H6', waste: 'S5' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(result.commands).toEqual([{ type: 'take', col: 0 }, { type: 'take', col: 0 }]);
    });

    it('山札をめくらないと上がれない局面は、めくる手を含む手順を返す', () => {
        const game = makeGame({ columns: 'H6', waste: 'S9', stock: 'D2 C5' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(result.commands).toEqual([{ type: 'draw' }, { type: 'take', col: 0 }]);
        expect(play(game, result.commands).won).toBe(true);
    });

    it('A と K のつながりは、設定を入れたときだけ使う', () => {
        const columns = 'HQ | HK | HA';
        expect(solve(makeGame({ columns, waste: 'S2' })).status).toBe('unsolvable');
        const wrapped = makeGame({ columns, waste: 'S2', wrap: true });
        const result = solve(wrapped);
        expect(result.status).toBe('solved');
        expect(play(wrapped, result.commands).won).toBe(true);
    });

    it('上がれない局面は、調べ尽くして「上がれない」と答え、いちばん減らせる手順を返す', () => {
        // 捨て札 7 から、H6 を取り、H5 も取れる。H9 は取れない
        const game = makeGame({ columns: 'H9 | H5 | H6', waste: 'S7', stock: 'D3' });
        const result = solve(game);
        expect(result.status).toBe('unsolvable');
        expect(result.commands).toEqual([]);
        expect(result.bestLeft).toBe(1);
        const after = play(game, result.bestCommands);
        expect(remainingCount(after)).toBe(1);
    });

    it('上限の局面数までに決まらなければ「決まらない」と答える', () => {
        const result = solve(createGame({ seed: 1 }), { maxNodes: 1 });
        expect(result.status).toBe('unknown');
        expect(result.nodes).toBe(1);
    });

    it('上がっている局面は、手順なしで上がれる', () => {
        const game = makeGame({ columns: 'H6', waste: 'S5' });
        applyCommand(game, { type: 'take', col: 0 });
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0, bestLeft: 0, bestCommands: [] });
    });

    it('同じ局面は、いつも同じ答え（時間や乱数に左右されない）', () => {
        const game = createGame({ seed: mixSeed(9, 3) });
        expect(solve(game, { maxNodes: 5000 })).toEqual(solve(game, { maxNodes: 5000 }));
    });

    it('配りから解かせた手順は、本当に上がりまで届く（A と K の設定ごと）', () => {
        for (const wrap of [false, true]) {
            let solved = 0;
            for (let i = 0; i < 12; i++) {
                const seed = mixSeed(20261210, i);
                const result = solve(createGame({ seed, wrap }), { maxNodes: 100000 });
                if (result.status !== 'solved') continue;
                solved++;
                const game = play(createGame({ seed, wrap }), result.commands);
                expect(game.won).toBe(true);
                expect(replay({ seed, wrap, commands: game.commands })).toEqual(game);
            }
            expect(solved).toBeGreaterThan(wrap ? 5 : 0);
        }
    });

    it('調べ尽くした「いちばん減らせる手順」は、本当にその枚数まで減る', () => {
        for (let i = 0; i < 6; i++) {
            const seed = mixSeed(77, i);
            const result = solve(createGame({ seed }));
            expect(result.status).not.toBe('unknown');
            const game = play(createGame({ seed }), result.bestCommands);
            expect(remainingCount(game)).toBe(result.bestLeft);
        }
    });
});

describe('解ける配置を選ぶ', () => {
    it('選んだ配置は、上限までに手順が見つかる', () => {
        const seed = pickSolvableSeed(12345);
        expect(solve(createGame({ seed }), { maxNodes: 100000 }).status).toBe('solved');
        expect(pickSolvableSeed(12345)).toBe(seed);
    });

    it('A と K をつなぐ設定でも、解ける配置を選ぶ', () => {
        const seed = pickSolvableSeed(999, { wrap: true });
        expect(solve(createGame({ seed, wrap: true }), { maxNodes: 100000 }).status).toBe('solved');
    });

    it('候補を1つずつ返し、上がれる候補で止まる', () => {
        const list = [...solvableCandidates(777)];
        expect(list.length).toBeGreaterThan(0);
        expect(list.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
        expect(list.at(-1).solved).toBe(true);
    });

    it('最初に調べる手は、取れる札があれば取る手', () => {
        expect(firstChoice(makeGame({ columns: 'H6', waste: 'S5', stock: 'D2' }))).toEqual({ type: 'take', col: 0 });
        expect(firstChoice(makeGame({ columns: 'H9', waste: 'S5', stock: 'D2' }))).toEqual({ type: 'draw' });
        expect(firstChoice(makeGame({ columns: 'H9', waste: 'S5' }))).toBe(null);
    });
});
