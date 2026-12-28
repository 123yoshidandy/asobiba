import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decideBid, decidePlay, estimateTricks, calibratedTricks, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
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
            for (const n of [3, 4, 5]) {
                for (let seed = 1; seed <= (profile.search ? 1 : 3); seed++) {
                    const game = playOut(new Game(players(n, true), { seed, rounds: 'short' }), profile);
                    expect(game.isOver()).toBe(true);
                    const saved = game.persist();
                    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
                }
            }
        }
    });

    it('通常のラウンド数でも進む', () => {
        const game = playOut(new Game(players(4, true), { seed: 3 }), PROFILES.strong);
        expect(game.isOver()).toBe(true);
        expect(game.round).toBe(23);
    });

    it('宣言は、いつでも宣言できる数から選ぶ（親の制限も守る）', () => {
        for (const profile of Object.values(PROFILES)) {
            const game = new Game(players(4, true), { seed: 9, rounds: 'short' });
            let steps = 0;
            while (!game.isOver() && steps++ < 60000) {
                const seat = cpuActors(game)[0];
                if (game.phase === 'bid') expect(game.legalBids(seat)).toContain(chooseCpuCommand(game, seat, profile).bid);
                runCpuStep(game, seat, profile);
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(4, true), { seed: 7 });
        const b = new Game(players(4, true), { seed: 7 });
        [b.players[2].hand, b.players[3].hand] = [b.players[3].hand, b.players[2].hand];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, 1, profile)).toEqual(chooseCpuCommand(b, 1, profile));
    });

    it('出す番でも、ほかの人の手札で手を変えない', () => {
        const make = () => {
            const g = new Game(players(4, true), { seed: 5, rounds: 'short' });
            while (g.round < 3) runCpuStep(g, g.turn, PROFILES.strong);
            while (g.phase === 'bid') runCpuStep(g, g.turn, PROFILES.strong);
            return g;
        };
        const a = make();
        const b = make();
        const seat = a.turn;
        const [x, y] = [0, 1, 2, 3].filter(s => s !== seat).slice(0, 2);
        const stock = [b.players[x].hand, b.players[y].hand];
        [b.players[x].hand, b.players[y].hand] = [stock[1], stock[0]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('宣言の見積もり：強い手は多く、弱い手は少ない。平均は手札の枚数÷人数に合う', () => {
        const strong = makeGame(1, 4);
        setup(strong, { hands: [['AH', 'KH', 'QH', 'AS', '2D'], ['3C', '4C', '5C', '6C', '7C'], ['3D', '4D', '5D', '6D', '7D'], ['3S', '4S', '5S', '6S', '7S']], trump: '8H' });
        const weak = makeGame(1, 4);
        setup(weak, { hands: [['2C', '3D', '4S', '5C', '6D'], ['AH', 'KH', 'QH', 'AS', '2D'], ['3D', '4D', '5D', '6D', '7D'], ['3S', '4S', '5S', '6S', '7S']], trump: '8H' });
        expect(estimateTricks(viewOf(strong, 0))).toBeGreaterThan(estimateTricks(viewOf(weak, 0)) + 1.5);
        let sum = 0;
        for (let seed = 1; seed <= 100; seed++) {
            const g = new Game(players(4, true), { seed });
            g.round = 4; g.deal();
            sum += calibratedTricks(viewOf(g, 0));
        }
        expect(sum / 100).toBeGreaterThan(0.6);
        expect(sum / 100).toBeLessThan(1.6);
    });

    it('宣言：最強の手札は多く宣言し、弱い手札は 0 を宣言する', () => {
        const game = makeGame(1, 4);
        setup(game, { hands: [['AH', 'KH', 'QH', 'AS', 'AD'], ['2C', '3D', '4S', '5C', '6D'], ['3C', '4C', '5C', '6C', '7C'], ['3S', '4S', '5S', '6S', '7S']], trump: '8H', turn: 1 });
        game.handSize = 5;
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.strong)).toBeLessThanOrEqual(1);
        game.players[1].hand = ['AH', 'KH', 'QH', 'AS', 'AD'];
        expect(decideBid(viewOf(game, 1), fixed, PROFILES.strong)).toBeGreaterThanOrEqual(3);
    });

    it('宣言どおりに取り終えたら、場を取らない札を出す', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3D', '8D', 'KD', '2S'], ['4C', '5C']], trump: '8H', bids: [0, 0, 0], turn: 0 });
        game.players[1].bid = 0;
        playCards(game, ['9D']);
        // 席1：ダイヤは 3D・8D・KD。9D を上回らない札のうち、一番高い 8D を出す
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.strong)).toBe('8D');
    });

    it('まだ取りたいとき：取れる一番安い札を出す', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D', '2C'], ['3D', '8D', 'KD', 'AD'], ['4C', '5C']], trump: '8H', bids: [0, 2, 0], turn: 0 });
        playCards(game, ['9D']);
        // 席2はクラブしか持たない（最後に出す）。席1：9D を上回る札で、あとの席2に切られにくい一番安い札
        const card = decidePlay(viewOf(game, 1), fixed, PROFILES.strong);
        expect(['KD', 'AD']).toContain(card);
    });

    it('宣言の数だけ取りたい人が、最後に出すとき：取れるなら一番安い札で取る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['9D'], ['3D'], ['QD', 'KD']], trump: '8H', bids: [0, 0, 1], turn: 0 });
        game.handSize = 1;
        game.players[2].hand = ['QD'];
        playCards(game, ['9D', '3D']);
        expect(decidePlay(viewOf(game, 2), fixed, PROFILES.strong)).toBe('QD');
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        ['easy', 'practice', 'novice', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：やさしい < ふつう < つよい（つよいはふつうに勝ち越し、ふつうはやさしいに勝ち越す）', () => {
        // つよいは、210局で測った 80.7% から、24局の誤差の幅（約16%）を引いた所を下限にする
        const s = runMatches({ games: 24, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(s.finished).toBe(24);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.6);
        const a = runMatches({ games: 120, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.finished).toBe(120);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.35);
        const b = runMatches({ games: 32, profiles: ['easy', 'normal', 'strong', 'easy'] });
        expect(b.wins[2]).toBeGreaterThan(b.wins[1]);
        expect(b.wins[1]).toBeGreaterThan(b.wins[0]);
    });
});
