import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { players, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

function playOut(game, limit = 3000) {
    let steps = 0;
    while (!game.isOver() && steps++ < limit) {
        const before = game.commands.length;
        runCpuStep(game);
        if (game.commands.length === before) break;
    }
    return game;
}

describe('CPU', () => {
    it('CPU だけの試合が、2〜5人・いろいろなシードで最後まで進む', () => {
        [2, 3, 4, 5].forEach(n => {
            [1, 2, 3].forEach(seed => {
                const game = playOut(new Game(players(n, true), { seed: seed * 31 + n }));
                expect(game.isOver(), `${n}人 シード${seed}`).toBe(true);
                expect(game.results).toHaveLength(n);
            });
        });
    });

    it('やさしい CPU どうしでも最後まで進む', () => {
        [2, 4].forEach(n => {
            const game = playOut(new Game(players(n, true).map(p => ({ ...p, cpuLevel: 'easy' })), { seed: 77 + n }));
            expect(game.isOver()).toBe(true);
        });
    });

    it('CPU の試合は、記録から同じ結果を再現できる', () => {
        const game = playOut(new Game(players(3, true), { seed: 12 }));
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('同じ局面なら同じ手を選ぶ（ゲームの乱数を使わない）', () => {
        const a = new Game(players(3, true), { seed: 5 });
        const b = new Game(players(3, true), { seed: 5 });
        for (let i = 0; i < 30; i++) {
            runCpuStep(a);
            runCpuStep(b);
        }
        expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands));
    });

    it('強さの設定は やさしい・ふつう・つよい の3つ', () => {
        expect(Object.keys(PROFILES).sort()).toEqual(['easy', 'normal', 'strong']);
    });

    it('古い名前は3段階に読み替え、知らない名前はふつうにする', () => {
        for (const old of ['easy', 'practice', 'novice', '見習い']) expect(normalizeLevel(old)).toBe('easy');
        for (const old of ['strong', 'hard', 'expert', 'master']) expect(normalizeLevel(old)).toBe('strong');
        for (const other of ['normal', undefined, null, 'random', 'zzz']) expect(normalizeLevel(other)).toBe('normal');
    });

    it('旧名（hard）の席も、つよいとして最後まで進む', () => {
        const game = playOut(new Game(players(3, true).map((p, i) => ({ ...p, cpuLevel: ['hard', 'easy', 'practice'][i] })), { seed: 21 }));
        expect(game.isOver()).toBe(true);
    });

    it('やさしい < ふつう（同じシードの3人戦で、ふつうの得点が大きく上回る）', () => {
        const total = [0, 0];
        [1, 2, 3].forEach(seed => {
            const game = playOut(new Game(players(3, true).map((p, i) => ({ ...p, cpuLevel: i === 0 ? 'normal' : 'easy' })), { seed }));
            expect(game.isOver()).toBe(true);
            total[0] += game.results.find(r => r.id === 0).total;
            total[1] += game.results.filter(r => r.id !== 0).reduce((s, r) => s + r.total, 0) / 2;
        });
        expect(total[0]).toBeGreaterThan(total[1] * 1.5);
    });

    it('つよいは、重みを持たないつよいに勝ち越す（2人戦、席を入れ替えて、決まったシード）', () => {
        const plain = { ...PROFILES.strong, weights: undefined };
        let wins = 0;
        for (let i = 0; i < 8; i++) {
            const me = i % 2;
            const game = new Game(players(2, true), { seed: 100 + Math.floor(i / 2), short: true });
            while (!game.isOver() && runCpuStep(game, game.current, game.current === me ? PROFILES.strong : plain));
            if (game.winners.includes(me)) wins++;
        }
        expect(wins).toBeGreaterThanOrEqual(5);
    });

    it('ふつう < つよい（2人戦、席を入れ替えて、決まったシード）', () => {
        const r = runMatches({ games: 40, profiles: ['strong', 'normal'], seedBase: 1 });
        expect(r.finished).toBe(40);
        expect(r.byLevel.strong).toBeGreaterThanOrEqual(26);
    }, 120000);
});
