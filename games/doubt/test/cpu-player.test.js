import { describe, it, expect } from 'vitest';
import Game, { JOKER } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { normalizeLevel, LEVELS, PROFILES, chooseCpuCommand, decidePlay, decideAnswer, liePossibility, hyperTail, cpuActors, runCpuStep } from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, makeGame, setup, playCards } from './helpers.js';

const viewAfter = (hands, { rank, claim, seat = 1, ...options } = {}) => {
    const game = makeGame(1, hands.length, options.joker ?? 'on');
    setup(game, { hands, turn: 0, rank });
    playCards(game, claim);
    return createGameView(game, seat);
};

// ダウトを選ぶ席の見え方（席1。席0が count 枚を出した）
const claimView = (hand, count, { shown = {}, claims = [] } = {}) => ({
    you: 1, hand, jokers: 2, pending: { seat: 0, rank: 0, count }, claims: claims.length ? claims : [{ seat: 0, rank: 0, count }],
    exposed: [[], [], []], plays: 1, pileCount: count,
    players: [0, 1, 2].map(i => ({ id: i, count: 8, shown: { truth: 0, lie: 0, multiLie: 0, multiTruth: 0, ...(i === 0 ? shown : {}) } }))
});

describe('強さ', () => {
    it('3段階で、古い名前は読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['easy', 'practice', 'normal', 'hard', 'expert', 'strong', 'x', undefined].map(normalizeLevel))
            .toEqual(['easy', 'easy', 'normal', 'strong', 'strong', 'strong', 'normal', 'normal']);
    });

    it('やさしい < ふつう < つよい（勝ちの割合で比べる。同じシードなので毎回同じ）', () => {
        const games = 200;
        // 公平なら 1 ÷ 人数。つよいは、ふつう3人より勝つ。ふつうは、やさしい3人より勝つ
        const strong = runMatches({ games, profiles: ['strong', 'normal', 'normal', 'normal'] });
        const normal = runMatches({ games, profiles: ['normal', 'easy', 'easy', 'easy'] });
        const duel = runMatches({ games, profiles: ['strong', 'normal', 'normal'] });
        expect(strong.stuck + normal.stuck + duel.stuck).toBe(0);
        expect(strong.wins[0] / games).toBeGreaterThan(0.4);
        expect(normal.wins[0] / games).toBeGreaterThan(0.5);
        expect(duel.wins[0] / games).toBeGreaterThan(0.45);
    });

    it('全員 CPU の対戦が、ジョーカーなしでも人数が違っても止まらずに終わる', () => {
        [['normal', 'normal', 'normal'], ['strong', 'easy', 'normal', 'strong', 'normal'], ['easy', 'easy', 'easy', 'easy']].forEach(profiles => {
            ['on', 'off'].forEach(joker => {
                const result = runMatches({ games: 12, profiles, joker, seedBase: 100 });
                expect(result.stuck).toBe(0);
            });
        });
    });
});

