import { describe, it, expect } from 'vitest';
import { createGame, applyCommand, mixSeed } from '../public/js/game.js';
import { solve, solvableCandidates, pickSolvableSeed, firstChoice, SELECT_MAX_TRIES, _internals } from '../public/js/solver.js';
import { makeGame } from './helpers.js';

describe('ソルバー', () => {
    it('見つけた手順は、ルールに通して本当に上がる', () => {
        let solved = 0;
        for (let i = 0; i < 12; i++) {
            const game = createGame({ seed: mixSeed(777, i) });
            const result = solve(game, { maxNodes: 40000 });
            if (result.status !== 'solved') continue;
            solved++;
            for (const command of result.commands) expect(applyCommand(game, command).ok).toBe(true);
            expect(game.won).toBe(true);
        }
        // 12配置のうち、半分より多くは、4万局面までに解ける
        expect(solved).toBeGreaterThan(6);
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

    it('組札に置ける札は、見つけしだい置く（今の札も、控えの一番上も）', () => {
        const state = _internals.fromGame(makeGame({ stock: [9, 3, 2], waste: [[5]] }));
        const commands = [];
        _internals.flush(state, commands);
        // 2 → 組札0、続けて 3 → 組札0。次の 9 は置けないので、そこで止まる
        expect(commands).toEqual([{ type: 'move', from: 's', to: 'f0' }, { type: 'move', from: 's', to: 'f0' }]);
        expect(state.n).toBe(1);
    });

    it('上がれる局面と、上がれなくなった局面を見分ける', () => {
        // f0 が Q・K を待ち、控えが [K, Q]（Q が上）なら上がれる。[Q, K] なら、K が Q を塞いで上がれない
        const good = makeGame({ waste: [[13, 12]], found: [11, 13, 13, 13] });
        expect(solve(good).status).toBe('solved');
        const bad = makeGame({ waste: [[12, 13]], found: [11, 13, 13, 13] });
        expect(solve(bad)).toMatchObject({ status: 'unsolvable', commands: [] });
        // 控えを分ければ上がれる：山札の Q と K を別々の控えに置く
        const split = makeGame({ stock: [12, 13], found: [11, 13, 13, 13] });
        expect(solve(split).status).toBe('solved');
    });

    it('上がった局面は、すぐ solved', () => {
        const game = createGame({ seed: 1 });
        game.won = true;
        expect(solve(game)).toEqual({ status: 'solved', commands: [], nodes: 0 });
    });
});

describe('解ける配置を選ぶ', () => {
    it('候補を順に調べ、手順が見つかった最初の配置で止まる。同じ入力は同じ結果', () => {
        const list = [...solvableCandidates(4242)];
        expect(list.length).toBeLessThanOrEqual(SELECT_MAX_TRIES);
        expect(list.at(-1).solved).toBe(true);
        expect(list.slice(0, -1).every(candidate => !candidate.solved)).toBe(true);
        expect(pickSolvableSeed(4242)).toBe(list.at(-1).seed);
        expect(solve(createGame({ seed: list.at(-1).seed })).status).toBe('solved');
    });
});

describe('おすすめの最初の手と中身', () => {
    it('firstChoice は、組札に置ける手を先にすすめ、なければ控えへ置く手をすすめる', () => {
        expect(firstChoice(makeGame({ stock: [9, 2] }))).toEqual({ type: 'move', from: 's', to: 'f0' });
        const command = firstChoice(makeGame({ stock: [9] }));
        expect(command).toMatchObject({ type: 'move', from: 's' });
        expect(command.to).toMatch(/^w[0-3]$/);
        expect(firstChoice(makeGame({}))).toBeNull();
    });

    it('先に要る札を、後に要る札の上へ置く手を優先する', () => {
        // f0 は 2 を待つ。控え0 は 9（遠い）、控え1 は 3（近い）。今の札 3 は、9 の上が先、3 の上が後
        const game = makeGame({ stock: [3], waste: [[9], [4]] });
        const order = _internals.pileOrder(_internals.fromGame(game));
        expect(order[0]).toBe(0);
    });
});
