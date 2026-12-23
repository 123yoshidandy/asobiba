import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed, commandError } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, solvableSeed, firstChoice, pickLevelSeed, rateDeal, levelCandidates, DIFFICULTIES, normalizeDifficulty, SELECT_MAX_TRIES, _internals } from '../public/js/solver.js';
import { makeGame, at } from './helpers.js';

describe('ソルバー', () => {
    it('見つけた手順は、ルールに通して本当に上がる', () => {
        let solved = 0;
        for (let i = 0; i < 30; i++) {
            const game = createGame({ seed: mixSeed(777, i) });
            const result = solve(game, { maxNodes: 40000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        // 30配置のうち、半分より多くは解ける
        expect(solved).toBeGreaterThan(15);
    });

    it('取りきれない配置は、調べ尽くして「上がれない」と答える', () => {
        let unsolvable = 0;
        for (let i = 0; i < 30; i++) {
            const game = createGame({ seed: mixSeed(888, i) });
            const result = solve(game, { maxNodes: 300000 });
            expect(result.status).not.toBe('unknown');
            if (result.status === 'unsolvable') unsolvable++;
        }
        expect(unsolvable).toBeGreaterThan(0);
    });

    it('同じ局面からは、いつも同じ答えを返す（時間ではなく、調べた数で打ち切る）', () => {
        const a = solve(createGame({ seed: 31 }), { maxNodes: 30 });
        const b = solve(createGame({ seed: 31 }), { maxNodes: 30 });
        expect(a).toEqual(b);
        expect(a.nodes).toBeLessThanOrEqual(31);
    });

    it('局面を書き換えない', () => {
        const game = createGame({ seed: 31 });
        const before = JSON.stringify(game);
        solve(game, { maxNodes: 5000 });
        expect(JSON.stringify(game)).toBe(before);
    });

    it('上がっていれば、手順は空', () => {
        const game = createGame({ seed: 1 });
        game.won = true;
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });

    it('2枚だけ残った局面は、ペアを取って上がる', () => {
        const game = makeGame({ field: { [at(2, 2)]: 6, [at(2, 3)]: 6 } });
        expect(solve(game)).toMatchObject({ status: 'solved', commands: [{ type: 'pair', a: at(2, 2), b: at(2, 3) }] });
    });

    it('どうやっても取りきれない局面は、「上がれない」と答える', () => {
        // 同じ数字が1枚だけ残る（山札の 3 は置けても、場の 5 は取れない）
        const game = makeGame({ field: { [at(2, 2)]: 5, [at(2, 3)]: 6 }, stock: [3] });
        expect(solve(game).status).toBe('unsolvable');
    });

    it('今の札を置かないと取れない局面も解ける', () => {
        // 場の 7 は、空きに接さないと取れない。先に今の札（9）を置いて……ではなく、7 のペアを取るために山札の 7 を使う
        const game = makeGame({ field: { [at(2, 2)]: 7, [at(2, 3)]: 3, [at(2, 4)]: 3 }, stock: [7] });
        const result = solve(game);
        expect(result.status).toBe('solved');
        const sim = structuredClone(game);
        for (const command of result.commands) expect(commandError(sim, command)).toBeNull(), applyCommand(sim, command);
        expect(sim.won).toBe(true);
    });
});

describe('解ける配置を選ぶ', () => {
    it('選ばれた配置は、本当に解ける', () => {
        for (const base of [1, 2, 3, 4, 5]) {
            const seed = pickSolvableSeed(base);
            expect(solve(createGame({ seed })).status).toBe('solved');
        }
    });

    it('同じもとからは、同じ配置が選ばれる', () => {
        expect(pickSolvableSeed(20261209)).toBe(pickSolvableSeed(20261209));
    });

    it('候補は、解けた最初のところで終わる。上限の数を超えない', () => {
        const list = [...solvableCandidates(77)];
        expect(list.length).toBeGreaterThan(0);
        expect(list.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
    });
});

describe('難しさ', () => {
    it('選んだ配置は取りきれて、読みなしの打ち手の上がり回数が、難しさの幅に入る', () => {
        for (const level of DIFFICULTIES) {
            for (const base of [1, 2, 3]) {
                const seed = pickLevelSeed(base, level.id);
                expect(pickLevelSeed(base, level.id)).toBe(seed);
                expect(rateDeal(seed, level).fits).toBe(true);
                expect(solve(createGame({ seed })).status).toBe('solved');
            }
        }
    });

    it('上限まで合う配置がなければ、難しさを問わない解ける配置にする', () => {
        const list = [...levelCandidates(5, 'hard', { maxTries: 0 })];
        expect(list).toEqual([{ seed: pickSolvableSeed(5), solved: true }]);
    });

    it('知らない難しさは、ふつうにする', () => {
        expect(normalizeDifficulty(undefined)).toBe('normal');
        expect(normalizeDifficulty('hard')).toBe('hard');
    });
});

describe('ソルバーの部品', () => {
    it('firstChoice は、できる手のうち最初に調べる手を返す', () => {
        const game = createGame({ seed: 12 });
        const choice = firstChoice(game);
        expect(choice).not.toBeNull();
        expect(commandError(game, choice)).toBeNull();
    });

    it('今の札を置く場所は、となりの札を邪魔しない所が先', () => {
        // (2,2) だけが札に囲まれた空き、(0,0) はまわりが空き。囲まれた空きに置くと、となりの札が取れなくなる
        const game = makeGame({ field: { [at(2, 1)]: 1, [at(2, 3)]: 2, [at(1, 2)]: 3, [at(3, 2)]: 4 }, stock: [9] });
        const order = _internals.placeOrder(_internals.fromGame(game));
        expect(order.indexOf(at(0, 0))).toBeLessThan(order.indexOf(at(2, 2)));
    });

    it('solvableSeed：同じシードなら同じ配置になり、必ず取りきれる', () => {
        for (let base = 0; base < 20; base++) {
            const seed = solvableSeed(base);
            expect(solvableSeed(base)).toBe(seed);
            expect(seed).toBe(pickSolvableSeed(base));
            expect(solve(createGame({ seed })).status).toBe('solved');
        }
    });
});
