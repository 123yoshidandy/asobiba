import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideMove, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { players, makeGame, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 5000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・人数でも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.hint, PROFILES.random]) {
            for (let seed = 1; seed <= 9; seed++) {
                const game = playOut(new Game(players(2 + seed % 3, true), { seed, target: seed % 2 ? 7 : 11 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('つよい（試し打ち）も、打てる手を選んで進む', () => {
        const game = new Game(players(3, true), { seed: 3 });
        for (let i = 0; i < 12; i++) expect(runCpuStep(game, cpuActors(game)[0], PROFILES.strong)).toBe(true);
    });

    it('つよいは、どの人数でも、スコポーネでも、最後まで進む（試し打ちの回数を減らして確かめる）', () => {
        const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 200 } };
        for (const [count, scopone] of [[2, false], [3, false], [4, false], [4, true]]) {
            const game = playOut(new Game(players(count, true), { seed: 5, target: 7, ...(scopone ? { scopone } : {}) }), light);
            expect(game.isOver()).toBe(true);
        }
    });

    it('ほかの人の手札（と山札）で、手を変えない（のぞかない）', () => {
        const a = new Game(players(3, true), { seed: 7 });
        const b = new Game(players(3, true), { seed: 7 });
        const seat = a.turn;
        // ほかの人の手札と山札を、見えていない札どうしで入れ替える
        const [x, y] = [1, 2].map(i => b.players[(seat + i) % 3]);
        [x.hand, y.hand] = [y.hand, x.hand];
        b.deck = [...b.deck].reverse();
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('つよい：場を全部取れるなら（最後の1手でなければ）スコパを取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'AD', '6B'], ['7C', '9D', 'KS']], table: ['4C'], deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ card: '4S', take: ['4C'] });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.normal)).toEqual({ card: '4S', take: ['4C'] });
    });

    it('セッテベッロ（コインの7）を取れるなら、取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['7S', 'AD', '6B'], ['7C', '9D', 'KS']], table: ['7D', '3C', '2D', 'KC'], deck: 20 });
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            expect(decideMove(viewOf(game, 0), fixed, profile)).toEqual({ card: '7S', take: ['7D'] });
        }
    });

    it('取れる組み合わせが複数あるときは、価値の高い札を取る方を選ぶ', () => {
        const game = makeGame(1);
        // 7 を、4＋3（コイン）か 5＋2（棍棒）のどちらでも取れる。コインの方を取る
        setup(game, { hands: [['7S', 'KB'], ['7C', '9D']], table: ['4D', '3D', '5B', '2B', 'QC'], deck: 20 });
        expect(decideMove(viewOf(game, 0), createRandom(1), PROFILES.strong).take.sort()).toEqual(['3D', '4D']);
    });

    it('つよい：取れないときは、価値の低い札を、相手にスコパされにくいように置く', () => {
        const game = makeGame(1);
        // 取れる札はない。コインの7を置くより、棍棒の A を置く
        setup(game, { hands: [['7D', 'AB'], ['7C', '9D']], table: ['KC'], deck: 20 });
        expect(decideMove(viewOf(game, 0), createRandom(1), PROFILES.strong)).toEqual({ card: 'AB', take: [] });
    });

    it('どの強さも、打てる手だけを選ぶ（断られない）', () => {
        const game = makeGame(3, { count: 4 });
        for (const profile of Object.values(PROFILES)) {
            const move = decideMove(viewOf(game, 0), fixed, profile);
            expect(game.legalFor(0).some(m => m.card === move.card && m.take.join() === move.take.join())).toBe(true);
        }
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['easy', 'practice', 'novice'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('試し打ちは、試し打ちをしない決め方より点を多く取る（回数を減らして確かめる）', () => {
        const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 500 } };
        let diff = 0;
        for (let i = 0; i < 24; i++) {
            const game = new Game(players(2, true), { seed: 100 + (i >> 1), target: 7 });
            const seat = i % 2;
            while (!game.isOver()) runCpuStep(game, game.turn, game.turn === seat ? light : PROFILES.hint);
            diff += game.players[seat].score - game.players[1 - seat].score;
        }
        expect(diff).toBeGreaterThan(0);
    });

    it('強さの順：試し打ちをしないつよいはふつうに、ふつうはやさしいに、やさしいはでたらめと互角', () => {
        const s2 = runMatches({ games: 300, profiles: ['hint', 'normal'] });
        expect(s2.finished).toBe(300);
        expect(s2.wins[0] / s2.finished).toBeGreaterThan(0.62);
        const s4 = runMatches({ games: 300, profiles: ['hint', 'normal', 'normal', 'normal'] });
        expect(s4.finished).toBe(300);
        expect(s4.wins[0] / s4.finished).toBeGreaterThan(0.31);
        const a = runMatches({ games: 300, profiles: ['normal', 'easy'] });
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.72);
        const b = runMatches({ games: 300, profiles: ['easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.45);
    });
});
