import { describe, it, expect } from 'vitest';
import { runMatches, playMatch } from '../scripts/cpu-match.mjs';
import { normalizeLevel } from '../public/js/cpu-player.js';

describe('CPU', () => {
    it.each([['easy', 'normal'], ['normal', 'normal', 'easy'], ['normal', 'easy', 'normal', 'easy']])('CPU だけの試合が最後まで進む（%s ほか）', (...levels) => {
        const r = runMatches({ games: 12, levels });
        expect(r.stuck).toBe(0);
        expect(r.finished).toBe(12);
    });

    it('古い名前は3段階に読み替え、知らない名前はふつうにする', () => {
        for (const old of ['easy', 'practice', 'novice', '見習い']) expect(normalizeLevel(old)).toBe('easy');
        for (const old of ['strong', 'hard', 'expert', 'master']) expect(normalizeLevel(old)).toBe('strong');
        for (const other of ['normal', undefined, null, 'random', 'zzz']) expect(normalizeLevel(other)).toBe('normal');
    });

    it('やさしい < ふつう < つよい の順に勝つ（シード固定の試合）', () => {
        const easy = runMatches({ games: 60, levels: ['easy', 'normal'] });
        expect(easy.stuck).toBe(0);
        expect(easy.wins[0]).toBeLessThan(easy.wins[1] * 0.2);
        const strong = runMatches({ games: 120, levels: ['strong', 'normal'] });
        expect(strong.stuck).toBe(0);
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1] * 1.3);
    });

    it('つよい・旧名の席も最後まで進む', () => {
        for (const levels of [['strong', 'normal', 'easy'], ['hard', 'expert', 'practice', 'normal']]) {
            const r = runMatches({ games: 10, levels });
            expect(r.stuck).toBe(0);
        }
    });

    it('同じシードなら CPU の試合も同じ展開になる', () => {
        const a = playMatch({ levels: ['normal', 'easy', 'normal'], seed: 9 });
        const b = playMatch({ levels: ['normal', 'easy', 'normal'], seed: 9 });
        expect(JSON.stringify(a.commands)).toBe(JSON.stringify(b.commands));
    });
});

describe('人数ごとのつよい', () => {
    it.each([[2, 0.77], [3, 0.65], [4, 0.5]])('%i人：つよい1人は、ふつうに大きく勝ち越す（固定シード）', (count, least) => {
        const r = runMatches({ games: 600, levels: ['strong', ...Array(count - 1).fill('normal')] });
        expect(r.stuck).toBe(0);
        expect(r.wins[0] / r.finished).toBeGreaterThan(least);
    });
});
