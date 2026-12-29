import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decidePlay, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { players, setup, playCards, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it.each([2, 3, 4])('%i人：全員 CPU の試合が、どの強さでも終わりまで進み、記録から再現できる', (count) => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= (profile === PROFILES.strong ? 2 : 8); seed++) {
                const game = playOut(new Game(players(count, true), { seed, target: 50 }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札や山札の中身で、手を変えない（のぞかない）', () => {
        const a = new Game(players(3, true), { seed: 7 });
        const b = new Game(players(3, true), { seed: 7 });
        // 席1・2の手札の中身を入れ替える（席0の手札はそのまま）
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('つよいは、対局の途中でも、ほかの人の手札と山札の並びで手が変わらない', () => {
        const game = new Game(players(3, true), { seed: 11 });
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            const before = chooseCpuCommand(game, seat, PROFILES.strong);
            const others = game.players.filter(p => p.id !== seat);
            const hands = others.map(p => p.hand);
            const { stock } = game;
            const pool = [...stock, ...hands.flat()].reverse();
            others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
            game.stock = pool;
            expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
            others.forEach((p, k) => { p.hand = hands[k]; });
            game.stock = stock;
            runCpuStep(game, seat, PROFILES.strong);
        }
    });

    it('出せる札がなければ引く。引けなければ手を返さない', () => {
        const game = new Game(players(2, true), { seed: 1 });
        setup(game, { hands: [['7C', '2D'], ['KH', '5S']], stock: ['QD'], turn: 0 });
        playCards(game, ['7C']);
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toEqual({ type: 'draw' });
        game.stock = [];
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toBe(null);
    });

    it('ふつう：続けるときは、点数の高い札から出す。始めるときは、一番長いスートの一番高い札', () => {
        const game = new Game(players(2, true), { seed: 1 });
        setup(game, { hands: [['7C', '2D'], ['3C', '7H', '9C', 'KS']], stock: ['QD'], turn: 0 });
        playCards(game, ['7C']);
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.normal)).toBe('9C');
        const lead = new Game(players(2, true), { seed: 1 });
        setup(lead, { hands: [['3C', '9C', '5C', 'KS', 'AD'], ['2H']], stock: ['QD'], turn: 0 });
        expect(decidePlay(viewOf(lead, 0), fixed, PROFILES.normal)).toBe('9C');
    });

    it('つよい：最後の1枚は迷わず出して上がる。A を持っていれば、強い札で取りに行く', () => {
        const game = new Game(players(2, true), { seed: 1 });
        setup(game, { hands: [['3C', 'AC', '9D', 'KH', '2S'], ['2H', '3H']], stock: ['QD'], turn: 0 });
        expect(['AC', 'KH']).toContain(decidePlay(viewOf(game, 0), fixed, PROFILES.strong));
    });

    it('つよい：相手が持っていないとわかっているスートで始めて、引かせる', () => {
        const game = new Game(players(2, true), { seed: 1 });
        setup(game, { hands: [['3C', '3D', '9H', '9S', 'KC'], ['2H', '5C', '6C']], stock: ['QD', 'JD', '8D'], turn: 0 });
        // 相手は、ハートとスペード・9 を持っていない（のに、山札にまだある）。ハートの 9 で始めるより、持っていないスートのほうがよい
        game.players[1].lacks = { suits: ['H', 'S'], ranks: ['9', '3'] };
        const card = decidePlay(viewOf(game, 0), fixed, PROFILES.strong);
        expect(['9H', '9S', '3D', '3C']).toContain(card);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに勝ち越し、ふつうは、やさしいに勝ち越し、やさしいは、でたらめより少し弱いくらい', () => {
        const s = runMatches({ games: 48, profiles: ['strong', 'normal'], target: 100 }); // 試し打ちは重いので少なめ
        expect(s.finished).toBe(48);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.6);
        const a = runMatches({ games: 200, profiles: ['normal', 'easy'], target: 100 });
        expect(a.finished).toBe(200);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.72);
        const b = runMatches({ games: 120, profiles: ['easy', 'random'], target: 100 });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.3);
    });
});
