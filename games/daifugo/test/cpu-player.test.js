import { describe, it, expect } from 'vitest';
import Game, { JOKER, analyzePlay } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { chooseCpuCommand, runCpuStep, cpuActors, decidePlay, decideGive, meldsOf, normalizeLevel, LEVELS, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, snapshot, ALL_RULES, NO_RULES } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（blunder の判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU', () => {
    it('全員 CPU の試合が、どの強さ・人数・ルールでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 9; seed++) {
                const game = playOut(new Game(players(3 + seed % 3, true), { seed, rules: [undefined, ALL_RULES, NO_RULES][seed % 3] }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札で、手を変えない（のぞかない）', () => {
        const a = new Game(players(4, true), { seed: 7 });
        const b = new Game(players(4, true), { seed: 7 });
        const seat = a.turn;
        const others = [0, 1, 2, 3].filter(s => s !== seat);
        // ほかの2人の手札を、同じ枚数だけ入れ替える
        const [x, y] = [b.players[others[0]], b.players[others[1]]];
        const n = Math.min(x.hand.length, y.hand.length);
        [x.hand, y.hand] = [[...y.hand.slice(0, n), ...x.hand.slice(n)], [...x.hand.slice(0, n), ...y.hand.slice(n)]];
        for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
    });

    it('手札を、階段・同じ数字・1枚の組に分ける', () => {
        const melds = meldsOf(['3S', '4S', '5S', '7H', '7D', '9C', JOKER]);
        expect(melds.map(m => m.cards.join(' ')).sort()).toEqual(['3S 4S 5S', '7H 7D', '9C', JOKER].sort());
    });

    it('つよい：あがれるなら、あがる。弱い札から始め、強い札は温存する', () => {
        const game = makeGame(1, { rules: NO_RULES });
        setup(game, { hands: [['5S', '5H'], ['7C', '9D', 'AS'], ['6S', 'QS', '2D'], ['TC', '3C', '4C']], turn: 0 });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['5S', '5H'] });
        setup(game, { hands: [['4S', '9H', '2S', 'KD', '6D'], ['7C', '9D', 'AS', '3H'], ['6S', 'QS', '2D', '5C'], ['TC', '3C', '4C', '8H']], turn: 0 });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['4S'] });
    });

    it('つよい：場を取れる札と残り1組なら、取れる札から出してあがり切る', () => {
        const game = makeGame(1, { rules: NO_RULES });
        setup(game, { hands: [['2S', '4S'], ['7C', '9D', 'AS'], ['6S', 'QS', '2D'], ['TC', '3C', '4C']], turn: 0 });
        // ジョーカーがまだ見えていないうちは、2 は取り切れないので、弱い札から
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['4S'] });
        game.played = [JOKER];
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['2S'] });
        // ジョーカーと組にしてあがれるなら、それであがる
        game.players[0].hand = ['4S', JOKER];
        game.played = [];
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['4S', JOKER] });
    });

    it('つよい：あがりそうな人がいなければ、強い札で無理に取らずにパスする。いれば止める', () => {
        const game = makeGame(1, { rules: NO_RULES });
        const hands = [['4S', '9H', JOKER, '5D', '6D', '7H'], ['7C', '9D', 'AS', '3H'], ['6S', 'QS', '2D', '5C'], ['KC', '3C', '4C', '8H']];
        setup(game, { hands, turn: 0, field: { seat: 3, cards: ['KC'] } });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'pass' });
        setup(game, { hands: [hands[0], hands[1], hands[2], ['3C']], turn: 0, field: { seat: 3, cards: ['KC'] } });
        expect(decidePlay(viewOf(game, 0), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: [JOKER] });
    });

    it('出せる札がなければパスする。断られない手だけを選ぶ', () => {
        const game = makeGame(1, { rules: ALL_RULES });
        setup(game, { hands: [['4S', '5H'], ['7C', '9D'], ['6S'], ['TC']], turn: 0, field: { seat: 3, cards: ['AC', 'AD'] } });
        for (const profile of Object.values(PROFILES)) expect(decidePlay(viewOf(game, 0), fixed, profile)).toEqual({ type: 'pass' });
    });

    it('交換：決まった枚数を、手札から選ぶ。つよいは、弱い1枚の札を渡す', () => {
        const game = makeGame(1);
        game.phase = 'exchange';
        game.ranking = [0, 1, 2, 3];
        game.players[0].hand = ['3S', '5S', '5H', '8D', '9C', 'TC', 'KD', 'KH', '2S', JOKER];
        game.tribute = [{ rich: 0, poor: 3, count: 2, fromPoor: ['2S', JOKER], fromRich: null }];
        for (const profile of Object.values(PROFILES)) {
            const cards = decideGive(viewOf(game, 0), fixed, profile);
            expect(cards.length).toBe(2);
            expect(new Set(cards).size).toBe(2);
            cards.forEach(card => expect(game.players[0].hand).toContain(card));
        }
        expect(decideGive(viewOf(game, 0), fixed, PROFILES.strong).sort()).toEqual(['3S', '9C']);
        expect(analyzePlay(['3S'])).not.toBe(null);
    });

    it('強さは3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['easy', 'practice', 'novice'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', 'random', 'unknown', undefined, null].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
        ['strong', 'hard', 'expert', 'master'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
    });

    it('強さの順：つよいはふつうに、ふつうはやさしいに、やさしいはでたらめに勝ち越す', () => {
        const s = runMatches({ games: 80, profiles: ['strong', 'normal', 'normal', 'normal'] });
        expect(s.finished).toBe(80);
        expect(s.wins[0] / s.finished).toBeGreaterThan(0.35);
        const a = runMatches({ games: 80, profiles: ['normal', 'easy', 'easy', 'easy'] });
        expect(a.finished).toBe(80);
        expect(a.wins[0] / a.finished).toBeGreaterThan(0.33);
        const b = runMatches({ games: 80, profiles: ['easy', 'random', 'random', 'random'] });
        expect(b.wins[0] / b.finished).toBeGreaterThan(0.28);
    });
});

describe('ルールの組み合わせ', () => {
    it('どの組み合わせでも、CPU だけで最後まで進み、記録から再現できる', () => {
        const keys = Object.keys(NO_RULES);
        for (let mask = 0; mask < 1 << keys.length; mask++) {
            const rules = Object.fromEntries(keys.map((key, i) => [key, Boolean(mask & (1 << i))]));
            const profile = [PROFILES.normal, PROFILES.strong, PROFILES.random][mask % 3];
            const game = playOut(new Game(players(3 + mask % 3, true), { seed: mask + 1, rules, rounds: 3 }), profile);
            expect(game.isOver()).toBe(true);
            const saved = game.persist();
            expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
        }
    });

    it('階段なしのとき、CPU とヒントは階段を出さない', () => {
        const rules = { ...NO_RULES, stairs: false };
        const game = makeGame(1, { rules });
        setup(game, { hands: [['3S', '4S', '5S', 'KH'], ['7H', '7D'], ['8H', '8D'], ['9H', '9D']] });
        for (const profile of Object.values(PROFILES)) {
            expect(chooseCpuCommand(game, 0, profile).cards).toHaveLength(1);
        }
    });
});
