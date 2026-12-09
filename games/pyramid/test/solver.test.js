import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, replay } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_TRIES } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

// 手順を、ルール（game.js）に通して上がることを確かめる
function play(game, commands) {
    for (const command of commands) expect(applyCommand(game, command).ok).toBe(true);
    return game;
}

// 5 の下に 8 を取ってから 10 で 3 を取る。10 は先にめくるので、1回めくり直さないと取れない
const recycleGame = (extra = {}) => makeGame({ pyramid: 'H3 D5', stock: 'C8 S9 ST', ...extra });

describe('ソルバー', () => {
    it('上がれる局面では、上がりまでの手順を返す', () => {
        const game = makeGame({ pyramid: 'SK D6 H7' });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(play(game, result.commands).won).toBe(true);
    });

    it('上がれない局面は、調べ尽くして「上がれない」と答える', () => {
        const result = solve(makeGame({ pyramid: 'S5 H5' }));
        expect(result.status).toBe('unsolvable');
        expect(result.commands).toEqual([]);
    });

    it('めくり直しが要る局面は、戻せる回数があれば上がれ、なければ上がれない', () => {
        const game = recycleGame({ redeals: 1 });
        const result = solve(game);
        expect(result.status).toBe('solved');
        expect(result.commands.filter(command => command.type === 'draw').length).toBeGreaterThan(3);
        expect(play(game, result.commands).won).toBe(true);
        expect(game.recycled).toBe(1);
        expect(solve(recycleGame({ redeals: 1, recycled: 1 })).status).not.toBe('solved');
    });

    it('上がっている局面は、手順なしで「上がれる」', () => {
        const game = makeGame({ pyramid: 'SK' });
        applyCommand(game, { type: 'remove', a: 'p0' });
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it.each([1, 2, 3, 0])('配ったばかりの配置を解かせると、手順で本当に上がる（%i）', (redeals) => {
        let solved = 0;
        for (let i = 0; i < 24; i++) {
            const seed = mixSeed(20261210, i);
            const result = solve(createGame({ seed, redeals }), { maxNodes: 60000 });
            if (result.status !== 'solved') continue;
            solved++;
            expect(play(createGame({ seed, redeals }), result.commands).won).toBe(true);
        }
        expect(solved).toBeGreaterThan(2);
    });

    it('途中の局面からも解ける（手順の途中まで進めた局面）', () => {
        const seed = pickSolvableSeed(31, 2);
        const first = solve(createGame({ seed, redeals: 2 }));
        const game = play(createGame({ seed, redeals: 2 }), first.commands.slice(0, 20));
        const rest = solve(game);
        expect(rest.status).toBe('solved');
        expect(play(game, rest.commands).won).toBe(true);
    });

    it('同じ局面は、いつも同じ答えになる（時間や乱数を使わない）', () => {
        const game = createGame({ seed: 77 });
        expect(solve(game, { maxNodes: 5000 })).toEqual(solve(game, { maxNodes: 5000 }));
    });

    it('調べる局面の上限で、打ち切る', () => {
        const result = solve(createGame({ seed: 4 }), { maxNodes: 3 });
        expect(['solved', 'unknown']).toContain(result.status);
        if (result.status === 'unknown') expect(result.nodes).toBe(3);
    });

    it('ソルバーが調べるのは、保存から戻した局面でも同じ（再現した局面）', () => {
        const seed = pickSolvableSeed(9, 3);
        const { commands } = solve(createGame({ seed, redeals: 3 }));
        const game = replay({ seed, redeals: 3, commands: commands.slice(0, 15) });
        expect(solve(game).status).toBe('solved');
    });
});

describe('解ける配置を選ぶ', () => {
    it('解ける配置が見つかるまで、候補を順に調べる', () => {
        const list = [...solvableCandidates(123, 2)];
        expect(list.length).toBeGreaterThan(0);
        expect(list.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
        expect(list.at(-1).solved).toBe(true);
        expect(list[0].seed).toBe(mixSeed(123, 0));
    });

    it('選ばれた配置は、上がれる。いつも同じ配置が選ばれる', () => {
        for (const redeals of [1, 2, 3, 0]) {
            const seed = pickSolvableSeed(555, redeals);
            expect(pickSolvableSeed(555, redeals)).toBe(seed);
            expect(solve(createGame({ seed, redeals })).status).toBe('solved');
        }
    });

    it('最初に調べる手を返す。上がっていれば null', () => {
        const command = firstChoice(createGame({ seed: 4 }));
        expect(command).toBeTruthy();
        const game = makeGame({ pyramid: 'SK' });
        applyCommand(game, { type: 'remove', a: 'p0' });
        expect(firstChoice(game)).toBeNull();
    });
});
