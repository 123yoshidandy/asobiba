import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decidePlay, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 60000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・人数でも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (const n of [2, 3, 4, 5]) {
                for (let seed = 1; seed <= (profile === PROFILES.strong ? 1 : 4); seed++) { // 読みは重いので少なめ
                    const game = playOut(new Game(players(n, true), { seed }), profile);
                    expect(game.isOver()).toBe(true);
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
        }
    });

    it('ジョーカーなし・1ラウンドの設定でも進む', () => {
        const game = playOut(new Game(players(4, true), { seed: 3, joker: false, rounds: 1 }), PROFILES.normal);
        expect(game.isOver()).toBe(true);
        expect(game.round).toBe(1);
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(4, true), { seed: 7 });
        const b = new Game(players(4, true), { seed: 7 });
        [b.players[1].hand, b.players[2].hand] = [b.players[2].hand, b.players[1].hand];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
    });

    it('つよい（読み）：ほかの人の手札の中身と山札の並びで、手が変わらない', () => {
        for (const n of [2, 4]) {
            const game = new Game(players(n, true), { seed: 11, rounds: 1 });
            for (let i = 0; i < 16 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                const before = chooseCpuCommand(game, seat, PROFILES.strong);
                const others = game.players.filter(p => p.id !== seat);
                const kept = others.map(p => p.hand);
                const stock = game.stock;
                const pool = [...stock, ...others.flatMap(p => p.hand)].reverse();
                others.forEach(p => { p.hand = pool.splice(0, p.hand.length); });
                game.stock = pool;
                expect(chooseCpuCommand(game, seat, PROFILES.strong)).toEqual(before);
                others.forEach((p, k) => { p.hand = kept[k]; });
                game.stock = stock;
                runCpuStep(game, seat, PROFILES.strong);
            }
        }
    });

    it('親でないとき：出せる札のうち一番高い札を出す。ジョーカーは取っておく', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3D', '8D', 'KD', 'JK', '2S'], ['4C', '5C']] });
        playCards(game, ['9D']);
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.strong)).toBe('KD');
    });

    it('出せる札がジョーカーだけなら、ジョーカーを出す。手札が2枚以下でも出す', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3H', 'JK', '2S', '5H'], ['4C', '5C']] });
        playCards(game, ['9D']);
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.strong)).toBe('JK');
        const small = makeGame(1, 3);
        setup(small, { hands: [['9D', '2C'], ['3D', 'JK'], ['4C', '5C']] });
        playCards(small, ['9D']);
        expect(decidePlay(viewOf(small, 1), fixed, PROFILES.strong)).toBe('JK');
    });

    it('出せる札がなければ、山札から引く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3H', '5S'], ['4C', '5C']] });
        playCards(game, ['9D']);
        expect(chooseCpuCommand(game, 1, PROFILES.strong)).toEqual({ type: 'draw' });
    });

    it('残りが1枚か0枚になる札は宣言する（つよいは忘れない）。忘れる強さもある', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3H', '5S'], ['4C', '5C']] });
        expect(chooseCpuCommand(game, 0, PROFILES.strong).declare).toBe(true);
        let forgot = 0;
        for (let seed = 1; seed <= 200; seed++) {
            const g = new Game(players(3, true), { seed });
            setup(g, { hands: [['9D', '2C'], ['3H', '5S'], ['4C', '5C']] });
            if (!chooseCpuCommand(g, 0, PROFILES.random).declare) forgot++;
        }
        expect(forgot).toBeGreaterThan(30);
        expect(forgot).toBeLessThan(140);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('つよい（読み）は、ふつうに勝ち越す', () => {
        const s = runMatches({ games: 16, profiles: ['strong', 'normal', 'normal', 'normal'] }); // 読みは重いので少なめ
        expect(s.finished).toBe(16);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.27);
    });

    it('強さの順：やさしい < ふつう < つよいの決め方（ふつうはやさしいに勝ち越す）', () => {
        const a = runMatches({ games: 120, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.finished).toBe(120);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.35);
        const b = runMatches({ games: 300, profiles: ['easy', 'normal', 'hint', 'easy'] }); // 読まない決め方で順を比べる
        expect(b.wins[2]).toBeGreaterThan(b.wins[1]);
        expect(b.wins[1]).toBeGreaterThan(b.wins[0]);
    });
});