describe('確からしさ', () => {
    it('超幾何分布：全部当たりなら1、当たりが足りなければ0', () => {
        expect(hyperTail(10, 10, 3, 3)).toBeCloseTo(1);
        expect(hyperTail(10, 2, 5, 3)).toBe(0);
        expect(hyperTail(10, 4, 5, 0)).toBe(1);
        // 52 枚のうち 4 枚を、13 枚の手札に 1 枚以上持つ確率は約 0.69
        expect(hyperTail(52, 4, 13, 1)).toBeGreaterThan(0.68);
        expect(hyperTail(52, 4, 13, 1)).toBeLessThan(0.7);
    });

    it('自分の手札から見て、残りより多く出していれば、必ずうそ', () => {
        // A を3枚とジョーカー2枚を持つと、残りは A が1枚。2枚出したら必ずうそ（1枚なら、あり得る）
        const hand = ['AD', 'AC', 'AH', JOKER, JOKER, '3S'];
        expect(liePossibility(claimView(hand, 2), PROFILES.normal)).toEqual({ certain: true, pLie: 1 });
        expect(liePossibility(claimView(hand, 1), PROFILES.normal).certain).toBe(false); // 残りは1枚だけ。1枚ならあり得る
        expect(liePossibility(claimView(['2D', '3S'], 2), PROFILES.normal).certain).toBe(false);
        expect(liePossibility(claimView(['2D', JOKER], 4), PROFILES.normal).certain).toBe(false); // ジョーカー1枚は自分の手にある分、A は4枚あり得る
        expect(liePossibility(claimView(['2D', JOKER, JOKER], 5), PROFILES.normal).certain).toBe(true);
    });

    it('2枚以上を本当に出し続けた人は信じ、うそをついた人は疑う', () => {
        const hand = ['2D', '3S', '4C'];
        const fresh = liePossibility(claimView(hand, 2), PROFILES.strong).pLie;
        const honest = liePossibility(claimView(hand, 2, { shown: { truth: 3, multiTruth: 3 } }), PROFILES.strong).pLie;
        const liar = liePossibility(claimView(hand, 2, { shown: { lie: 2, multiLie: 2 } }), PROFILES.strong).pLie;
        expect(honest).toBeLessThan(fresh);
        expect(liar).toBeGreaterThan(fresh);
    });

    it('枚数が多い宣言ほど、うそと見積もる', () => {
        const one = viewAfter([['AS', '5C', '9D', 'KD'], ['2S', '3S', '4S', '8D'], ['6S', '7S', 'TS', 'QS']], { rank: 0, claim: ['AS'] });
        const two = viewAfter([['AS', 'AH', '9D', 'KD'], ['2S', '3S', '4S', '8D'], ['6S', '7S', 'TS', 'QS']], { rank: 0, claim: ['AS', 'AH'] });
        expect(liePossibility(two, PROFILES.strong).pLie).toBeGreaterThan(liePossibility(one, PROFILES.strong).pLie);
    });
});

