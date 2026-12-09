import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, dangerOf, normalizeLevel, PROFILES, runCpuStep, isCpuTurn } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const duel = (seed = 1) => new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed });
// seat の駒を選ぶ局面を作る（出る目は dice）
function pickState(game, seat, dice, pieces) {
    game.state.current = seat;
    game.state.phase = 'move';
    game.state.dice = dice;
    game.state.pieces[seat] = pieces;
}

describe('CPU', () => {
    it('どの強さでも、最後まで進む（人数ごと・止まらない）', () => {
        for (const n of [2, 3, 4]) for (const level of ['easy', 'normal', 'strong']) {
            const g = new Game(Array.from({ length: n }, () => ({ name: 'c', isCPU: true })), { seed: n });
            let steps = 0;
            while (!g.isOver() && isCpuTurn(g) && steps++ < 6000) expect(runCpuStep(g, PROFILES[level])).toBe(true);
            expect(g.isOver()).toBe(true);
        }
    });

    it('ふつう：取れる手を選ぶ。なければゴールに近い駒を進める', () => {
        const g = duel(2);
        const s = 0;
        const o = 1;
        pickState(g, s, 3, [10, 30, -1, -1]);
        // 相手の駒を、駒0が3進んだ先（外周 13 は出口で安全）ではなく、駒1の先に置く
        g.state.pieces[o][0] = (33 - 26 + 52) % 52 + 0; // 黄の p=7 → 外周 33
        const strong = { ...PROFILES.normal, randomRate: 0 };
        expect(chooseCpuCommand(g, s, strong)).toEqual({ type: 'move', piece: 1 });
        g.state.pieces[o][0] = -1;
        expect(chooseCpuCommand(g, s, strong)).toEqual({ type: 'move', piece: 1 }); // ゴールに近い駒
    });

    it('つよい：取られる危険を見積もる。追われている駒を逃がす', () => {
        const g = duel(3);
        pickState(g, 0, 4, [10, 40, -1, -1]);
        // 駒0（外周 10）のすぐ後ろ（外周 7、黄の p=33）に相手がいる
        g.state.pieces[1][0] = 33;
        expect(dangerOf(g.state, 0)).toBeGreaterThan(0);
        const move = chooseCpuCommand(g, 0, PROFILES.strong);
        expect(move).toEqual({ type: 'move', piece: 0 });
        // 安全なマス（星）にいる駒は危険に数えない
        g.state.pieces[0] = [8, -1, -1, -1];
        expect(dangerOf(g.state, 0)).toBe(0);
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 120, profiles: ['normal', 'easy'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 2);
    });

    it('つよいは、ふつうにはっきり勝ち越す（席を入れ替えて）', () => {
        const r = runMatches({ games: 300, profiles: ['strong', 'normal'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 1.4);
        expect(r.long + r.stuck).toBe(0);
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });
});
