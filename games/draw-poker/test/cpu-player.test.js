import { describe, it, expect } from 'vitest';
import Game, { evaluate } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import {
    PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, decide, cpuActors, strength, strengthOf, planDraw, ruleDiscard, topPercent, equityOf, patTrust, raiseTrust
} from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches, mean } from '../scripts/cpu-match.mjs';
import { makeGame, setup, run } from './helpers.js';

const cards = (text) => text.split(' ');

describe('打ち方の記録', () => {
    it('よく上げる席・よく替えない席は軽く読む。回数が少ないうちは変えない', () => {
        expect(raiseTrust(undefined)).toBe(1);
        expect(raiseTrust({ turns: 5, raises: 5 })).toBe(1);
        expect(raiseTrust({ turns: 100, raises: 45 })).toBe(1);
        expect(raiseTrust({ turns: 100, raises: 90 })).toBe(0);
        expect(patTrust({ draws: 1, pats: 1 })).toBe(1);
        expect(patTrust({ draws: 40, pats: 1 })).toBe(1);
        expect(patTrust({ draws: 40, pats: 40 })).toBeLessThan(0.2);
    });

    it('操作の記録から作り直しても同じ値になり、ビューと保存には入らない', () => {
        const game = makeGame(12, {}, 3);
        for (let i = 0; i < 60 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            game.applyCommand(seat, chooseCpuCommand(game, seat, PROFILES.normal));
        }
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).habits).toEqual(game.habits);
        expect(game.habits.reduce((sum, h) => sum + h.turns + h.draws, 0)).toBe(game.commands.length);
        expect(createGameView(game, 0)).not.toHaveProperty('habits');
        expect(saved).not.toHaveProperty('habits');
    });
});

describe('CPU の強さの選び方', () => {
    it('画面で選ぶのは3段階', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
    });

    it('古い名前や知らない名前は、3段階に読み替える', () => {
        expect(normalizeLevel('easy')).toBe('easy');
        expect(normalizeLevel('practice')).toBe('easy');
        expect(normalizeLevel('hard')).toBe('strong');
        expect(normalizeLevel('expert')).toBe('strong');
        expect(normalizeLevel('strong')).toBe('strong');
        expect(normalizeLevel('normal')).toBe('normal');
        expect(normalizeLevel(undefined)).toBe('normal');
        expect(normalizeLevel('なにか')).toBe('normal');
    });
});

describe('手の強さ', () => {
    it('役が強いほど大きく、同じ役でも数字が大きいほど大きい（0〜1）', () => {
        const ladder = ['AS JD 8C 5H 3D', 'TS TH 7D 4C 2S', 'JS JD 5C 5H AD', '8S 8H 8D KC 3S', '5S 6D 7C 8H 9S', '2D 7D 9D JD KD', 'QS QH QD 4C 4S', '9S 9H 9D 9C KD', '5H 6H 7H 8H 9H', 'TS JS QS KS AS'];
        const values = ladder.map(h => strength(cards(h)));
        values.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(values[i]));
        expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
        expect(strength(cards('AS KD QC JH 9S'))).toBeGreaterThan(strength(cards('9S 7D 5C 3H 2S')));
        expect(strength(cards('KS KD 5C 4H 3S'))).toBeGreaterThan(strength(cards('3S 3D 5C 4H 8S')));
        expect(topPercent(strength(cards('TS JS QS KS AS')))).toBe(1);
        expect(topPercent(strength(cards('9S 7D 5C 3H 2S')))).toBeGreaterThan(50);
    });
});

describe('交換の選び方', () => {
    it('ふつうの決まり：ペアは残し、ツーペアは4枚残し、1枚足りない フラッシュ・ストレートは1枚だけ替える。役があれば替えない', () => {
        expect(ruleDiscard(cards('KS KD 9C 5H 2S')).sort()).toEqual(['2S', '5H', '9C']);
        expect(ruleDiscard(cards('KS KD 9C 9H 2S'))).toEqual(['2S']);
        expect(ruleDiscard(cards('KS KD KC 9H 2S')).sort()).toEqual(['2S', '9H']);
        expect(ruleDiscard(cards('2H 5H 9H JH KC'))).toEqual(['KC']);
        expect(ruleDiscard(cards('5S 6D 7C 8H KS'))).toEqual(['KS']);
        expect(ruleDiscard(cards('5S 6D 7C 8H 9S'))).toEqual([]);
        expect(ruleDiscard(cards('QS QH QD 4C 4S'))).toEqual([]);
        expect(ruleDiscard(cards('9S 9H 9D 9C KD'))).toEqual(['KD']);
    });

    it('何もないときは、A だけを残して4枚替える（A がなければ上の2枚を残す）', () => {
        expect(ruleDiscard(cards('AS 9D 7C 5H 2S'))).toHaveLength(4);
        expect(ruleDiscard(cards('KS 9D 7C 5H 2S')).sort()).toEqual(['2S', '5H', '7C']);
    });

    it('どの捨て方も、3枚まで（A があれば4枚）', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = makeGame(seed, {}, 2);
            const hand = game.players[0].hand;
            const limit = hand.some(c => c[0] === 'A') ? 4 : 3;
            expect(ruleDiscard(hand).length).toBeLessThanOrEqual(limit);
            expect(planDraw(hand, createRandom(seed), 16).discard.length).toBeLessThanOrEqual(limit);
        }
    });

    it('見込みを数える交換は、ペアを崩さず、役があればそのまま', () => {
        const random = createRandom(5);
        expect(planDraw(cards('KS KD 9C 5H 2S'), random, 40).discard.sort()).toEqual(['2S', '5H', '9C']);
        expect(planDraw(cards('QS QH QD 4C 4S'), random, 20).discard).toEqual([]);
    });
});

