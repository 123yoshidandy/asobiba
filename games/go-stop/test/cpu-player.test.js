import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, normalizeLevel, decide, potential, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { idByTag } from '../public/js/cards.js';
import { players, setup, c, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('強さは「やさしい・ふつう・つよい」の3段階で、古い名前や知らない名前は読み替える', () => {
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'novice'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['strong', 'hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'strong']);
        expect([undefined, null, 'normal', '見習い', 'x'].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal', 'normal']);
    });

    it('全員 CPU の試合が、どの強さでも10シードとも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 10; seed++) {
                const game = playOut(new Game(players(true), { seed, rounds: seed % 2 ? 1 : 5, threshold: [3, 5, 7][seed % 3] }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('相手の手札や山の中身で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        const seat = a.turn;
        const other = 1 - seat;
        // 相手の手札と山の中身を入れ替える（自分の手札と場はそのまま）
        const swapped = [...b.players[other].hand];
        b.players[other].hand = b.stock.slice(0, swapped.length);
        b.stock = [...swapped, ...b.stock.slice(swapped.length)];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('つよい：取れる札があるときは、取らずに場に置くことをしない', () => {
        const game = new Game(players(true), { seed: 2 });
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)]], field: [c(1, 3), c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1), c(12, 2)] });
        const view = createGameView(game, 0, { events: false });
        expect(decide(view, () => 0.5, PROFILES.strong)).toMatchObject({ type: 'play', card: c(1, 2) });
    });

    it('つよい：役の見込みで選ぶ（光や短冊をそろえる側の見込みが高い）', () => {
        const red = idByTag('red');
        expect(potential([red[0], red[1]], [])).toBeGreaterThan(potential([red[0]], []));
        expect(potential([red[0], red[1]], [red[2]])).toBeLessThan(potential([red[0], red[1]], []));
    });

    it('つよいは、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す（決まったシードの小さな試合）', () => {
        const strong = runMatches({ games: 40, profiles: ['strong', 'normal'] });
        expect(strong.stuck).toBe(0);
        expect(strong.wins[0]).toBeGreaterThan(strong.wins[1] * 1.3);
        const normal = runMatches({ games: 40, profiles: ['normal', 'easy'] });
        expect(normal.stuck).toBe(0);
        expect(normal.wins[0]).toBeGreaterThan(normal.wins[1] * 1.3);
    });

    it('つよい：相手がゴーをしていれば、必ずストップ（相手のゴーバクで2倍）', () => {
        const game = new Game(players(true), { seed: 2, threshold: 3 });
        setup(game, { hands: [[c(12, 1), c(9, 2), c(8, 2), c(2, 2)], [c(9, 3)]], field: [c(7, 3)], stock: [c(12, 2)], captured: [idByTag('red'), []], turn: 0, go: [0, 1] });
        game.phase = 'go';
        const view = createGameView(game, 0, { events: false });
        expect(decide(view, () => 0.5, PROFILES.strong)).toEqual({ type: 'go', call: false });
    });

    it('どの強さも、ゴーかストップかを選べる', () => {
        const game = new Game(players(true), { seed: 2, threshold: 3 });
        setup(game, { hands: [[c(12, 1), c(9, 2)], [c(9, 3)]], field: [c(7, 3)], stock: [c(12, 2)], captured: [idByTag('red'), []], turn: 0 });
        game.phase = 'go';
        for (const profile of Object.values(PROFILES)) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(command.type).toBe('go');
            expect(typeof command.call).toBe('boolean');
        }
    });
});
