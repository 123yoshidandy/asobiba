import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decide, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { players, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（noise は0、blunder・milk の判定は 0.5）

describe('CPU', () => {
    it.each([3, 4, 5, 6, 7])('全員 CPU の%i人戦が、どの強さでも20シードとも最後まで進み、記録から再現できる', (n) => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.random]) {
            for (let seed = 1; seed <= 20; seed++) {
                const game = playOut(new Game(players(n, true), { seed }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    // 試し打ちの回数を減らした、つよい
    const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 60 } };

    it('つよい（試し打ち）でも、3〜7人戦が最後まで進む', () => {
        for (const n of [3, 4, 5, 6, 7]) expect(playOut(new Game(players(n, true), { seed: n }), light).isOver()).toBe(true);
    });

    it('試し打ちは、試し打ちをしない決め方より多く勝つ', () => {
        let wins = 0;
        for (let i = 0; i < 40; i++) {
            const game = new Game(players(4, true), { seed: 100 + i });
            const seat = i % 4;
            while (!game.isOver()) runCpuStep(game, game.turn, game.turn === seat ? light : PROFILES.hint);
            if (game.winners.includes(seat)) wins += 1 / game.winners.length;
        }
        expect(wins).toBeGreaterThan(14);
    });

    it('ほかの人のチップの数や山札の並びで、手を変えない（のぞかない）', () => {
        const a = new Game(players(4, true), { seed: 7 });
        const b = new Game(players(4, true), { seed: 7 });
        const others = [0, 1, 2, 3].filter(seat => seat !== a.turn);
        others.forEach(seat => { b.players[seat].chips = 1; });
        b.deck.reverse();
        b.removed = [...b.removed].reverse();
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(a, a.turn, profile)).toEqual(chooseCpuCommand(b, b.turn, profile));
        }
    });

    it('チップがなければ取る', () => {
        const game = new Game(players(3, true), { seed: 1 });
        setup(game, { current: 35, pot: 0, turn: 0, chips: [0, 11, 11] });
        Object.values(PROFILES).forEach(profile => expect(chooseCpuCommand(game, 0, profile)).toEqual({ type: 'take' }));
    });

    it('大きなカードはチップなしでは取らず、チップが十分たまれば取る', () => {
        const game = new Game(players(4, true), { seed: 1 });
        setup(game, { current: 30, pot: 0, turn: 0, chips: [11, 11, 11, 11], cards: [[], [], [], []] });
        expect(decide(createGameView(game, 0), fixed, PROFILES.normal)).toEqual({ type: 'pass' });
        setup(game, { pot: 26 });
        expect(decide(createGameView(game, 0), fixed, PROFILES.normal)).toEqual({ type: 'take' });
    });

    it('チップが少ないほど、早めに取る', () => {
        const game = new Game(players(4, true), { seed: 1 });
        setup(game, { current: 20, pot: 8, turn: 0, cards: [[], [], [], []] });
        setup(game, { chips: [11, 11, 11, 11] });
        expect(decide(createGameView(game, 0), fixed, PROFILES.normal)).toEqual({ type: 'pass' });
        setup(game, { chips: [1, 11, 11, 11] });
        expect(decide(createGameView(game, 0), fixed, PROFILES.normal)).toEqual({ type: 'take' });
    });

    it('自分にだけつながるカードは、回してチップを集める。ほかの人にもつながるなら、すぐ取る', () => {
        const game = new Game(players(4, true), { seed: 1 });
        setup(game, { current: 27, pot: 0, turn: 0, chips: [8, 11, 11, 11], cards: [[26], [10], [12], [14]] });
        expect(decide(createGameView(game, 0), () => 0.1, PROFILES.hint)).toEqual({ type: 'pass' });
        setup(game, { cards: [[26], [28], [12], [14]] });
        expect(decide(createGameView(game, 0), () => 0.1, PROFILES.hint)).toEqual({ type: 'take' });
    });

    it('強さの順：ふつうはやさしいに圧勝し、試し打ちをしないつよいはふつうに勝ち越す', () => {
        const a = runMatches({ games: 200, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.finished).toBe(200);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 300, profiles: ['hint', 'normal', 'normal', 'normal'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.29);
    });

    it('やさしいは、85% ほどでたらめに選ぶ（ふつうと同じ手は2割に満たない）', () => {
        const game = new Game(players(4, true), { seed: 3 });
        let same = 0;
        let total = 0;
        for (let i = 0; i < 300 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            if (seat === undefined) break;
            const easy = chooseCpuCommand(game, seat, PROFILES.easy);
            const normal = chooseCpuCommand(game, seat, PROFILES.normal);
            if (game.players[seat].chips > 0) { total++; if (easy.type === normal.type) same++; }
            runCpuStep(game, seat, PROFILES.normal);
        }
        expect(same / total).toBeLessThan(0.75);
    });

    it('normalizeLevel：旧い id を読み替える', () => {
        expect(['hard', 'expert', 'master'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['practice', 'novice', '見習い'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy']);
        expect(['easy', 'normal', 'strong'].map(normalizeLevel)).toEqual(['easy', 'normal', 'strong']);
        expect([undefined, null, 'x', 'random', '__proto__'].map(normalizeLevel)).toEqual(Array(5).fill('normal'));
    });
});
