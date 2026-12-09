import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decide, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 200) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・人数でも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (const n of [2, 3, 4]) {
                for (let seed = 1; seed <= 4; seed++) {
                    const game = playOut(new Game(players(n, true), { seed }), profile);
                    expect(game.isOver()).toBe(true);
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(3, true), { seed: 7 });
        const b = new Game(players(3, true), { seed: 7 });
        const me = a.turn;
        const [x, y] = [(me + 1) % 3, (me + 2) % 3];
        [b.players[x].hand, b.players[y].hand] = [b.players[y].hand, b.players[x].hand];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, me, profile)).toEqual(chooseCpuCommand(b, me, profile));
    });

    it('どの強さでも、選ぶ手は、今できる手のどれか（取れる札があれば、必ず取る手）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7C', '2D', 'KS'], ['3S'], ['4H']], field: ['7H', '9D'], turn: 0 });
        for (const profile of Object.values(PROFILES)) {
            const command = chooseCpuCommand(game, 0, profile);
            expect(game.legalFor(0)).toContainEqual(command);
            if (command.card === '7C') expect(command.target).toBe('7H');
        }
    });

    it('ふつう：取れる手のうち、点が一番高い手を選ぶ。絵札が複数あれば、高い絵札を取る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['QC', '2D'], ['5S'], ['4H']], field: ['JH', 'KD', '9D'], turn: 0 });
        expect(decide(viewOf(game, 0), fixed, PROFILES.normal)).toEqual({ type: 'play', card: 'QC', target: 'KD' });
    });

    it('ふつう：取れる札がなければ、点の低い札を場に置く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['KC', '3D', '9H'], ['5S'], ['4H']], field: ['2S', '7H'], turn: 0 });
        expect(decide(viewOf(game, 0), fixed, PROFILES.normal).card).not.toBe('KC');
    });

    it('つよい：相手に取られやすい高い札を、場に残さない手を選ぶ', () => {
        // 手札は 3 か K。場に K を置くと絵札が多く残っていて取られやすいので、3 を置く
        const game = makeGame(1, 3);
        setup(game, { hands: [['KC', '3D'], ['5S', '6S'], ['4H', '8H']], field: ['2S', '9H'], turn: 0 });
        expect(decide(viewOf(game, 0), fixed, PROFILES.strong).card).toBe('3D');
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：やさしい < ふつう < つよい（つよいはふつうに勝ち越し、ふつうはやさしいに勝ち越す）', () => {
        const s = runMatches({ games: 300, profiles: ['strong', 'normal', 'normal'] });
        expect(s.finished).toBe(300);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.45);
        const a = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy'] });
        expect(a.finished).toBe(300);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.5);
        const b = runMatches({ games: 400, profiles: ['easy', 'normal', 'strong'] });
        expect(b.wins[2]).toBeGreaterThan(b.wins[1]);
        expect(b.wins[1]).toBeGreaterThan(b.wins[0]);
    });
});
