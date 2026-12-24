import { describe, it, expect } from 'vitest';
import Game, { cleanText, livesFor, outOfOrder } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { suggest } from '../public/js/cpu-player.js';
import { THEMES } from '../public/js/themes.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const people = (n, cpu = false) => Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}`, isCPU: cpu }));
const playAll = (game) => {
    for (let i = 0; i < 1000 && !game.isOver(); i++) {
        const seat = game.actors()[0];
        expect(game.applyCommand(seat, suggest(game, seat)), game.lastError).toBe(true);
    }
    return game;
};

describe('決まり', () => {
    it('お題の言葉は20語ずつで、重ならない', () => {
        for (const theme of THEMES) {
            const texts = theme.words.map(w => w[0]);
            expect(texts).toHaveLength(20);
            expect(new Set(texts).size).toBe(20);
            expect(theme.words.every(([, n]) => n >= 1 && n <= 100)).toBe(true);
        }
    });

    it('おすすめの手だけで、2〜8人とも最後まで進む', () => {
        for (let n = 2; n <= 8; n++) expect(playAll(new Game(people(n), { seed: n })).isOver()).toBe(true);
    });

    it('記録からの再現', () => {
        const game = playAll(new Game(people(4), { seed: 9 }));
        const { players, options, commands } = game.persist();
        expect(Game.replay(players, options, commands).row).toEqual(game.row);
    });

    it('開く前のビューに、ほかの人の数・言葉の表の数・シードは入らない', () => {
        const game = new Game(people(4), { seed: 3 });
        const view = createGameView(game, 1);
        expect(view.cards.filter(c => c.number !== null).map(c => c.seat)).toEqual([1]);
        expect(createGameView(game, null).cards.every(c => c.number === null)).toBe(true);
        expect(view.words.every(w => Object.keys(w).join() === 'id,text')).toBe(true);
        expect(JSON.stringify(view)).not.toContain('seed');
    });

    it('自由な言葉は、CPU がいないときだけ。数字は使えない', () => {
        expect(cleanText('50点')).toBeNull();
        expect(cleanText('５')).toBeNull();
        expect(new Game(people(2), { seed: 1 }).applyCommand(0, { type: 'clue', text: 'くじら' })).toBe(true);
        const mixed = new Game([{ name: 'a' }, { name: 'c', isCPU: true }], { seed: 1 });
        expect(mixed.applyCommand(0, { type: 'clue', text: 'くじら' })).toBe(false);
    });

    it('抜けば小さい順になる、いちばん少ない札が外れ', () => {
        expect(outOfOrder([10, 20, 30])).toEqual([]);
        expect(outOfOrder([90, 10, 20, 30])).toEqual([0]);
        expect(outOfOrder([10, 30, 20, 40])).toEqual([2]);
        expect(outOfOrder([40, 30, 20, 10])).toHaveLength(3);
    });

    it('外れた札の枚数だけライフが減る', () => {
        const game = new Game(people(4), { seed: 2 });
        while (game.phase === 'clue') game.applyCommand(game.actors()[0], suggest(game, game.actors()[0]));
        game.cards.forEach((c, i) => { c.number = 90 - i * 10; });
        while (game.phase === 'place') game.applyCommand(game.actors()[0], { type: 'place', pos: game.row.length });
        expect(game.result.missed).toHaveLength(3);
        expect(game.lives).toBe(livesFor(4) - 3);
        expect(game.isOver()).toBe(true);
    });
});

describe('CPU', () => {
    it('つよい・ふつう・やさしい・でたらめの順に成功する', () => {
        const [strong, normal, easy, random] = ['strong', 'normal', 'easy', 'random'].map(level => runMatches({ games: 300, level, count: 4 }));
        expect(strong.win).toBeGreaterThan(normal.win);
        expect(normal.win).toBeGreaterThan(easy.win);
        expect(random.win).toBeLessThan(0.05);
        expect(strong.stuck + normal.stuck + easy.stuck + random.stuck).toBe(0);
    });
});