describe('CPU の手', () => {
    it('どの強さでも、できる手だけを選び、最後まで止まらない', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const [count, hands] of [[2, 10], [3, 10], [5, 10]]) {
                const game = makeGame(count + hands, { hands }, count);
                game.players.forEach(p => { p.isCPU = true; });
                for (let i = 0; i < 5000 && !game.isOver(); i++) {
                    const seat = cpuActors(game)[0];
                    expect(game.applyCommand(seat, chooseCpuCommand(game, seat, PROFILES[level])), `${level} ${i}: ${game.lastError}`).toBe(true);
                }
                expect(game.isOver()).toBe(true);
            }
        }
    });

    it('同じ局面なら、同じ手を選ぶ（ゲームの乱数を使わない）', () => {
        const game = makeGame(4, {}, 3);
        const seat = game.turn;
        const before = JSON.stringify(game.persist());
        for (const level of ['easy', 'normal', 'strong']) {
            expect(chooseCpuCommand(game, seat, PROFILES[level])).toEqual(chooseCpuCommand(game, seat, PROFILES[level]));
        }
        expect(JSON.stringify(game.persist())).toBe(before);
    });

    it('ビューだけで決める（ほかの人の手札が違っても、同じ手になる）', () => {
        const game = makeGame(6, {}, 3);
        const seat = game.turn;
        const view = createGameView(game, seat, { events: false });
        const a = ['easy', 'normal', 'strong'].map(level => decide(view, createRandom(1), PROFILES[level]));
        const others = game.players.filter(p => p.id !== seat);
        [others[0].hand, others[1].hand] = [others[1].hand, others[0].hand];
        expect(['easy', 'normal', 'strong'].map(level => decide(createGameView(game, seat, { events: false }), createRandom(1), PROFILES[level]))).toEqual(a);
    });

    it('強い手には賭け、弱い手でベットに会うと降りる（ふつう・つよい）', () => {
        const strong = ['TS', 'JS', 'QS', 'KS', 'AS'];
        const weak = ['9S', '7D', '5C', '3H', '2S'];
        const game = setup(makeGame(3, {}, 3), { hands: [strong, weak, ['KD', 'KC', '5D', '5S', '9D']], dealer: 2 });
        // 席0がベット → 席1（弱い手）には、フォールドを選ばせる
        run(game, [[0, 'bet']]);
        expect(game.turn).toBe(1);
        for (const level of ['normal', 'strong']) expect(chooseCpuCommand(game, 1, PROFILES[level]).type, level).toBe('fold');
        const game2 = setup(makeGame(3, {}, 3), { hands: [strong, weak, ['KD', 'KC', '5D', '5S', '9D']], dealer: 2 });
        for (const level of ['normal', 'strong']) expect(['bet', 'raise'], level).toContain(chooseCpuCommand(game2, 0, PROFILES[level]).type);
    });

    it('相手が替えた枚数と賭けから、相手を読む（つよいだけ）：そのままにした相手には、強い手でないと勝てない', () => {
        const game = setup(makeGame(3, {}, 2), { hands: [['KS', 'KD', 'QC', 'QH', '9S'], ['7S', '7D', '2C', '3H', '9D']], dealer: 1 });
        run(game, [[0, 'check'], [1, 'check']]);
        run(game, [[0, { type: 'draw', cards: [] }]]);
        const asked = (drew) => {
            const view = createGameView(game, 1, { events: false });
            view.players[0].drew = drew;
            view.phase = 'bet2';
            return equityOf(view, 0.9, true);
        };
        expect(asked(0)).toBeLessThan(asked(3));
        expect(equityOf({ ...createGameView(game, 1, { events: false }), phase: 'bet2' }, 0.9, false)).toBeGreaterThan(0);
    });
});

describe('強さの順（やさしい < ふつう < つよい）', () => {
    it('ふつうは、やさしい3人を相手に、チップが増える', () => {
        const r = runMatches({ games: 80, profiles: ['normal', 'easy', 'easy', 'easy'], hands: 10, seedBase: 700 });
        expect(r.stuck).toBe(0);
        expect(mean(r.chips[0])).toBeGreaterThan(0);
        expect(mean(r.chips[0])).toBeGreaterThan(mean(r.chips[1]));
    });

    it('つよいは、ふつう3人を相手に、チップが増える', () => {
        const r = runMatches({ games: 120, profiles: ['strong', 'normal', 'normal', 'normal'], hands: 10, seedBase: 900 });
        expect(r.stuck).toBe(0);
        expect(mean(r.chips[0])).toBeGreaterThan(0);
    });
});

describe('強さの値', () => {
    it('strengthOf は evaluate の結果から出る', () => {
        const ev = evaluate(cards('AS KD QC JH 9S'));
        expect(strengthOf(ev)).toBe(strength(cards('AS KD QC JH 9S')));
    });
});
