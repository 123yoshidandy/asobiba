import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, CPU_LEVELS, normalizeLevel, cpuSeat, isCpuTurn, runCpuStep, chooseCpuCommand, aimShot } from '../public/js/cpu-player.js';
import { HOLES } from '../public/js/courses.js';
import { newGame, playOut } from './helpers.js';

const solo = (level, seed) => {
    const g = new Game([{ name: 'cpu', isCPU: true }], { seed });
    let n = 0;
    while (!g.isOver() && n++ < 400) runCpuStep(g, PROFILES[level]);
    return g;
};

describe('CPU', () => {
    it('強さは3段階で、旧い id は読み替える（知らない値は「ふつう」）', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([normalizeLevel('hard'), normalizeLevel('expert'), normalizeLevel('practice'), normalizeLevel('?'), normalizeLevel(undefined), normalizeLevel(3)])
            .toEqual(['strong', 'strong', 'easy', 'normal', 'normal', 'normal']);
    });

    it('CPU の番だけ、CPU の席が打つ。人の番は null', () => {
        const g = new Game([{ name: 'a' }, { name: 'b', isCPU: true }], { seed: 1 });
        expect(cpuSeat(g)).toBe(g.current === 1 ? 1 : null);
        expect(isCpuTurn(g)).toBe(g.current === 1);
        expect(chooseCpuCommand(g, 1 - g.current, PROFILES.normal)).toBe(null);
    });

    it('どの強さでも、必ず打てて、最後まで進む（止まらない）', () => {
        for (const level of CPU_LEVELS) {
            const g = playOut(new Game([{ name: 'a', isCPU: true }, { name: 'b', isCPU: true }], { seed: 3 }), level);
            expect(g.isOver(), level).toBe(true);
            expect(g.commands.length).toBeLessThan(2 * 9 * 8 + 1);
        }
    });

    it('CPU の打ち方は決定的（同じ状態なら同じ手。ゲームの乱数を使わない）', () => {
        const g = newGame(2, 6);
        const a = chooseCpuCommand(g, g.current, PROFILES.easy);
        const b = chooseCpuCommand(g, g.current, PROFILES.easy);
        expect(a).toEqual(b);
        const before = JSON.stringify(g.state);
        chooseCpuCommand(g, g.current, PROFILES.strong);
        expect(JSON.stringify(g.state)).toBe(before);
    });

    it('ふつうは、見える道すじの先へまっすぐ狙う（障害物の向こうにカップがあるホールでも）', () => {
        const g = new Game([{ name: 'a', isCPU: true }], { seed: 1 });
        g.state.hole = 2;
        g.resetBalls();
        const shot = aimShot(g, 0);
        // ひしがた：まっすぐ（角度 0）では島に当たるので、道すじの上側へ向ける
        expect(shot.angle).toBeLessThan(-0.1);
        expect(HOLES[2].cup[0]).toBeGreaterThan(100);
    });

    it('強さの順：つよい ＜ ふつう ＜ やさしい（合計打数。シード付きの少数の対戦で、安く確かめる）', () => {
        const total = (level) => [1, 2, 3, 4].reduce((sum, seed) => sum + solo(level, seed).total(0), 0);
        const [strong, normal, easy] = [total('strong'), total('normal'), total('easy')];
        expect(strong).toBeLessThan(normal);
        expect(normal).toBeLessThan(easy);
    }, 60000);
});
