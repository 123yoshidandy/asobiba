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
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.hint, PROFILES.random]) {
            for (let seed = 1; seed <= 10; seed++) {
                const game = playOut(new Game(players(true), { seed, rounds: seed % 2 ? 1 : 3 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('つよい（試し打ち）でも、最後まで進む', () => {
        expect(playOut(new Game(players(true), { seed: 3, rounds: 1 }), PROFILES.strong).isOver()).toBe(true);
    });

    it('相手の手札や山の中身で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true), { seed: 7 });
        const b = new Game(players(true), { seed: 7 });
        const seat = a.turn;
        // 相手2人の手札と山の中身を入れ替える（自分の手札と場はそのまま）
        for (const other of [0, 1, 2].filter(id => id !== seat)) {
            const swapped = [...b.players[other].hand];
            b.players[other].hand = b.stock.slice(0, swapped.length);
            b.stock = [...swapped, ...b.stock.slice(swapped.length)];
        }
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('つよい：取れる札があるときは、取らずに場に置くことをしない', () => {
        const game = new Game(players(true), { seed: 2 });
        setup(game, { hands: [[c(1, 2), c(5, 2)], [c(9, 2)], [c(8, 2)]], field: [c(1, 3), c(2, 2), c(3, 2)], stock: [c(11, 3), c(12, 1), c(12, 2)] });
        const view = createGameView(game, 0, { events: false });
        expect(decide(view, () => 0.5, PROFILES.strong)).toMatchObject({ type: 'play', card: c(1, 2) });
    });

    it('つよい：役の見込みで選ぶ（光や短冊をそろえる側の見込みが高い）', () => {
        const red = idByTag('red');
        expect(potential([red[0], red[1]], [])).toBeGreaterThan(potential([red[0]], []));
        expect(potential([red[0], red[1]], [red[2]])).toBeLessThan(potential([red[0], red[1]], []));
    });

    it('相手の取った札から役を読む：相手が赤短の2枚をそろえているとき、残りの1枚を取る手を選ぶ', () => {
        const game = new Game(players(true), { seed: 2 });
        const [a, b, third] = idByTag('red');
        setup(game, { hands: [[third, c(12, 1)], [c(9, 2)], [c(8, 2)]], field: [c(3, 3), c(7, 3)], stock: [c(12, 2), c(8, 3)], captured: [[], [a, b], []] });
        expect(decide(createGameView(game, 0, { events: false }), () => 0.5, PROFILES.strong)).toMatchObject({ type: 'play', card: third });
    });

    it('試し打ちは、試し打ちをしない決め方より点を多く取る（回数を減らして確かめる）', () => {
        const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 400 } };
        let diff = 0;
        for (let i = 0; i < 45; i++) {
            const game = new Game(players(true), { seed: 100 + Math.floor(i / 3), rounds: 3 });
            const seat = i % 3;
            while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], cpuActors(game)[0] === seat ? light : PROFILES.hint);
            diff += game.players[seat].score * 3 - game.players.reduce((sum, p) => sum + p.score, 0);
        }
        expect(diff).toBeGreaterThan(0);
    });

    it('試し打ちをしないつよいは、ふつうに勝ち越し、ふつうは、やさしいに勝ち越す（決まったシードの小さな試合）', () => {
        const strong = runMatches({ games: 300, profiles: ['hint', 'normal', 'normal'] });
        expect(strong.stuck).toBe(0);
        expect(strong.wins[0]).toBeGreaterThan((strong.wins[1] + strong.wins[2]) / 2 * 1.3);
        const normal = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy'] });
        expect(normal.stuck).toBe(0);
        expect(normal.wins[0]).toBeGreaterThan((normal.wins[1] + normal.wins[2]) / 2 * 1.3);
    });

    it('続けるか上がるかも選べる（手札が少ないときは上がる）', () => {
        const game = new Game(players(true), { seed: 2 });
        const red = idByTag('red');
        setup(game, { hands: [[c(12, 1)], [c(9, 2), c(8, 2)], [c(7, 2), c(6, 2)]], field: [c(7, 3)], stock: [c(12, 2)], captured: [red, [], []], turn: 0 });
        game.phase = 'koi';
        const view = createGameView(game, 0, { events: false });
        expect(decide(view, () => 0.5, PROFILES.strong)).toEqual({ type: 'koi', call: false });
    });
});
