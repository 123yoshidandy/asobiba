import { describe, it, expect } from 'vitest';
import Game, { CORNER_SLOTS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decide, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { players, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・どの人数でも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.hint, PROFILES.random]) {
            for (const [seed, count] of [[1, 2], [2, 3], [3, 4]]) {
                const game = playOut(new Game(players(true, count), { seed, rounds: 3 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    // 試し打ちの回数を減らした、つよい
    const light = { ...PROFILES.strong, rollout: { ...PROFILES.strong.rollout, rollouts: 100 } };

    it('つよい（試し打ち）でも、2〜4人の試合が最後まで進む', () => {
        for (const count of [2, 3, 4]) expect(playOut(new Game(players(true, count), { seed: count, rounds: 1 }), light).isOver()).toBe(true);
    });

    it('試し打ちは、試し打ちをしない決め方より点を多く取る（回数を減らして確かめる）', () => {
        const strong = { ...PROFILES.strong, rollout: { ...PROFILES.strong.rollout, rollouts: 300 } };
        let diff = 0;
        for (let i = 0; i < 80; i++) {
            const game = new Game(players(true, 4), { seed: 100 + (i >> 2), rounds: 3 });
            const seat = i % 4;
            while (!game.isOver()) runCpuStep(game, game.turn, game.turn === seat ? strong : PROFILES.hint);
            diff += game.scores[seat] * 4 - game.scores.reduce((sum, v) => sum + v, 0);
        }
        expect(diff).toBeGreaterThan(0);
    });

    it('ほかの人の手札・山札の順で、手を変えない（のぞかない）', () => {
        const a = new Game(players(true, 3), { seed: 7 });
        const b = new Game(players(true, 3), { seed: 7 });
        expect(a.turn).toBe(0);
        // 席1と席2の手札を入れ替え、山札の並びも変える。席0から見えるものは（枚数も）変わらない
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        b.deck.reverse();
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('基本の出し方：K は角へ。列はつなげる。残りは大きい札から置く', () => {
        const game = new Game(players(true), { seed: 1 });
        setup(game, { piles: { 0: ['8S'], 1: ['5H'] }, hands: [['KD', '7H', '4S'], ['3C']] });
        const basic = {}; // ふつうから、でたらめの揺れを除いた基本の決め方
        const pick = (g) => decide(createGameView(g, 0, { events: false }), createRandom(1), basic);
        expect(pick(game)).toMatchObject({ type: 'place', card: 'KD' });
        // 続けられる列があれば、つなぐ
        setup(game, { piles: { 0: ['JS'], 1: ['QD'] }, hands: [['2C'], ['3C']] });
        expect(pick(game)).toEqual({ type: 'move', from: 0, to: 1 });
        // 出せるものがなければ、番を終える
        setup(game, { piles: { 0: ['JS'], 1: ['QS'], 2: ['4H'], 3: ['8D'] }, hands: [['KC', 'AC'], ['3C']], deck: ['5C'] });
        CORNER_SLOTS.forEach(slot => { game.piles[slot] = ['KS']; }); // どの角も埋まっていて、黒の K に続く札はない
        expect(pick(game)).toEqual({ type: 'end' });
    });

    it('つよいは、並べ方を考えて出し切る（先に出す札で、あとの札が置けなくなる並びを避ける）', () => {
        const game = new Game(players(true), { seed: 1 });
        // 6♠ を 7♥ に置くと、5♥ が置けなくなる。6♠ を 7♦ に置けば、7♥ に 6♣ も続く
        setup(game, { piles: { 0: ['7H'], 1: ['7D'] }, hands: [['6S', '6C', '5H', '5D'], ['KC']] });
        let steps = 0;
        while (game.turn === 0 && !game.isOver() && steps++ < 20) runCpuStep(game, 0, PROFILES.strong);
        expect(game.players[0].hand.length === 0 || game.round > 1 || game.isOver()).toBe(true);
    });

    it('見える札だけで決める：ビューには、ほかの人の手札も山札の中身もない', () => {
        const game = new Game(players(true, 3), { seed: 3 });
        const view = createGameView(game, 0, { events: false });
        expect(view.hand).toEqual(game.players[0].hand);
        const text = JSON.stringify(view);
        [1, 2].forEach(seat => game.players[seat].hand.forEach(c => expect(text.includes(`"${c}"`)).toBe(false)));
        game.deck.forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：試し打ちをしないつよいはふつうに勝ち越し、ふつうはやさしいに大きく勝ち越し、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 60, profiles: ['hint', 'normal'], rounds: 3 });
        expect(s.finished).toBe(60);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.55);
        const a = runMatches({ games: 60, profiles: ['normal', 'easy'], rounds: 3 });
        expect(a.finished).toBe(60);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.8);
        const b = runMatches({ games: 100, profiles: ['easy', 'random'], rounds: 3 });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