describe('CPU の決め方', () => {
    it('同じ局面では同じ手を選び、ゲームの状態を変えない', () => {
        const game = new Game(players(4, true), { seed: 9 });
        const before = JSON.stringify(game.persist());
        const a = chooseCpuCommand(game, game.turn, PROFILES.strong);
        const b = chooseCpuCommand(game, game.turn, PROFILES.strong);
        expect(a).toEqual(b);
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('言われた数字を持っていれば全部出す（ジョーカーは残す）', () => {
        const hand = ['5S', '5H', '5D', '8C', JOKER];
        const view = { hand, rank: 4, pileCount: 0, players: players(3), you: 0, turn: 0, phase: 'play' };
        [PROFILES.normal, PROFILES.strong].forEach(profile => expect(decidePlay(view, createRandom(1), profile)).toEqual([0, 1, 2]));
    });

    it('出し切れるなら、ジョーカーを足して全部出す', () => {
        const view = { hand: ['5S', JOKER], rank: 4, pileCount: 0, players: players(3), you: 0, turn: 0, phase: 'play' };
        expect(decidePlay(view, createRandom(1), PROFILES.strong)).toEqual([0, 1]);
    });

    it('持っていなければ、うそを1枚出す。つよいはジョーカーを残す', () => {
        const hand = ['2S', '3H', '9D', 'KC', 'QS', 'QH', 'JD', JOKER];
        const view = { hand, rank: 4, pileCount: 0, players: players(4), you: 0, turn: 0, phase: 'play' };
        for (let seed = 1; seed <= 20; seed++) {
            const indices = decidePlay(view, createRandom(seed), PROFILES.strong);
            expect(indices).toHaveLength(1);
            expect(hand[indices[0]]).not.toBe(JOKER);
        }
    });

    it('つよい：手札が少なくなったら、ジョーカーで安全に出す', () => {
        const view = { hand: ['2S', '3H', JOKER], rank: 4, pileCount: 0, players: players(4), you: 0, turn: 0, phase: 'play' };
        expect(decidePlay(view, createRandom(1), PROFILES.strong)).toEqual([2]);
    });

    it('つよい：場が重いときは、ジョーカーで安全に出す', () => {
        const hand = ['2S', '3H', '9D', 'KC', 'QC', 'JC', 'TC', 'TD', JOKER];
        const view = { hand, rank: 4, pileCount: 9, players: players(4), you: 0, turn: 0, phase: 'play' };
        expect(decidePlay(view, createRandom(1), PROFILES.strong)).toEqual([8]);
    });

    it('つよい：自分の番が近い数字は残し、1枚だけの数字をうそに使う', () => {
        // 4人：今は A（0）で自分の番。次の自分の番は 4（5 の札）。5 の札と、同じ数字の組を残す
        const hand = ['5S', '5H', '9D', '9C', 'KD'];
        const view = { hand, rank: 0, pileCount: 0, players: players(4), you: 0, turn: 0, phase: 'play' };
        expect(hand[decidePlay(view, createRandom(1), PROFILES.strong)[0]]).toBe('KD');
    });

    it('必ずうそなら、ダウトを言う（つよいは必ず）', () => {
        const view = claimView(['AD', 'AC', 'KH', JOKER, JOKER], 3);
        for (let seed = 1; seed <= 10; seed++) expect(decideAnswer(view, createRandom(seed), PROFILES.strong)).toBe('doubt');
    });

    it('最後のカードには、ダウトを言う', () => {
        const view = viewAfter([['9D'], ['2S', '3S', '4S'], ['6S', '7S']], { rank: 8, claim: ['9D'] });
        for (let seed = 1; seed <= 10; seed++) expect(decideAnswer(view, createRandom(seed), PROFILES.strong)).toBe('doubt');
        let doubts = 0;
        for (let seed = 1; seed <= 200; seed++) if (decideAnswer(view, createRandom(seed), PROFILES.normal) === 'doubt') doubts++;
        expect(doubts).toBeGreaterThan(120);
    });

    it('つよい：1枚の宣言は、たいてい信じる', () => {
        const view = viewAfter([['AS', '5C', '9D', 'KD', '3C', '3D'], ['2S', '4S', '8D', '8C', 'TC', 'TD'], ['6S', '7S', 'TS', 'QS', 'QD', 'QC']], { rank: 0, claim: ['AS'] });
        expect(decideAnswer(view, createRandom(1), PROFILES.strong)).toBe('pass');
    });

    it('やさしい：ほとんどでたらめ（ダウトの割合が低く、出す枚数がばらつく）', () => {
        const game = new Game(players(4, true), { seed: 3 });
        const counts = new Set();
        for (let i = 1; i <= 60; i++) {
            const g = new Game(players(4, true), { seed: i });
            const command = chooseCpuCommand(g, g.turn, PROFILES.easy);
            expect(command.type).toBe('play');
            counts.add(command.indices.length);
            expect(g.applyCommand(g.turn, command), g.lastError).toBe(true);
        }
        expect(counts.size).toBeGreaterThan(1);
        expect(game.isOver()).toBe(false);
    });

    it('人がまだ返事をしていなければ、CPU は待つ。人がそろえば、出した人の次の席の CPU から', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }, { name: 'C', isCPU: true }, { name: 'D', isCPU: false }], { seed: 4 });
        setup(game, { hands: [['AS', '5C'], ['2S', '3S'], ['6S', '7S'], ['8S', '9S']], turn: 0 });
        playCards(game, ['AS']);
        expect(game.waitingHumans()).toEqual([3]);
        expect(cpuActors(game)).toEqual([]);
        game.applyCommand(3, { type: 'pass' });
        expect(cpuActors(game)).toEqual([1]);
        runCpuStep(game, 1, PROFILES.normal);
        if (game.phase === 'challenge') expect(cpuActors(game)).toEqual([2]);
    });

    it('人の番では止まり、手番の CPU は出す。時刻を渡せば、出した手に記録される', () => {
        const game = new Game(players(3, true), { seed: 4 });
        expect(cpuActors(game)).toEqual([game.turn]);
        runCpuStep(game, game.turn, PROFILES.normal, { at: 777 });
        expect(game.commands[0].command.at).toBe(777);
        expect(game.challengeEndsAt).toBe(777 + game.options.challengeMs);
    });
});
