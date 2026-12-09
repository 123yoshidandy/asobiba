import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { chooseCpuCommand, runCpuStep, cpuSeat, isCpuTurn, PROFILES, densityScores, normalizeLevel } from '../public/js/cpu-player.js';
import { fleetProblem, FLEET, cellOf, HIT, MISS } from '../public/js/rules.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const cpuGame = (seed, opts = {}) => new Game([{ name: 'C0', isCPU: true }, { name: 'C1', isCPU: true }], { seed, ...opts });
const ROWS = FLEET.map((_, i) => ({ x: 0, y: i, o: 'h' }));

// 席0が shots を撃った直後で、席0の手番の状態を作る（席1の艦は 1〜5 行目に横一列：空母5・戦艦4・巡洋艦3・潜水艦3・駆逐艦2）
const afterShots = (shots) => {
    const g = cpuGame(1, { chain: true });
    g.applyCommand(0, { type: 'place', ships: FLEET.map((_, i) => ({ x: 0, y: 5 + i, o: 'h' })) });
    g.applyCommand(1, { type: 'place', ships: ROWS });
    g.state.current = 0;
    shots.forEach(([x, y]) => g.applyCommand(0, { type: 'fire', x, y }));
    g.state.current = 0;
    return g;
};

describe('CPU', () => {
    it('どの強さでも、配置から最後まで進み、止まらない', () => {
        for (const profiles of [['normal', 'easy'], ['easy', 'easy'], ['strong', 'normal'], ['strong', 'strong']]) {
            const r = runMatches({ games: 6, profiles });
            expect(r.long + r.stuck, profiles.join()).toBe(0);
            expect(r.finished).toBe(6);
        }
        const chain = runMatches({ games: 6, profiles: ['strong', 'normal'], chain: true });
        expect(chain.long + chain.stuck).toBe(0);
    });

    it('配置の途中は、CPU が自分の艦隊を決まりに合うように置く', () => {
        const g = cpuGame(3);
        expect(isCpuTurn(g)).toBe(true);
        for (const level of ['easy', 'normal', 'strong']) {
            const command = chooseCpuCommand(g, 0, PROFILES[level]);
            expect(command.type).toBe('place');
            expect(fleetProblem(command.ships)).toBe(null);
        }
        expect(runCpuStep(g, PROFILES.normal)).toBe(true);
        expect(g.state.fleets[0]).toBeTruthy();
        expect(g.state.fleets[1]).toBe(null);
        expect(cpuSeat(g)).toBe(1);
    });

    it('撃つ手は必ず通る（撃っていないマス）。操作できる CPU の席は、人の席を飛ばして数える', () => {
        const g = cpuGame(11);
        runCpuStep(g); runCpuStep(g);
        for (let i = 0; i < 40 && !g.isOver(); i++) {
            const seat = g.current;
            const command = chooseCpuCommand(g, seat, PROFILES[['easy', 'normal', 'strong'][i % 3]]);
            expect(g.legalActions().some(a => a.x === command.x && a.y === command.y)).toBe(true);
            expect(g.applyCommand(seat, command)).toBe(true);
        }
        const human = new Game([{ name: 'h' }, { name: 'c', isCPU: true }], { seed: 2 });
        expect(isCpuTurn(human)).toBe(true);
        expect(cpuSeat(human)).toBe(1);
    });

    it('CPU は相手の艦の位置を読まない（撃った結果と沈めた艦だけで決める）', () => {
        // 同じ撃った結果で、相手の艦の置き方だけが違う2つのゲームから、同じ手を選ぶ
        const make = (ships) => {
            const g = cpuGame(5);
            g.applyCommand(0, { type: 'place', ships: ROWS });
            g.applyCommand(1, { type: 'place', ships });
            g.state.current = 0;
            g.applyCommand(0, { type: 'fire', x: 9, y: 9 }); // はずれ（どちらの置き方でも、そこに艦はない）
            g.state.current = 0;
            return g;
        };
        const a = make(ROWS);
        const b = make(FLEET.map((_, i) => ({ x: 5, y: i, o: 'h' })).map((s, i) => (i === 0 ? { x: 4, y: 0, o: 'h' } : s)));
        ['easy', 'normal', 'strong'].forEach(level => {
            // 手番の席の乱数は手数で決まるので、2つのゲームで同じ
            expect(chooseCpuCommand(a, 0, PROFILES[level])).toEqual(chooseCpuCommand(b, 0, PROFILES[level]));
        });
    });

    it('CPU の手はゲームの乱数を使わない（記録から同じに再現できる）', () => {
        const g = cpuGame(21);
        for (let i = 0; i < 50 && !g.isOver(); i++) runCpuStep(g, PROFILES.easy);
        const again = Game.replay(g.persist().players, g.options, g.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(g.state));
        expect(chooseCpuCommand(g, g.current, PROFILES.normal)).toEqual(chooseCpuCommand(again, again.current, PROFILES.normal));
    });

    it('ふつう：命中して沈めていない艦があれば、そのまわり（上下左右）を撃つ', () => {
        // 3行目（y=2）の巡洋艦は x=0〜2。(1,2) に命中させる
        const g = afterShots([[1, 2]]);
        const k = g.knowledge(0);
        expect(k.shots[cellOf(1, 2)]).toBe(HIT);
        const around = new Set([cellOf(0, 2), cellOf(2, 2), cellOf(1, 1), cellOf(1, 3)]);
        const normal = { ...PROFILES.normal, randomRate: 0 };
        for (let i = 0; i < 20; i++) {
            const probe = afterShots([[1, 2]]);
            probe.commands.length += i; // 乱数を変える（記録の長さで決まる）
            const c = chooseCpuCommand(probe, 0, normal);
            expect(around.has(cellOf(c.x, c.y))).toBe(true);
        }
    });

    it('つよい：命中があれば、その命中を説明する並べ方のあるマスを重く見る。探すときは市松', () => {
        const g = afterShots([[1, 2]]);
        const { score, target } = densityScores(g.knowledge(0));
        expect(target).toBe(true);
        // 命中の上下左右が高い。遠い角は 0
        expect(score[cellOf(0, 2)]).toBeGreaterThan(0);
        expect(score[cellOf(2, 2)]).toBeGreaterThan(score[cellOf(9, 9)]);
        expect(score[cellOf(9, 9)]).toBe(0);
        // 何も撃っていなければ、市松（偶数マス）から撃つ
        const fresh = cpuGame(9);
        fresh.applyCommand(0, { type: 'place', ships: ROWS });
        fresh.applyCommand(1, { type: 'place', ships: ROWS });
        for (let i = 0; i < 10; i++) {
            fresh.commands.length += 1;
            const c = chooseCpuCommand(fresh, fresh.current, PROFILES.strong);
            expect((c.x + c.y) % 2).toBe(0);
        }
    });

    it('つよい：はずれたマスと、沈めた艦のマスには、艦の置き方を数えない', () => {
        const g = afterShots([[0, 4], [1, 4]]); // 駆逐艦（2）を撃沈
        const k = g.knowledge(0);
        expect(k.sunk).toHaveLength(1);
        expect(k.remaining).toEqual([5, 4, 3, 3]);
        const { score, target } = densityScores(k);
        expect(target).toBe(false); // 沈めた艦の命中は「手がかり」に数えない
        expect(score[cellOf(0, 4)]).toBe(0);
        const missed = afterShots([[5, 5]]);
        expect(missed.knowledge(0).shots[cellOf(5, 5)]).toBe(MISS);
        expect(densityScores(missed.knowledge(0)).score[cellOf(5, 5)]).toBe(0);
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 60, profiles: ['normal', 'easy'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 3);
    });

    it('つよいは、ふつうにはっきり勝ち越す（席を入れ替えて）', () => {
        const r = runMatches({ games: 120, profiles: ['strong', 'normal'] });
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] * 2);
    });

    it('やさしいは、ふつうにほとんど勝てない（勝てても1割台まで）', () => {
        const r = runMatches({ games: 100, profiles: ['normal', 'easy'] });
        expect(r.wins[1]).toBeLessThanOrEqual(18);
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });

    it('1手の考える時間は短い', () => {
        const r = runMatches({ games: 4, profiles: ['strong', 'strong'] });
        expect(r.slowest).toBeLessThan(200);
    });
});
