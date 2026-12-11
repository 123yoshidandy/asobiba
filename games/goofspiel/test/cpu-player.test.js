import { describe, it, expect } from 'vitest';
import Game, { CARDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { PROFILES, LEVELS, normalizeLevel, decideBid, matchingCard, strongCard, habitOf, chooseCpuCommand, runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, players, prizes, bid, round, snapshot } from './helpers.js';

// 賞品・持ち越し・双方の手札から、席 0 のビューを作る
function viewWith({ prize, pot = 0, mine = CARDS, theirs = CARDS, history = [] }) {
    return {
        you: 0, round: history.length, prize, pot, stake: prize + pot, history,
        players: [{ id: 0, hand: mine }, { id: 1, hand: theirs }]
    };
}
const chosen = (view, profile, n = 40) => Array.from({ length: n }, (_, i) => decideBid(view, createRandom(i + 1), profile));

describe('強さの名前', () => {
    it('選べる強さは3段階で、古い名前や知らない名前は3段階に読み替える', () => {
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        ['hard', 'expert', 'master', 'strong'].forEach(id => expect(normalizeLevel(id)).toBe('strong'));
        ['practice', 'novice', 'easy', '見習い'].forEach(id => expect(normalizeLevel(id)).toBe('easy'));
        ['normal', undefined, null, 'x', 3].forEach(id => expect(normalizeLevel(id)).toBe('normal'));
    });

    it('強さの差が出る：つよい > ふつう > やさしい（席を入れ替えた CPU どうしの対戦。小さな試合数・決まったシード）', () => {
        const normalOverEasy = runMatches({ games: 160, profiles: ['normal', 'easy'] });
        expect(normalOverEasy.stuck).toBe(0);
        expect(normalOverEasy.wins[0]).toBeGreaterThan(normalOverEasy.wins[1] * 1.3);
        const strongOverNormal = runMatches({ games: 160, profiles: ['strong', 'normal'] });
        expect(strongOverNormal.stuck).toBe(0);
        expect(strongOverNormal.wins[0]).toBeGreaterThan(strongOverNormal.wins[1] * 1.5);
        const threeWay = runMatches({ games: 90, profiles: ['strong', 'normal', 'easy'] });
        expect(threeWay.wins[0]).toBeGreaterThan(threeWay.wins[1]);
        expect(threeWay.wins[1]).toBeGreaterThan(threeWay.wins[2]);
    });
});

describe('選び方', () => {
    it('ふつう：賞品の点に近い札を出す（持ち越しがあれば、持ち越し込みの点。13を超えれば 13）', () => {
        const calm = { rule: 'normal', shift: 0 };
        expect(matchingCard(viewWith({ prize: 6 }), createRandom(1), calm.shift)).toBe(6);
        expect(matchingCard(viewWith({ prize: 6, pot: 4 }), createRandom(1), 0)).toBe(10);
        expect(matchingCard(viewWith({ prize: 9, pot: 9 }), createRandom(1), 0)).toBe(13);
        // 持っていなければ、いちばん近い札
        expect(matchingCard(viewWith({ prize: 6, mine: [1, 2, 9, 12] }), createRandom(1), 0)).toBe(9);
    });

    it('やさしい：ほとんどでたらめで、ときどき（15%）ふつうの選び方。どれも手札の中から選ぶ', () => {
        const view = viewWith({ prize: 6, mine: [2, 5, 9] });
        const picks = chosen(view, PROFILES.easy, 200);
        expect(picks.every(c => [2, 5, 9].includes(c))).toBe(true);
        expect(new Set(picks).size).toBe(3);
    });

    it('つよい：相手が賞品に近い札を出す癖を見て、それをちょうど上回る札で取りにいく', () => {
        // 賞品 6・相手は 6 を出しそう → 7 で取る
        expect(strongCard(viewWith({ prize: 6 }), createRandom(1))).toBe(7);
    });

    it('つよい：安い賞品に大きい札を使わず、いちばん小さい札を捨てる', () => {
        // 賞品 1・相手の手札は 1〜13 → 勝つには 2 以上。だが取れる点が小さいので、2 までで済ませる
        expect(strongCard(viewWith({ prize: 1 }), createRandom(1))).toBeLessThanOrEqual(2);
        // 相手の小さい札が尽きていて、勝つのに 12 が要る賞品 1 は、勝負せず 1 を捨てる
        const view = viewWith({ prize: 1, theirs: [11, 12, 13], mine: [1, 5, 13] });
        expect(strongCard(view, createRandom(1))).toBe(1);
    });

    it('つよい：相手の癖（賞品に対して高めに出す）を、過去のラウンドから数える', () => {
        const history = [{ stake: 5, bids: [3, 8] }, { stake: 7, bids: [3, 10] }];
        expect(habitOf(viewWith({ prize: 6, history }), 1)).toBeGreaterThan(1);
        expect(habitOf(viewWith({ prize: 6 }), 1)).toBe(0);
    });

    it('ほかの人が伏せた札は見ずに選ぶ（出した順や中身で選び方が変わらない）', () => {
        const a = makeGame(9, 3);
        const b = makeGame(9, 3);
        bid(a, 1, 13);
        bid(b, 1, 1);
        [PROFILES.normal, PROFILES.strong, PROFILES.easy].forEach(profile => {
            expect(chooseCpuCommand(a, 0, profile)).toEqual(chooseCpuCommand(b, 0, profile));
        });
    });

    it('CPU に1手打たせると、手札の札が出る。ゲームの乱数は進めない（記録の再現がずれない）', () => {
        const game = makeGame(3, 3, true);
        const next = game.random();
        const copy = makeGame(3, 3, true);
        expect(cpuActors(copy)).toEqual([0, 1, 2]);
        expect(runCpuStep(copy, 0, PROFILES.strong)).toBe(true);
        expect(copy.players[0].bid).not.toBe(null);
        expect(copy.random()).toBe(next);
        expect(runCpuStep(copy, 0, PROFILES.strong)).toBe(false);   // 出し終えた席には打たせない
    });

    it('同じ局面なら同じ手になる（シードと手数から決まる）', () => {
        const a = makeGame(4, 2, true);
        const b = makeGame(4, 2, true);
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(chooseCpuCommand(a, 1, profile)).toEqual(chooseCpuCommand(b, 1, profile));
        });
        expect(snapshot(a)).toBe(snapshot(b));
    });
});
