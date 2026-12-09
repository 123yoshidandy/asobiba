import { describe, it, expect } from 'vitest';
import Game, { rankOf } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, memoryOf, cpuActors } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, findMiss, flipTwo, snapshot } from './helpers.js';

describe('CPU の強さ', () => {
    it('選べる強さは3段階。古い名前や知らない名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('???')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        Object.keys(LEVELS).forEach(level => expect(PROFILES[level]).toBeTruthy());
    });

    it('つよいはふつうに、ふつうはやさしいに勝ち越す', () => {
        const strong = runMatches({ games: 40, profiles: ['strong', 'normal'] });
        const normal = runMatches({ games: 40, profiles: ['normal', 'easy'] });
        expect(strong.stuck + normal.stuck).toBe(0);
        expect(strong.wins[0]).toBeGreaterThan(30);
        expect(normal.wins[0]).toBeGreaterThan(30);
    });

    it('1人で全部そろえる手数は、強いほど少ない', () => {
        const avg = (list) => list.reduce((s, v) => s + v, 0) / list.length;
        const turns = (level) => avg(runMatches({ games: 12, profiles: [level], count: 40 }).turns);
        expect(turns('strong')).toBeLessThan(turns('normal'));
        expect(turns('normal')).toBeLessThan(turns('easy'));
    });
});

describe('CPU の記憶', () => {
    it('めくられていない札は覚えていない（伏せた札をのぞかない）', () => {
        const game = makeGame(1);
        expect(memoryOf(game, 0, PROFILES.strong).size).toBe(0);
        const miss = findMiss(game);
        flipTwo(game, miss);
        const memory = memoryOf(game, 0, PROFILES.strong);
        expect([...memory.keys()].sort((a, b) => a - b)).toEqual([...miss].sort((a, b) => a - b));
    });

    it('ふつうは直近の数枚だけ、つよいは古い札もほぼ覚えている', () => {
        const game = new Game(players(2, true), { seed: 3, count: 52 });
        // はずれだけを16回（32枚）めくる
        const order = game.cards.map((_, index) => index);
        for (let i = 0; i < 16; i++) {
            const a = order.find(index => !game.seen.includes(index));
            const b = order.find(index => index !== a && !game.seen.includes(index) && rankOf(game.cards[index]) !== rankOf(game.cards[a]));
            flipTwo(game, [a, b]);
        }
        expect(memoryOf(game, 0, PROFILES.normal).size).toBe(PROFILES.normal.span);
        expect(memoryOf(game, 0, PROFILES.strong).size).toBeGreaterThan(26);
        expect(memoryOf(game, 0, PROFILES.random).size).toBe(0);
    });

    it('覚えている2枚がそろうなら、それをめくる', () => {
        // 同じ数字の2枚を、別々の手番で見せる
        const game = makeGame(11);
        const first = 0;
        const partner = game.cards.findIndex((card, index) => index !== first && rankOf(card) === rankOf(game.cards[first]));
        const fillers = game.cards.flatMap((card, index) => (rankOf(card) !== rankOf(game.cards[first]) ? [index] : []));
        flipTwo(game, [first, fillers[0]]);
        const other = fillers.find(index => index !== fillers[0] && rankOf(game.cards[index]) !== rankOf(game.cards[fillers[0]]));
        flipTwo(game, [partner, other]);
        const seat = game.turn;
        const one = chooseCpuCommand(game, seat, PROFILES.normal);
        expect([first, partner]).toContain(one.index);
        game.applyCommand(seat, one);
        const two = chooseCpuCommand(game, seat, PROFILES.normal);
        expect([first, partner]).toContain(two.index);
        game.applyCommand(seat, two);
        expect(game.players[seat].pairs).toBe(1);
    });

    it('手を決めるだけでは状態を変えず、同じ局面なら同じ手になる', () => {
        const game = new Game(players(2, true), { seed: 5 });
        const before = snapshot(game);
        const a = chooseCpuCommand(game, game.turn, PROFILES.easy);
        const b = chooseCpuCommand(game, game.turn, PROFILES.easy);
        expect(a).toEqual(b);
        expect(snapshot(game)).toBe(before);
        expect(chooseCpuCommand(game, (game.turn + 1) % 2, PROFILES.normal)).toBe(null);
        expect(cpuActors(game)).toEqual([game.turn]);
    });
});
