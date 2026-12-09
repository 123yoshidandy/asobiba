import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { cpuSlapTime, nextEvent, runUntil, CPU_LEVELS } from '../public/js/cpu-player.js';
import { normalizeLevel, LEVELS } from '../public/js/game.js';
import { versus, allCpu, setPile, card, snapshot, JACK_S } from './helpers.js';

// ジャックの場を作る（席1の CPU が見る）
function jackTable(seed, level) {
    const game = versus(seed, { level });
    setPile(game, [card(0, 4), JACK_S]);
    game.tableVersion = seed;
    return game;
}

describe('CPU', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(LEVELS).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'normal', 'normal']);
        expect(versus(1, { level: 'hard' }).level).toBe('strong');
    });

    it('ジャックの場では、強さの反応の時間で押し、同じ記録からは同じ時刻', () => {
        let slapped = 0;
        for (let seed = 1; seed <= 50; seed++) {
            const due = cpuSlapTime(jackTable(seed, 'strong'), 1);
            expect(cpuSlapTime(jackTable(seed, 'strong'), 1)).toBe(due);
            if (due === Infinity) continue;
            slapped++;
            expect(due).toBeGreaterThanOrEqual(CPU_LEVELS.strong.min);
            expect(due).toBeLessThanOrEqual(CPU_LEVELS.strong.mean + CPU_LEVELS.strong.spread);
        }
        expect(slapped).toBeGreaterThan(40);
        expect(cpuSlapTime(jackTable(1, 'strong'), 0)).toBe(Infinity); // 人の席
    });

    it('強いほど早く押し、見落としとお手つきが少ない', () => {
        const stats = (level) => {
            let sum = 0;
            let count = 0;
            let missed = 0;
            let wrong = 0;
            for (let seed = 1; seed <= 400; seed++) {
                const due = cpuSlapTime(jackTable(seed, level), 1);
                if (due === Infinity) missed++;
                else { sum += due; count++; }
                const near = versus(seed, { level });
                setPile(near, [card(1, 3), card(0, 10)]); // 10 はジャックに似ている
                near.tableVersion = seed;
                if (cpuSlapTime(near, 1) !== Infinity) wrong++;
            }
            return { mean: sum / count, missed, wrong };
        };
        const [easy, normal, strong] = ['easy', 'normal', 'strong'].map(stats);
        expect(easy.mean).toBeGreaterThan(normal.mean * 2);
        expect(easy.missed).toBeGreaterThan(normal.missed * 3);
        expect(normal.mean).toBeGreaterThan(strong.mean);
        expect(easy.missed).toBeGreaterThan(strong.missed);
        expect(easy.wrong).toBeGreaterThan(normal.wrong);
        expect(normal.wrong).toBeGreaterThan(strong.wrong);
    });

    it('ジャックでも似たカードでもない場では押さず、同じ場で2回は押さない', () => {
        const game = versus(3, { level: 'easy' });
        setPile(game, [card(0, 2), card(1, 6)]);
        expect(cpuSlapTime(game, 1)).toBe(Infinity);
        const jack = jackTable(4, 'strong');
        const due = cpuSlapTime(jack, 1);
        jack.players[1].rangVersion = jack.tableVersion;
        expect(due).not.toBe(Infinity);
        expect(cpuSlapTime(jack, 1)).toBe(Infinity);
    });

    it('同じ数字の設定がONなら、同じ数字でも押す（OFF なら押さない）', () => {
        let on = 0;
        let off = 0;
        for (let seed = 1; seed <= 60; seed++) {
            for (const sameRank of [true, false]) {
                const game = versus(seed, { level: 'strong', sameRank });
                setPile(game, [card(0, 6), card(2, 6)]);
                game.tableVersion = seed;
                if (cpuSlapTime(game, 1) !== Infinity) (sameRank ? on++ : off++);
            }
        }
        expect(on).toBeGreaterThan(40);
        expect(off).toBe(0);
    });

    it('時刻が来るまでは起こさず、来たら起きる時刻そのもので記録する', () => {
        const game = allCpu(5, 3);
        const next = nextEvent(game);
        expect(next.type).toBe('flip');
        expect(runUntil(game, next.due - 1)).toBe(0);
        expect(runUntil(game, next.due)).toBe(1);
        expect(game.commands[0]).toEqual({ seat: 0, type: 'flip', t: next.due });
    });

    it('CPU だけの試合が、どの強さ・人数・設定でも終わりまで進み、記録から再現できる', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            for (let seed = 1; seed <= 6; seed++) {
                const count = 2 + seed % 3;
                const options = { level, timeLimit: 'short', speed: 'fast', sameRank: seed % 2 === 0 };
                const game = allCpu(seed, count, options);
                runUntil(game, Infinity, 100000);
                expect(game.isOver).toBe(true);
                const copy = Game.replay(game.players.map(p => ({ name: p.name, isCPU: true })), { seed, mode: 'cpu', ...options }, game.commands);
                expect(snapshot(copy)).toBe(snapshot(game));
            }
        }
    });

    it('つよいは、ふつうにはっきり勝ち越す（同じシードの小さな試合で）', () => {
        const wins = [0, 0];
        for (let seed = 1; seed <= 40; seed++) {
            const levels = seed % 2 ? ['normal', 'strong'] : ['strong', 'normal'];
            const game = allCpu(seed, 2, { timeLimit: 'short' });
            runUntil(game, Infinity, 100000, levels);
            for (const winner of game.result.winners) wins[levels[winner] === 'strong' ? 1 : 0]++;
        }
        expect(wins[1]).toBeGreaterThan(wins[0] * 2);
    });
});
