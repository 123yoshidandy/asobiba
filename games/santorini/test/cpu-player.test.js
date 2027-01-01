import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuTurn, runCpuStep, PROFILES, evaluate, enumerateTurns, normalizeLevel, NODE_LIMIT, TIME_LIMIT_MS } from '../public/js/cpu-player.js';
import { cellOf, stepKey, GODS } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const C = (x, y) => cellOf(x, y);
const cpuGame = (n, seed, gods = null) => new Game(Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed, gods });
// 置き終えた盤を作る
function placed(game, workers, heights = {}) {
    const s = game.state;
    s.phase = 'turn';
    s.current = 0;
    s.workers = workers.map(list => list.map(([x, y]) => C(x, y)));
    Object.entries(heights).forEach(([c, h]) => { s.height[Number(c)] = h; });
    game.cachedSteps = null;
    return game;
}

describe('CPU', () => {
    it('プロメテウス：どの強さも、建てた職人が動けなくなる建て方は選ばない', () => {
        for (const profile of ['easy', 'random', 'normal', 'strong']) {
            for (let seed = 1; seed <= 40; seed++) {
                // (0,0) の職人の行き先は (0,1) だけ
                const game = placed(cpuGame(2, seed, ['prometheus', 'pan']), [[[0, 0], [4, 4]], [[1, 0], [1, 1]]]);
                const plan = chooseCpuTurn(game, 0, PROFILES[profile], { nodeLimit: 300 });
                expect(stepKey(plan[0])).not.toBe(stepKey({ type: 'build', by: C(0, 0), at: C(0, 1) }));
            }
        }
    });

    it('2人でも3人でも、神があってもなくても、最後まで進む', () => {
        for (const [profiles, gods, games] of [[['normal', 'easy'], null, 4], [['easy', 'easy'], 'all', 10], [['normal', 'easy', 'easy'], null, 3], [['strong', 'easy'], null, 3]]) {
            const r = runMatches({ games, profiles, gods });
            expect(r.long + r.stuck).toBe(0);
        }
    });

    it('神ごとに、CPU が力を使っても最後まで進む', () => {
        for (const god of GODS) {
            const r = runMatches({ games: 2, profiles: ['easy', 'easy'], gods: [god, 'random'], seedBase: 40 });
            expect(r.long + r.stuck).toBe(0);
        }
    });

    it('選ぶ操作の列は、すべて通る', () => {
        const game = cpuGame(2, 11, ['demeter', 'artemis']);
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const seat = game.current;
            const plan = chooseCpuTurn(game, seat, PROFILES[i % 2 ? 'easy' : 'normal']);
            expect(plan.length).toBeGreaterThan(0);
            for (const step of plan) {
                if (game.current !== seat) break;
                const keys = game.legalSteps().map(stepKey);
                expect(keys).toContain(stepKey(step));
                expect(game.applyCommand(seat, step)).toBe(true);
            }
        }
    });

    it('すぐ勝てる手は見逃さない（ふつう・つよい）', () => {
        for (const level of ['normal', 'strong']) {
            for (let seed = 1; seed <= 5; seed++) {
                const game = placed(cpuGame(2, seed), [[[0, 0], [4, 4]], [[2, 4], [4, 0]]], { [C(0, 0)]: 2, [C(1, 1)]: 3 });
                const plan = chooseCpuTurn(game, 0, PROFILES[level]);
                expect(plan[0]).toEqual({ type: 'move', from: C(0, 0), to: C(1, 1) });
            }
        }
    });

    it('相手が次に勝てるなら、ふつうはふさぐ', () => {
        for (let seed = 1; seed <= 5; seed++) {
            const game = placed(cpuGame(2, seed), [[[0, 4], [4, 4]], [[2, 2], [4, 0]]], { [C(2, 2)]: 2, [C(3, 2)]: 3 });
            game.applyCommand(0, chooseCpuTurn(game, 0, PROFILES.normal)[0]);
            const plan = chooseCpuTurn(game, 0, PROFILES.normal);
            plan.forEach(step => game.applyCommand(0, step));
            // (3,2) にドームを建てたか、職人で立ちふさいだ
            const s = game.state;
            expect(s.dome[C(3, 2)] || s.workers[0].includes(C(3, 2))).toBe(true);
        }
    });

    it('同じ結果になる操作の列は1つにまとめる', () => {
        const game = placed(cpuGame(2, 3), [[[0, 0], [4, 4]], [[2, 2], [4, 0]]]);
        const turns = enumerateTurns(game.state);
        const keys = new Set(turns.map(t => JSON.stringify([t.state.workers, t.state.height, t.state.dome])));
        expect(keys.size).toBe(turns.length);
    });

    it('値打ちは、次に動く人の脅し（2段にいて隣に3段）を大きく見る', () => {
        const game = placed(cpuGame(2, 3), [[[0, 0], [4, 4]], [[2, 2], [4, 0]]], { [C(2, 2)]: 2, [C(3, 2)]: 3 });
        const s = game.state;
        s.current = 1;
        expect(evaluate(s, 0)).toBeLessThan(-1000);
        s.current = 0;
        expect(evaluate(s, 0)).toBeGreaterThan(-1000);
        expect(evaluate(s, 0, true)).toBe(evaluate({ ...s, current: 1 }, 0, true));
    });

    it('CPU の手はゲームの乱数を使わない（記録から同じに再現できる）', () => {
        const game = cpuGame(2, 21, ['apollo', 'random']);
        for (let i = 0; i < 16 && !game.isOver(); i++) runCpuStep(game, game.current, PROFILES.easy);
        const again = Game.replay(game.persist().players, game.options, game.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        if (!game.isOver()) {
            expect(chooseCpuTurn(game, game.current, PROFILES.easy)).toEqual(chooseCpuTurn(again, again.current, PROFILES.easy));
        }
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ', 'random'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });

    it('つよいは、ふつうに勝ち越す', () => {
        const r = runMatches({ games: 24, profiles: ['strong', 'normal'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 2);
    });

    it('ふつうは、やさしいに大きく勝ち越す', () => {
        const r = runMatches({ games: 30, profiles: ['normal', 'easy'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 4);
    });

    it('読みは局面の数（NODE_LIMIT）で打ち切り、時間によらず同じ手を選ぶ（ヘルメスでも）', () => {
        const g = cpuGame(2, 7, ['hermes', 'demeter']);
        for (let i = 0; i < 10 && !g.isOver(); i++) runCpuStep(g, g.current, PROFILES.easy);
        expect(g.state.phase).toBe('turn');
        const full = {};
        const steps = chooseCpuTurn(g, g.current, PROFILES.strong, { stats: full });
        expect(full.nodes).toBeGreaterThan(0);
        expect(full.nodes).toBeLessThanOrEqual(NODE_LIMIT + 1);
        expect(chooseCpuTurn(g, g.current, PROFILES.strong, { deadline: Infinity })).toEqual(steps);
        // 上限を小さくすると、そこで打ち切る。時間の設定が変わっても、同じ局面なら同じ手
        const small = {};
        const cut = chooseCpuTurn(g, g.current, PROFILES.strong, { nodeLimit: 150, stats: small });
        expect(small.nodes).toBeLessThanOrEqual(151);
        expect(chooseCpuTurn(g, g.current, PROFILES.strong, { nodeLimit: 150, deadline: Infinity })).toEqual(cut);
        expect(TIME_LIMIT_MS).toBeGreaterThanOrEqual(3000); // 時間は長めの安全弁だけ
    });
});
