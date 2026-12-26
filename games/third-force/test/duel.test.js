import { describe, it, expect } from 'vitest';
import { playDuel, tallyDuel, DUEL_GAMES } from '../public/js/duel.js';
import { BUILTIN } from '../public/js/cpu-tactics.js';
import { encodeTactic, decodeTactic } from '../public/js/codec.js';

const { offense, defense, sample } = BUILTIN;

describe('挑戦状の3戦', () => {
    it('同じ2つの戦術なら、同じ結果。名前や、共有コードを通したかには寄らない', () => {
        const games = playDuel(sample, offense);
        expect(games).toHaveLength(DUEL_GAMES);
        const again = playDuel({ ...sample, name: 'ほか' }, decodeTactic(encodeTactic(offense)));
        expect(again.map((g) => [g.seed, g.seat, g.result, g.life])).toEqual(games.map((g) => [g.seed, g.seat, g.result, g.life]));
    });

    it('相手の側から挑むと、同じ3戦の裏返し（挑む側が有利にならない）', () => {
        const a = playDuel(offense, defense);
        const b = playDuel(defense, offense);
        expect(b.map((g) => g.seed)).toEqual(a.map((g) => g.seed));
        expect(b.map((g) => g.seat)).toEqual(a.map((g) => 1 - g.seat));
        expect(b.map((g) => g.result + a[b.indexOf(g)].result)).toEqual([0, 0, 0]);
    });

    it('左右の席は、戦いごとに入れ替わる', () => {
        const seats = playDuel(sample, offense).map((g) => g.seat);
        expect(seats[0]).toBe(seats[2]);
        expect(seats[1]).toBe(1 - seats[0]);
    });

    it('勝ち負けを数える', () => {
        const games = playDuel(offense, sample);
        const t = tallyDuel(games);
        expect(t.wins + t.losses + t.draws).toBe(DUEL_GAMES);
    });
});
