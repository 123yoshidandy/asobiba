import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, scoreActions, PROFILES, evaluate, candidateActions, normalizeLevel, NODE_LIMIT, TIME_LIMIT_MS } from '../public/js/cpu-player.js';
import { createState, cellOf, legalActions, actionKey, SLOTS } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpuGame = (n, seed) => new Game(Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true })), { seed });

describe('CPU', () => {
    it('2人でも4人でも、どの強さでも最後まで進む', () => {
        for (const profiles of [['normal', 'easy'], ['easy', 'easy'], ['strong', 'normal'], ['normal', 'easy', 'easy', 'strong']]) {
            const r = runMatches({ games: profiles.length === 2 ? 6 : 4, profiles });
            expect(r.long + r.stuck).toBe(0);
        }
    });

    it('選ぶ手は必ず通る手', () => {
        const game = cpuGame(4, 11);
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const command = chooseCpuCommand(game, game.current, PROFILES[i % 2 ? 'easy' : 'normal']);
            const keys = game.legalActions().map(actionKey);
            expect(keys).toContain(actionKey(command));
            expect(game.applyCommand(game.current, command)).toBe(true);
        }
    });

    it('すぐ勝てる手は見逃さない（やさしいを除く。やさしいは、ほとんどでたらめに選ぶ）', () => {
        for (const level of ['normal', 'strong']) {
            for (let seed = 1; seed <= 5; seed++) {
                const game = cpuGame(2, seed);
                game.state = createState({ players: 2, first: 0 });
                game.state.pawns = [cellOf(2, 1), cellOf(6, 6)];
                game.cachedActions = null;
                expect(chooseCpuCommand(game, 0, PROFILES[level])).toEqual({ type: 'move', x: 2, y: 0 });
            }
        }
    });

    it('相手がすぐ勝つなら、ふつうは壁でふさぐ', () => {
        const game = cpuGame(2, 4);
        game.state = createState({ players: 2, first: 0 });
        // 相手（席1）はあと1歩でゴール（下の辺）。自分はまだ遠い
        game.state.pawns = [cellOf(4, 8), cellOf(1, 7)];
        game.cachedActions = null;
        const command = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(command.type).toBe('wall');
    });

    it('ふつうは、ときどき遠回りの駒の手を指す（見落とし）。相手がすぐ勝つときは、必ずふさぐ', () => {
        let detour = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const game = cpuGame(2, seed);
            const seat = game.current;
            const action = chooseCpuCommand(game, seat, PROFILES.normal);
            // 最初の局面で前へ進む1歩は、先手と後手で (4,1) か (4,7)
            if (!(action.type === 'move' && action.x === 4)) detour++;
            const urgent = cpuGame(2, seed);
            urgent.state = createState({ players: 2, first: 0 });
            urgent.state.pawns = [cellOf(4, 8), cellOf(1, 7)];
            urgent.cachedActions = null;
            expect(chooseCpuCommand(urgent, 0, PROFILES.normal).type, `${seed}`).toBe('wall');
        }
        expect(detour).toBeGreaterThan(0);
        expect(detour).toBeLessThan(60);
    });

    it('候補の壁は、相手の最短の道を切るものだけ', () => {
        const s = createState({ players: 2 });
        const walls = candidateActions(s).filter(a => a.type === 'wall');
        // 相手は (4,0) からまっすぐ下へ8歩。その道の8本の辺を切る横の壁
        expect(walls.length).toBeGreaterThan(0);
        expect(walls.every(w => w.o === 'h' && (w.x === 3 || w.x === 4))).toBe(true);
        expect(walls.length).toBeLessThan(legalActions(s).length);
    });

    it('値打ちは、相手の歩数 − 自分の歩数 ＋ 壁の差', () => {
        const s = createState({ players: 2 });
        expect(evaluate(s, 0)).toBe(0);
        s.walls = [10, 8];
        expect(evaluate(s, 0, 0.5)).toBeCloseTo(1);
        s.pawns[1] = cellOf(0, 0);
        s.h[7 * SLOTS + 4] = 1; // 自分の前だけをふさぐ
        expect(evaluate(s, 0, 0)).toBe(-1);
    });

    it('CPU の手はゲームの乱数を使わない（記録から同じに再現できる）', () => {
        const game = cpuGame(2, 21);
        for (let i = 0; i < 30 && !game.isOver(); i++) runCpuStep(game, game.current, PROFILES.easy);
        const again = Game.replay(game.persist().players, game.options, game.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        // 同じ局面からは同じ手を選ぶ
        expect(chooseCpuCommand(game, game.current, PROFILES.easy)).toEqual(chooseCpuCommand(again, again.current, PROFILES.easy));
    });

    it('読みは応手の数（NODE_LIMIT）で打ち切り、時間によらず同じ結果になる', () => {
        const game = cpuGame(2, 11);
        for (let i = 0; i < 16 && !game.isOver(); i++) runCpuStep(game, game.current, PROFILES.easy);
        const summary = (list) => list.map(x => ({ action: x.action, score: x.score }));
        const full = {};
        const all = summary(scoreActions(game.state, PROFILES.strong, { stats: full }));
        expect(full.nodes).toBeGreaterThan(0);
        expect(full.nodes).toBeLessThanOrEqual(NODE_LIMIT);
        // 上限を小さくすると、そこで打ち切って、残りは1手の値で比べる（時間の設定が変わっても同じ結果）
        const small = {};
        const cut = summary(scoreActions(game.state, PROFILES.strong, { nodeLimit: 40, stats: small }));
        expect(small.nodes).toBeLessThan(full.nodes);
        expect(summary(scoreActions(game.state, PROFILES.strong, { nodeLimit: 40, deadline: Infinity }))).toEqual(cut);
        expect(summary(scoreActions(game.state, PROFILES.strong, { nodeLimit: 40, deadline: 0 + Date.now() + 99999 }))).toEqual(cut);
        expect(cut).not.toEqual(all);
        expect(TIME_LIMIT_MS).toBeGreaterThanOrEqual(3000); // 時間は長めの安全弁だけ
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 20, profiles: ['normal', 'easy'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1]);
    });

    it('つよいは、ふつうに勝ち越す（席を入れ替えて）', () => {
        const r = runMatches({ games: 40, profiles: ['strong', 'normal'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1]);
    });

    it('やさしいは、ふつうに圧倒的に負ける（勝てても1割まで）', () => {
        const r = runMatches({ games: 30, profiles: ['normal', 'easy'] });
        expect(r.wins[1]).toBeLessThanOrEqual(3);
    });

    it.each(['small', 'standard', 'large'])('つよいの2人戦（%s）：でたらめに打った途中の局面でも、必ず通る手を返す', (board) => {
        const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 5, board });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const command = chooseCpuCommand(game, game.current, PROFILES.strong);
            expect(game.legalActions().map(actionKey)).toContain(actionKey(command));
            expect(runCpuStep(game, game.current, PROFILES.random)).toBe(true);
        }
    });

    it('つよいの2人戦は、どの広さの盤でも、同士の対局が終わる', () => {
        for (const board of ['small', 'standard', 'large']) {
            const game = new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3, board });
            for (let i = 0; i < 400 && !game.isOver(); i++) expect(runCpuStep(game, game.current, PROFILES.strong)).toBe(true);
            expect(game.isOver(), board).toBe(true);
        }
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });

    it('1手の考える時間は1秒より短い', () => {
        const r = runMatches({ games: 2, profiles: ['normal', 'normal', 'normal', 'normal'] });
        expect(r.slowest).toBeLessThan(1000);
    });
});
