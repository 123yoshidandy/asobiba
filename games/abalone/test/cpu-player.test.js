import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, scoreMoves, PROFILES, evaluate, normalizeLevel, NODE_BUDGET, TIME_LIMIT_MS } from '../public/js/cpu-player.js';
import { createState, cellAt, moveKey, BLACK, WHITE, EMPTY } from '../public/js/rules.js';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';

const cpuGame = (seed, layout) => new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed, layout });
const EMPTY_ROWS = ['.....', '......', '.......', '........', '.........', '........', '.......', '......', '.....'];
function setBoard(game, rows, captured = {}) {
    const s = game.state;
    s.board = [];
    EMPTY_ROWS.map((e, i) => rows[i] ?? e).forEach(row => [...row].forEach(ch => s.board.push(ch === 'B' ? BLACK : ch === 'W' ? WHITE : EMPTY)));
    s.current = BLACK;
    Object.assign(s.captured, captured);
    game.cachedMoves = null;
    return game;
}

describe('CPU', () => {
    it('どの並べ方でも、どの強さでも手が通り、試合が進む', () => {
        for (const layout of ['standard', 'belgian', 'german']) {
            const r = runMatches({ games: 2, profiles: ['normal', 'easy'], layout });
            expect(r.stuck).toBe(0);
        }
    });

    it('やさしい同士・やさしいとでたらめは進んで止まらない', () => {
        const r = runMatches({ games: 4, profiles: ['easy', 'random'] });
        expect(r.stuck).toBe(0);
    });

    it('normalizeLevel：古い名前を3つへ読み替える', () => {
        for (const [id, want] of [['easy', 'easy'], ['practice', 'easy'], ['novice', 'easy'], ['見習い', 'easy'], ['normal', 'normal'], ['strong', 'strong'], ['hard', 'strong'], ['expert', 'strong'], ['master', 'strong'], ['random', 'normal'], [undefined, 'normal'], ['x', 'normal']]) {
            expect(normalizeLevel(id)).toBe(want);
        }
    });

    it('選ぶ手は必ず通る手', () => {
        const game = cpuGame(11);
        for (let i = 0; i < 30 && !game.isOver(); i++) {
            const command = chooseCpuCommand(game, game.current, PROFILES[i % 2 ? 'easy' : 'normal']);
            expect(game.legalMoves().map(moveKey)).toContain(moveKey(command));
            expect(game.applyCommand(game.current, command)).toBe(true);
        }
    });

    it('すぐ勝てる手（6個目の押し出し）は見逃さない（ふつう・つよい）', () => {
        for (const level of ['normal', 'strong']) {
            for (let seed = 1; seed <= 4; seed++) {
                // 黒が5個押し出していて、右端の白を2対1で押し出せば勝ち
                const game = setBoard(cpuGame(seed), { 4: '......BBW', 8: 'B...W' }, { [BLACK]: 5 });
                const command = chooseCpuCommand(game, game.seatOf(BLACK), PROFILES[level]);
                expect(command).toEqual({ type: 'move', cells: [cellAt(4, 6), cellAt(4, 7)], dir: 0 });
            }
        }
    });

    it('値打ちは、押し出した数を重く見る', () => {
        const s = createState();
        expect(evaluate(s, BLACK)).toBe(0);
        s.captured[BLACK] = 1;
        expect(evaluate(s, BLACK)).toBeGreaterThan(100);
        expect(evaluate(s, WHITE)).toBeLessThan(-100);
    });

    it('CPU の手はゲームの乱数を使わない（記録から同じに再現できる）', () => {
        const game = cpuGame(21, 'belgian');
        for (let i = 0; i < 20 && !game.isOver(); i++) runCpuStep(game, game.current, PROFILES.easy);
        const again = Game.replay(game.persist().players, game.options, game.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(game.state));
        expect(chooseCpuCommand(game, game.current, PROFILES.normal)).toEqual(chooseCpuCommand(again, again.current, PROFILES.normal));
    });

    it('読みは局面の数（NODE_BUDGET）で打ち切り、時間によらず同じ結果になる', () => {
        const game = cpuGame(8);
        for (let i = 0; i < 12 && !game.isOver(); i++) runCpuStep(game, game.current, PROFILES.easy);
        const summary = (list) => list.map(x => ({ cells: x.m.cells, dir: x.m.dir, score: x.score }));
        const normal = summary(scoreMoves(game.state, PROFILES.strong));
        expect(summary(scoreMoves(game.state, PROFILES.strong, { deadline: Infinity }))).toEqual(normal);
        const cut = summary(scoreMoves(game.state, PROFILES.strong, { budget: 200 }));
        expect(summary(scoreMoves(game.state, PROFILES.strong, { budget: 200, deadline: Infinity }))).toEqual(cut);
        expect(cut).not.toEqual(normal);
        expect(NODE_BUDGET).toBeGreaterThan(200);
        expect(TIME_LIMIT_MS).toBeGreaterThanOrEqual(3000); // 時間は長めの安全弁だけ
    });

    it('やさしい < ふつう < つよい（押し出し数と勝ち数）', () => {
        const r = runMatches({ games: 6, profiles: ['normal', 'easy'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1]);
        expect(r.captures[0]).toBeGreaterThan(r.captures[1]);
        const r2 = runMatches({ games: 6, profiles: ['strong', 'normal'] });
        expect(r2.wins[0]).toBeGreaterThan(r2.wins[1]);
        expect(r2.captures[0]).toBeGreaterThan(r2.captures[1]);
    });

    it('1手の考える時間は1秒より短い', () => {
        const { slowest } = playMatch({ profiles: ['normal', 'normal'], seed: 5, layout: 'german' });
        expect(slowest).toBeLessThan(1000);
    });
});
