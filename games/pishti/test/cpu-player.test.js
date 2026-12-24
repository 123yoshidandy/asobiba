import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideMove, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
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
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 6; seed++) {
                const game = playOut(new Game(players(2 + seed % 3, true), { seed, target: [0, 51, 151][seed % 3] }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札・山札・場の伏せた札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(3, true), { seed: 7 });
        const b = new Game(players(3, true), { seed: 7 });
        const seat = a.turn;
        // ほかの人の手札と山札と場の伏せた札を、見えていない札どうしで入れ替える
        const [x, y] = [1, 2].map(i => b.players[(seat + i) % 3]);
        [x.hand, y.hand] = [y.hand, x.hand];
        b.deck = [...b.deck].reverse();
        b.pile = [...[...b.pile.slice(0, b.hidden)].reverse(), ...b.pile.slice(b.hidden)];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('場が1枚で、同じランクの札を持っていれば、ふつう・つよいはピシュティで取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', '8S', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['8D'], deck: 20 });
        for (const profile of [PROFILES.normal, PROFILES.strong]) expect(decideMove(viewOf(game, 0), fixed, profile)).toEqual({ card: '8S' });
    });

    it('つよい：場の1枚が J なら J で取り（20点）、点の小さい1枚には J を使わない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'JS', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['JD'], deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ card: 'JS' });
        setup(game, { hands: [['4S', 'JS', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['8D'], deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong).card).not.toBe('JS');
    });

    it('つよい：点の小さい場には J を使わず、取れる札で取る。取れる札がなければ、J 以外を置く', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'JS', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['3H', '6D', '5C'], hidden: 2, deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong).card).not.toBe('JS');
        setup(game, { hands: [['5S', 'JS', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['3H', '6D', '5C'], hidden: 2, deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ card: '5S' });
    });

    it('つよい：見えている点札が多い場には、J で取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4S', 'JS', '9C', 'KD'], ['7C', '9D', 'KS', 'QS']], pile: ['3H', '10D', 'AC', '2C', 'AH', 'JD'], hidden: 0, deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ card: 'JS' });
    });

    it('つよい：場が空のとき、点札（A・J・2C・10D）は出さない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '10D', 'JH', '8C'], ['7C', '9D', 'KS', 'QS']], pile: [], deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ card: '8C' });
    });

    it('どの強さも、打てる手だけを選ぶ（断られない）', () => {
        const game = makeGame(3, { count: 4 });
        for (const profile of Object.values(PROFILES)) {
            const move = decideMove(viewOf(game, 0), fixed, profile);
            expect(game.legalFor(0).some(m => m.card === move.card)).toBe(true);
        }
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['easy', 'practice', 'novice'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに、ふつうはやさしいに、やさしいはでたらめに勝ち越す', () => {
        const s2 = runMatches({ games: 400, profiles: ['strong', 'normal'] });
        expect(s2.finished).toBe(400);
        expect(s2.wins[0] / s2.finished).toBeGreaterThan(0.6);
        const s4 = runMatches({ games: 400, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(s4.finished).toBe(400);
        expect(s4.wins[0] / s4.finished).toBeGreaterThan(0.35);
        const a = runMatches({ games: 400, profiles: ['normal', 'easy'] });
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.6);
        const b = runMatches({ games: 400, profiles: ['easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
