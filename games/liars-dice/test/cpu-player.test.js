import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { truthChance, validBids, chooseCpuCommand, runCpuStep, cpuActor, isCpuTurn, PROFILES, normalizeLevel } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `C${i}`, isCPU: true }));

// 最初の人が席0になるシードで作る
function newGame(n = 3, options = {}) {
    for (let seed = 1; ; seed++) {
        const g = new Game(cpus(n), { seed, ...options });
        if (g.start === 0) return g;
    }
}
const setDice = (g, hands) => hands.forEach((dice, s) => { g.players[s].dice = dice; g.players[s].count = dice.length; });

describe('宣言の信憑性', () => {
    it('自分の目だけで足りていれば 1、見えない分まで足しても届かなければ 0', () => {
        const g = newGame(2, { wild: false });
        setDice(g, [[3, 3, 3, 5, 6], [1, 2, 4, 4, 6]]);
        expect(truthChance(g, 0, { count: 3, face: 3 }, PROFILES.normal)).toBe(1);
        expect(truthChance(g, 0, { count: 9, face: 3 }, PROFILES.normal)).toBe(0); // 自分3個＋相手5個でも8個まで
    });

    it('見えない5個のうち1個以上ある確率を、二項分布で出す（ワイルドなら 1/3、なければ 1/6）', () => {
        const g = newGame(2, { wild: true });
        setDice(g, [[2, 2, 2, 2, 2], [1, 2, 3, 4, 5]]);
        expect(truthChance(g, 0, { count: 1, face: 4 }, PROFILES.normal)).toBeCloseTo(1 - (2 / 3) ** 5, 10);
        const h = newGame(2, { wild: false });
        setDice(h, [[2, 2, 2, 2, 2], [1, 2, 3, 4, 5]]);
        expect(truthChance(h, 0, { count: 1, face: 4 }, PROFILES.normal)).toBeCloseTo(1 - (5 / 6) ** 5, 10);
        // ワイルドの 1 を持っていれば、1以外の宣言の分に数える。1の宣言では数えない
        setDice(g, [[1, 1, 2, 2, 2], [1, 2, 3, 4, 5]]);
        expect(truthChance(g, 0, { count: 2, face: 4 }, PROFILES.normal)).toBe(1);
        expect(truthChance(g, 0, { count: 3, face: 1 }, PROFILES.normal)).toBeCloseTo(1 - (5 / 6) ** 5, 10);
    });

    it('その目を宣言した人は持っていそうと見る（つよいは、前に宣言した人も見る）', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[2, 2, 2, 2, 2], [1, 3, 4, 5, 6], [1, 3, 4, 5, 6]]);
        g.applyCommand(0, { type: 'bid', count: 1, face: 4 });
        g.applyCommand(1, { type: 'bid', count: 2, face: 4 });
        const plain = truthChance(g, 2, g.bid, { ...PROFILES.normal, trust: 0 }, true);
        expect(truthChance(g, 2, g.bid, PROFILES.normal, true)).toBeGreaterThan(plain);
        expect(truthChance(g, 2, g.bid, PROFILES.strong, true)).toBeGreaterThan(truthChance(g, 2, g.bid, PROFILES.normal, true));
    });
});

describe('CPU の判断', () => {
    it('届きそうにない宣言は疑い、届きそうなら上げる', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[1, 2, 3, 4, 5], [6, 6, 6, 6, 6], [2, 2, 2, 2, 2]]);
        g.applyCommand(0, { type: 'bid', count: 14, face: 3 });
        expect(chooseCpuCommand(g, 1, PROFILES.normal)).toEqual({ type: 'doubt' });
        expect(chooseCpuCommand(g, 1, PROFILES.strong)).toEqual({ type: 'doubt' });
        const h = newGame(3, { wild: false });
        setDice(h, [[1, 2, 3, 4, 5], [6, 6, 6, 6, 6], [2, 2, 2, 2, 2]]);
        h.applyCommand(0, { type: 'bid', count: 1, face: 2 });
        expect(chooseCpuCommand(h, 1, PROFILES.normal).type).toBe('bid');
    });

    it('最初の宣言は、いちばん多く持っている目で、通る宣言をする', () => {
        const g = newGame(3, { wild: false });
        setDice(g, [[4, 4, 4, 4, 2], [1, 2, 3, 5, 6], [1, 2, 3, 5, 6]]);
        for (const level of ['normal', 'strong']) {
            const c = chooseCpuCommand(g, 0, PROFILES[level]);
            expect(c.type).toBe('bid');
            expect(c.face).toBe(4);
            expect(c.count).toBeGreaterThanOrEqual(4);
            expect(g.isValidBid(c)).toBe(true);
        }
    });

    it('どの強さでも、通る手だけを選び、同じ局面なら同じ手で、ゲームを変えない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const g = newGame(4);
            for (let step = 0; step < 40 && !g.isOver(); step++) {
                const seat = g.current;
                const before = JSON.stringify(g.players);
                const c = chooseCpuCommand(g, seat, PROFILES[level]);
                expect(chooseCpuCommand(g, seat, PROFILES[level])).toEqual(c);
                expect(JSON.stringify(g.players)).toBe(before);
                expect(g.applyCommand(seat, c), `${level} ${JSON.stringify(c)} ${g.lastError}`).toBe(true);
            }
        }
    });

    it('宣言を上げられない（場のサイコロの数の6）ときは、疑う', () => {
        const g = newGame(2);
        setDice(g, [[1, 2, 3, 4, 5], [1, 2, 3, 4, 5]]);
        g.applyCommand(0, { type: 'bid', count: 10, face: 6 });
        expect(validBids(g, 10)).toEqual([]);
        for (const level of ['easy', 'normal', 'strong', 'random']) expect(chooseCpuCommand(g, 1, PROFILES[level])).toEqual({ type: 'doubt' });
        expect(runCpuStep(g, 1)).toBe(true);
        expect(g.round).toBe(2);
    });

    it('人だけが操作を待っているときは進めない', () => {
        const g = new Game([{ name: 'あなた' }, ...cpus(2)], { seed: 1 });
        while (isCpuTurn(g)) runCpuStep(g);
        const human = g.actors()[0];
        expect(g.players[human].isCPU).toBe(false);
        expect(cpuActor(g)).toBe(null);
        expect(runCpuStep(g)).toBe(false);
    });
});

describe('CPU 同士', () => {
    it.each([2, 3, 4, 5])('%i人で、ワイルドあり・なしとも、最後まで止まらずに進む', (n) => {
        for (const wild of [true, false]) {
            for (let seed = 1; seed <= 4; seed++) {
                const profiles = Array.from({ length: n }, (_, i) => (['easy', 'normal', 'strong'][i % 3]));
                const game = playMatch({ profiles, seed, wild });
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(Game.replay(saved.players, saved.options, saved.commands).winner).toBe(game.winner);
            }
        }
    });

    it('やさしい < ふつう < つよい：4人戦の1席あたりの勝率がこの順になる（固定シード）', () => {
        const a = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.byLevel.normal / a.seats.normal).toBeGreaterThan(a.byLevel.easy / a.seats.easy * 1.5);
        const b = runMatches({ games: 600, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(b.byLevel.strong / b.seats.strong).toBeGreaterThan(b.byLevel.normal / b.seats.normal * 1.5);
    });

    it('旧い強さの id を、やさしい・ふつう・つよいに読み替える', () => {
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect([undefined, null, 'ふしぎ', 'random'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal']);
    });
});
