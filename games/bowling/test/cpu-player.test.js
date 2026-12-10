import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { PROFILES, CPU_LEVELS, normalizeLevel, chooseCpuCommand, runCpuStep, cpuSeat, isCpuTurn, straightAim, bestAim } from '../public/js/cpu-player.js';
import { ALL_STANDING, listOf, simulateThrow, normalizeParams } from '../public/js/physics.js';

const cpus = (n) => Array.from({ length: n }, (_, i) => ({ name: `CPU${i}`, isCPU: true }));

// CPU どうしで、強さ level の 1 人の合計点（シード付き。席を回して、先手後手を同じだけ受け持つ）
function averageScore(level, games, rival = 'normal') {
    let total = 0;
    for (let i = 0; i < games; i++) {
        const game = new Game(cpus(2), { seed: 300 + i });
        const mine = i % 2;
        for (let k = 0; k < 100 && !game.isOver(); k++) {
            const seat = cpuSeat(game);
            runCpuStep(game, PROFILES[seat === mine ? level : rival], seat);
        }
        expect(game.isOver()).toBe(true);
        total += game.state.result.totals[mine];
    }
    return total / games;
}

describe('CPU の強さ', () => {
    it('強さは3段階（やさしい・ふつう・つよい）。旧い id や知らない値は読み替える', () => {
        expect(CPU_LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('見習い')).toBe('easy');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
    });

    it('やさしい ＜ ふつう ＜ つよい（得点の平均。同じシードで回した小さな対戦）', () => {
        const easy = averageScore('easy', 10);
        const normal = averageScore('normal', 10);
        const strong = averageScore('strong', 10);
        expect(easy).toBeLessThan(normal);
        expect(normal).toBeLessThan(strong);
        expect(strong - normal).toBeGreaterThan(15);
    });

    it('やさしいは、ガターも出す', () => {
        let gutters = 0;
        for (let i = 0; i < 6; i++) {
            const game = new Game(cpus(1), { seed: 40 + i });
            for (let k = 0; k < 40 && !game.isOver(); k++) runCpuStep(game, PROFILES.easy, 0);
            gutters += game.events.filter(e => e.type === 'throw' && e.gutter).length;
        }
        expect(gutters).toBeGreaterThan(0);
    });
});

describe('CPU の投げ方', () => {
    it('ゲームの状態を変えず、同じ状態なら同じ投げ方を選ぶ（記録の再現がずれない）', () => {
        const game = new Game(cpus(2), { seed: 11 });
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, 0, PROFILES.normal);
        const b = chooseCpuCommand(game, 0, PROFILES.normal);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
        expect(a).toEqual({ type: 'throw', ...normalizeParams(a) });
    });

    it('自分の番でない席・終わったゲームでは選ばない', () => {
        const game = new Game(cpus(2), { seed: 1 });
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toBe(null);
        expect(cpuSeat(game)).toBe(0);
        expect(isCpuTurn(game)).toBe(true);
        for (let k = 0; k < 100 && !game.isOver(); k++) runCpuStep(game, PROFILES.normal);
        expect(chooseCpuCommand(game, 0, PROFILES.normal)).toBe(null);
        expect(runCpuStep(game, PROFILES.normal)).toBe(false);
        expect(cpuSeat(game)).toBe(null);
    });

    it('人の番では、CPU は動かない', () => {
        const game = new Game([{ name: 'ひと' }, ...cpus(1)], { seed: 1 });
        expect(isCpuTurn(game)).toBe(false);
        expect(runCpuStep(game, PROFILES.strong)).toBe(false);
    });

    it('つよいは、残りのピンに合わせて狙いを変える（1 投目と、スペアの狙いは違う）', () => {
        const first = bestAim(ALL_STANDING);
        const left = bestAim(1 << 6);        // 7 番ピンだけ（左の端）
        const right = bestAim(1 << 9);       // 10 番ピンだけ（右の端）
        expect(left).not.toEqual(first);
        // 左の端のピンは、右の端のピンと、反対の側を狙う（ボールが通る、1 番ピンの位置での x の向きが逆）
        const direction = (p) => Math.sign(p.x + Math.tan(p.angle) * 18.3 + (p.hook ? p.hook * 0.35 : 0));
        expect(direction(left)).toBe(-direction(right));
    });

    it('つよいは、スペアになる 1 本を、よく倒す（1 本が残る形 10 通りの平均）', () => {
        let hit = 0;
        let tries = 0;
        for (let pin = 0; pin < 10; pin++) {
            const aim = bestAim(1 << pin);
            for (let k = 0; k < 4; k++) {
                hit += simulateThrow({ standing: 1 << pin, params: aim, noise: 9000 + pin * 31 + k }).count;
                tries++;
            }
        }
        expect(hit / tries).toBeGreaterThan(0.75);
    });

    it('ふつうは、ひねりなしでまっすぐ狙う。1 投目はポケットへ', () => {
        const aim = straightAim(ALL_STANDING);
        expect(aim.hook).toBe(0);
        expect(Math.abs(aim.x)).toBeGreaterThan(0.1);
        expect(listOf(ALL_STANDING).every(Boolean)).toBe(true);
    });

    it('どの局面でも、投げ方は決まった範囲に収まる（強さにかかわらず、止まらず投げられる）', () => {
        const game = new Game(cpus(2), { seed: 33 });
        for (const level of Object.keys(PROFILES)) {
            const command = chooseCpuCommand(game, 0, PROFILES[level]);
            expect(game.applyCommand(0, command), game.lastError).toBe(true);
            while (game.current !== 0 && !game.isOver()) runCpuStep(game, PROFILES.normal);
        }
    });

    it('CPU どうしで、多くのシードで最後まで進む（止まらない）', () => {
        for (let seed = 1; seed <= 12; seed++) {
            const game = new Game(cpus(1 + (seed % 4)), { seed });
            let steps = 0;
            while (!game.isOver() && steps < 200) {
                expect(runCpuStep(game, PROFILES[CPU_LEVELS[seed % 3]])).toBe(true);
                steps++;
            }
            expect(game.isOver(), `seed ${seed}`).toBe(true);
        }
    });
});
