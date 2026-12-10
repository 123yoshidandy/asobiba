import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, CPU_LEVELS, normalizeLevel, runCpuStep, chooseCpuCommand, cpuSeat, isCpuTurn } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';

describe('CPU の強さ', () => {
    it('強さは3段階（やさしい・ふつう・つよい）。古い値や知らない値は、読み替える（既定はふつう）', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('????')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel(null)).toBe('normal');
    });

    it('ばらつきは、やさしい > ふつう > つよい', () => {
        expect(PROFILES.easy.spread).toBeGreaterThan(PROFILES.normal.spread);
        expect(PROFILES.normal.spread).toBeGreaterThan(PROFILES.strong.spread);
    });

    it('CPU の番だけ動く。人の番には動かない', () => {
        const g = new Game([{ name: 'A' }, { name: 'B', isCPU: true }], { seed: 3 });
        const human = g.players.findIndex(p => !p.isCPU);
        if (g.current === human) {
            expect(isCpuTurn(g)).toBe(false);
            expect(cpuSeat(g)).toBe(null);
            expect(runCpuStep(g)).toBe(false);
        } else {
            expect(isCpuTurn(g)).toBe(true);
        }
    });

    it('同じゲームの状態からは、同じ手を選ぶ（ゲームの乱数は使わない）', () => {
        const a = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 9 });
        const b = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 9 });
        expect(chooseCpuCommand(a, a.current, PROFILES.normal)).toEqual(chooseCpuCommand(b, b.current, PROFILES.normal));
        const before = JSON.stringify(a.state);
        chooseCpuCommand(a, a.current, PROFILES.strong);
        expect(JSON.stringify(a.state)).toBe(before); // 選ぶだけでは状態を変えない
    });

    it.each([['01', {}], ['01', { doubleOut: true, start: 301 }], ['countup', {}], ['cricket', {}]])('CPU だけの試合（%s）は、止まらず終わる', (mode, extra) => {
        for (let seed = 1; seed <= 12; seed++) {
            for (const players of [1, 2, 4]) {
                const levels = ['easy', 'normal', 'strong', 'normal'].slice(0, players);
                const { game, steps } = playMatch({ profiles: levels, seed, mode, ...extra });
                expect(game.isOver(), `${mode} seed ${seed} 人数 ${players} steps ${steps}`).toBe(true);
            }
        }
    });

    it('01 の終盤、つよいは上がれる狙い（チェックアウト）をする', () => {
        const g = new Game([{ name: 'A', isCPU: true }, { name: 'B', isCPU: true }], { seed: 5, mode: '01', start: 301, doubleOut: true });
        const seat = g.current;
        g.state.scores[seat] = 40;
        expect(chooseCpuCommand(g, seat, PROFILES.strong).label).toBe('D20');
        g.state.scores[seat] = 100;
        expect(chooseCpuCommand(g, seat, PROFILES.strong).label).toBe('T20'); // T20 → D20
        g.state.scores[seat] = 301;
        expect(chooseCpuCommand(g, seat, PROFILES.normal).label).toBe('T20');
    });
});

describe('強さの差（シードを決めた小さな対戦）', () => {
    const wins = (a, b, extra) => {
        const r = runMatches({ games: 40, profiles: [a, b], seedBase: 100, ...extra });
        return [r.wins[0], r.wins[1]];
    };

    it.each([
        ['01', {}],
        ['01 ダブルアウト', { mode: '01', start: 301, doubleOut: true }],
        ['カウントアップ', { mode: 'countup' }],
        ['クリケット', { mode: 'cricket' }]
    ])('%s：つよいがふつうに、ふつうがやさしいに、はっきり勝ち越す', (_, extra) => {
        const [s, n] = wins('strong', 'normal', extra);
        expect(s).toBeGreaterThan(n * 2);
        const [n2, e] = wins('normal', 'easy', extra);
        expect(n2).toBeGreaterThan(e * 2);
    });
});
