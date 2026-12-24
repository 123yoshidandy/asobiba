import { describe, it, expect } from 'vitest';
import { normalizeLevel, suggest, hiddenSlots, probabilities } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { rig, B, W } from './helpers.js';

describe('CPU', () => {
    it('古い強さの名前や知らない名前を読み替える', () => {
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('?')).toBe('normal');
    });

    it.each(['easy', 'normal', 'strong'])('%s どうしで、最後まで進む', (level) => {
        for (const [seed, count] of [[1, 2], [2, 3], [3, 4]]) {
            expect(playMatch({ profiles: Array(count).fill(level), seed }).game.isOver()).toBe(true);
        }
    });

    it('相手の伏せた数と山が違っても、見える情報が同じなら同じ手', () => {
        const a = rig({ rows: [[B(1), B(8)], [[W(3), true], W(9)]], drawn: W(5), deck: [B(0)] });
        const b = rig({ rows: [[B(1), B(8)], [[W(3), true], W(11)]], drawn: W(5), deck: [B(2)] });
        expect(suggest(a, 0)).toEqual(suggest(b, 0));
    });

    it('左右の札で1つに決まる札は、確率1になる', () => {
        const game = rig({ rows: [[B(0), B(1)], [[W(3), true], B(4), [W(4), true]]] });
        const [slot] = probabilities(hiddenSlots(game.observe(0))).flat();
        expect(slot.p[B(4)]).toBeCloseTo(1);
        expect(suggest(game, 0)).toEqual({ type: 'guess', target: 1, index: 1, value: 4 });
    });

    it('つよい > ふつう > やさしい', () => {
        expect(runMatches({ games: 200, profiles: ['strong', 'normal'] }).wins[0]).toBeGreaterThan(120);
        expect(runMatches({ games: 200, profiles: ['normal', 'easy'] }).wins[0]).toBeGreaterThan(120);
    }, 60000);
});
