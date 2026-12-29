import { describe, it, expect } from 'vitest';
import Game, { SMALL_JOKER, BIG_JOKER, legalPlays, analyzePlay, whyNot } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import {
    chooseCpuCommand, runCpuStep, cpuActors, decideBid, decidePlay, minTurns, powerOf, handValue, normalizeLevel, LEVELS, PROFILES
} from '../public/js/cpu-player.js';
import { makeGame, setupPlay, players, snapshot } from './helpers.js';
import { runMatches } from '../scripts/cpu-match.mjs';

const playOut = (game, profile) => {
    let steps = 0;
    while (!game.isOver() && steps++ < 20000) expect(runCpuStep(game, cpuActors(game)[0], profile)).toBe(true);
    return game;
};
const fixed = () => 0.5; // 揺れのない乱数（誤りの判定は 0.5）
const viewOf = (game, seat) => createGameView(game, seat, { events: false });

describe('CPU の強さ', () => {
    it('強さは3段階で、古い名前は読み替え、知らない値はふつうになる', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'normal', 'strong', 'hard', 'expert', 'master', 'practice', 'novice', 'nope', null, undefined, 3, 'toString'].map(normalizeLevel))
            .toEqual(['easy', 'normal', 'strong', 'strong', 'strong', 'strong', 'easy', 'easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
    });

    it('全員 CPU の試合が、どの強さでも最後まで進み、記録から再現できる', () => {
        for (const profile of [PROFILES.easy, PROFILES.normal, PROFILES.strong, PROFILES.random]) {
            for (let seed = 1; seed <= 9; seed++) {
                const game = playOut(new Game(players(true), { seed, rounds: [1, 3, 5][seed % 3] }), profile);
                expect(game.isOver()).toBe(true);
                const saved = game.persist();
                expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
            }
        }
    });

    it('ほかの人の手札や地主札を見ずに決める（入れ替えても手が変わらない）', () => {
        for (const seed of [3, 7, 11]) {
            const a = makeGame(seed, { cpu: true });
            const b = makeGame(seed, { cpu: true });
            const seat = a.bidTurn;
            const others = [0, 1, 2].filter(s => s !== seat);
            [b.players[others[0]].hand, b.players[others[1]].hand, b.bottom] = [b.players[others[1]].hand, b.bottom.concat(b.players[others[0]].hand.slice(3)).slice(0, 3), b.players[others[0]].hand.slice(0, 3)];
            for (const profile of Object.values(PROFILES)) expect(chooseCpuCommand(a, seat, profile)).toEqual(chooseCpuCommand(b, seat, profile));
        }
    });
});

describe('手数と叫び', () => {
    it('あがるまでの最少の手数を数える', () => {
        expect(minTurns(['3S'])).toBe(1);
        expect(minTurns(['3S', '3H'])).toBe(1);
        expect(minTurns(['3S', '3H', '5C'])).toBe(2);
        expect(minTurns(['3S', '4S', '5S', '6S', '7S'])).toBe(1);
        expect(minTurns(['3S', '3H', '3D', '4C'])).toBe(1);
        expect(minTurns(['3S', '3H', '3D', '4C', '4D'])).toBe(1);
        expect(minTurns(['3S', '3H', '3D', '3C'])).toBe(1);
        expect(minTurns([SMALL_JOKER, BIG_JOKER])).toBe(1);
        expect(minTurns([SMALL_JOKER, '3S'])).toBe(2);
        // 飛行機に翼を付けて、1手
        expect(minTurns(['8S', '8H', '8D', '9S', '9H', '9D', '3C', '6D'])).toBe(1);
        expect(minTurns(['3S', '3H', '4S', '4H', '5S', '5H', '9C'])).toBe(2);
    });

    it('強い札が多い手札は強く叫び、弱い手札はパスする（つよい・ふつう）', () => {
        const strongHand = ['3S', '3H', '4D', '5C', '6S', '7H', '9D', 'AS', 'AH', 'AD', 'AC', '2S', '2H', SMALL_JOKER, BIG_JOKER, 'KS', 'KH'];
        const weakHand = ['3S', '4H', '5D', '6C', '8S', '9H', 'TD', 'JC', 'QS', 'KH', '3D', '5S', '7D', '8C', '9S', 'JD', 'QH'];
        expect(powerOf(strongHand)).toBeGreaterThan(powerOf(weakHand));
        for (const profile of [PROFILES.normal, PROFILES.strong]) {
            const view = (hand) => ({ hand, highBid: null });
            expect(decideBid(view(strongHand), fixed, profile)).toBe(3);
            expect(decideBid(view(weakHand), fixed, profile)).toBe(0);
        }
        expect(handValue(strongHand, true)).toBeGreaterThan(handValue(weakHand, true));
    });

    it('叫びは、いつも叫べる点になる（今より高い点か、パス）', () => {
        for (const profile of Object.values(PROFILES)) {
            for (let seed = 1; seed <= 30; seed++) {
                const game = makeGame(seed);
                const high = [0, 1, 2][seed % 3];
                if (high > 0) game.highBid = { seat: 1, points: high };
                const points = decideBid(viewOf(game, game.bidTurn), fixed, profile);
                expect(game.bidChoices()).toContain(points);
            }
        }
    });
});

