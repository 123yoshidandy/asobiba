import { describe, it, expect } from 'vitest';
import Game, { legalMoves } from '../public/js/game.js';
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
                const game = playOut(new Game(players(2 + seed % 3, true), { seed, target: seed % 2 ? 11 : 21 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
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

    it('大カシノ（ダイヤの10）を取れるなら、ふつう・つよいは取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['10S', 'AH', '6C', '9D'], ['7C', '9C', 'KS', 'QS']], table: ['10D', '3C', '2D', 'KC'], deck: 20 });
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const move = decideMove(viewOf(game, 0), fixed, profile);
            expect(move.action).toBe('capture');
            expect(move.take).toContain('10D');
        }
    });

    it('つよい：A を取れるなら、取る', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '6H', '9C', 'KD'], ['7C', '9D', '4S', 'QS']], table: ['AD', '5C'], deck: 20 });
        expect(decideMove(viewOf(game, 0), fixed, PROFILES.strong)).toMatchObject({ card: 'AS', action: 'capture', take: ['AD'] });
    });

    it('つよい：取れないときは、価値の低い札を置く（A や大カシノは置かない）', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AS', '10D', 'KH', '8C'], ['7C', '9D', '4S', 'QS']], table: ['6C'], deck: 20 });
        const move = decideMove(viewOf(game, 0), fixed, PROFILES.strong);
        expect(['AS', '10D']).not.toContain(move.card);
    });

    it('ふつうは組を作らない。つよい・やさしい・でたらめは、候補に組を含む', () => {
        const game = makeGame(1);
        setup(game, { hands: [['4H', '7S', '9C', 'KD'], ['2C', '9D', '4S', 'QS']], table: ['3C'], deck: 20 });
        const moves = legalMoves(game.players[0].hand, game.table, game.builds, 0);
        expect(moves.some(m => m.action === 'build')).toBe(true);
        for (let i = 0; i < 30; i++) {
            expect(decideMove(viewOf(game, 0), () => 0.31 + i * 0.02, PROFILES.normal).action).not.toBe('build');
        }
    });

    it('どの強さも、打てる手だけを選ぶ（断られない）', () => {
        const game = makeGame(3, { count: 4 });
        for (const profile of Object.values(PROFILES)) {
            const move = decideMove(viewOf(game, 0), fixed, profile);
            expect(game.legalFor(0).some(m => m.card === move.card && m.action === move.action && m.take.join() === move.take.join())).toBe(true);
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
        const s2 = runMatches({ games: 200, profiles: ['strong', 'normal'] });
        expect(s2.finished).toBe(200);
        expect(s2.wins[0] / s2.finished).toBeGreaterThan(0.6);
        const s4 = runMatches({ games: 200, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(s4.finished).toBe(200);
        expect(s4.wins[0] / s4.finished).toBeGreaterThan(0.35);
        const a = runMatches({ games: 200, profiles: ['normal', 'easy'] });
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.65);
        const b = runMatches({ games: 200, profiles: ['easy', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.5);
    });
});