describe('出し方', () => {
    it('つよい：あがれるなら、あがる。農民は、味方が場を取っている間は出さない', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['9S', '9H', 'KD'], ['4S', '4H', '5C', '6D', '8S'], ['5S', '5H', 'AD', 'AC']], landlord: 0, turn: 1, field: { cards: ['3S'], seat: 2 } });
        // 農民 1 は、味方（2）が出した場に、パスする
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.strong)).toEqual({ type: 'pass' });
        // あがれる手があれば出す（2 枚でも、場の単騎に勝てるときは単騎であがるなど）
        setupPlay(game, { hands: [['9S', '9H', 'KD'], ['4S', '4H'], ['5S', '5H', 'AD', 'AC']], landlord: 0, turn: 1 });
        expect(decidePlay(viewOf(game, 1), fixed, PROFILES.strong)).toEqual({ type: 'play', cards: ['4S', '4H'] });
    });

    it('つよい：相手があがりそうなときは、場を取れるなら取る（爆弾も使う）', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['9S', 'KD'], ['6S', '6H', '6D', '6C', '8S', '3H', '4D'], ['5S', '5H', 'AD', 'AC']], landlord: 0, turn: 1, field: { cards: ['KD'], seat: 0 } });
        const command = decidePlay(viewOf(game, 1), fixed, PROFILES.strong);
        expect(command.type).toBe('play');
        const play = analyzePlay(command.cards);
        expect(whyNot(play, analyzePlay(['KD']))).toBe(null);
    });

    it('どの強さも、出せる手だけを選ぶ（場があるときも、先手のときも）', () => {
        for (const profile of Object.values(PROFILES)) {
            for (let seed = 1; seed <= 12; seed++) {
                const game = makeGame(seed, { cpu: true });
                while (game.phase === 'bid') runCpuStep(game, cpuActors(game)[0], profile);
                for (let i = 0; i < 6 && !game.isOver(); i++) {
                    const seat = game.turn;
                    const command = chooseCpuCommand(game, seat, profile);
                    if (command.type === 'pass') expect(game.field).not.toBe(null);
                    else expect(whyNot(analyzePlay(command.cards), game.field)).toBe(null);
                    expect(runCpuStep(game, seat, profile)).toBe(true);
                }
            }
        }
    });
});

// 試し打ちの回数を減らした、つよい
const light = { ...PROFILES.strong, search: { ...PROFILES.strong.search, rollouts: 100 } };

describe('試し打ち', () => {
    it('手数の見積もりだけの決め方より多く勝つ', () => {
        let wins = 0;
        for (let i = 0; i < 90; i++) {
            const game = new Game(players(true), { seed: 100 + Math.floor(i / 3) });
            const seat = i % 3;
            while (!game.isOver()) runCpuStep(game, cpuActors(game)[0], cpuActors(game)[0] === seat ? light : PROFILES.hint);
            if (game.winners.includes(seat)) wins += 1 / game.winners.length;
        }
        expect(wins).toBeGreaterThan(33);
    });
});

describe('強さの差（シードを決めた短い対戦）', () => {
    const score = (r, i) => r.scores[i].reduce((s, v) => s + v, 0) / r.scores[i].length;

    it('打ち比べをしないつよいは ふつう に勝ち越す', () => {
        const r = runMatches({ games: 300, profiles: ['hint', 'normal', 'normal'] });
        expect(r.stuck).toBe(0);
        expect(score(r, 0)).toBeGreaterThan(score(r, 1) + 0.3);
        expect(score(r, 0)).toBeGreaterThan(score(r, 2) + 0.3);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1]);
    });

    it('ふつう は やさしい に勝ち越す', () => {
        const r = runMatches({ games: 300, profiles: ['normal', 'easy', 'easy'] });
        expect(r.stuck).toBe(0);
        expect(score(r, 0)).toBeGreaterThan(score(r, 1) + 0.5);
        expect(r.wins[0]).toBeGreaterThan(r.wins[1] + 20);
    });

    it('やさしい はでたらめより少し強い', () => {
        const r = runMatches({ games: 300, profiles: ['easy', 'random', 'random'] });
        expect(score(r, 0)).toBeGreaterThan(score(r, 1));
    });
});

describe('出せる手の列挙と CPU', () => {
    it('legalPlays が空のときは、パスする', () => {
        const game = makeGame(1);
        setupPlay(game, { hands: [['9S'], ['3S', '4H'], ['5S', '5H']], landlord: 0, turn: 1, field: { cards: [BIG_JOKER], seat: 0 } });
        expect(legalPlays(game.players[1].hand, game.field)).toEqual([]);
        for (const profile of Object.values(PROFILES)) expect(decidePlay(viewOf(game, 1), fixed, profile)).toEqual({ type: 'pass' });
    });
});
