import { describe, it, expect } from 'vitest';
import { createGameView } from '../public/js/game-view.js';
import Game from '../public/js/game.js';
import {
    PROFILES, LEVELS, normalizeLevel, chooseCpuCommand, decide, plan, cpuActors, runCpuStep, madeStrength, topPercent, visibleEquity, monteCarloEquity, trustIn
} from '../public/js/cpu-player.js';
import { createRandom } from '../public/js/random.js';
import { runMatches, mean } from '../scripts/cpu-match.mjs';
import { makeGame, playToEnd, totalChips, TOTAL } from './helpers.js';

const cards = (text) => text.split(' ');

// 手で作ったビュー：席0が自分。players は { up, downCount, bets, inHand }
function fakeView({ street, down, players, legal = { fold: true, check: false, call: 10, bet: 20, raise: null }, pot = 60 }) {
    return {
        you: 0, street, down: cards(down), pot, current: 10, legal, phase: 'bet', turn: 0,
        players: players.map((p, id) => ({ id, up: cards(p.up), downCount: p.downCount ?? (street === 7 ? 3 : 2), bets: p.bets ?? 0, inHand: p.inHand ?? true }))
    };
}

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
    it('役が強いほど大きく、同じ役でも数字が大きいほど大きい（0〜1）。7枚・3枚どちらでも', () => {
        const ladder = ['AS JD 9C 7H 5S 3D 2C', 'AS AD 9C 7H 5S 3D 2C', 'AS AD KC KH 5S 3D 2C', 'AS AD AC 7H 5S 3D 2C', '5S 6D 7C 8H 9S 2D KC', '2D 7D 9D JD KD 3S 4C', 'QS QH QD 4C 4S 2D 3C', '9S 9H 9D 9C KD 2S 3C', '5H 6H 7H 8H 9H 2S 3C', 'TS JS QS KS AS 2D 3C'];
        const values = ladder.map(h => madeStrength(cards(h)));
        values.slice(1).forEach((v, i) => expect(v).toBeGreaterThan(values[i]));
        expect(values.every(v => v >= 0 && v <= 1)).toBe(true);
        expect(madeStrength(cards('KS KD 5C 4H 3S 2D 9C'))).toBeGreaterThan(madeStrength(cards('3S 3D 5C 4H 8S 2D 9C')));
        expect(madeStrength(cards('KS KD 4C'))).toBeGreaterThan(madeStrength(cards('AS KD 4C')));
        expect(madeStrength(cards('AS KD 4C'))).toBeGreaterThan(madeStrength(cards('7S 6D 4C')));
        expect(topPercent(madeStrength(cards('TS JS QS KS AS 2D 3C')))).toBe(1);
        expect(topPercent(madeStrength(cards('9S 7D 5C 3H 2S JD KC')))).toBeGreaterThan(50);
    });
});

describe('勝つ確率', () => {
    const quads = { street: 7, down: 'AS AD AH', players: [{ up: 'AC KS 3C 8D' }, { up: '2S 5D 9H JC' }] };
    const junk = { street: 7, down: '2S 5D 9H', players: [{ up: 'JC 7C 4D KS' }, { up: 'QS QD 7S 3H' }] };

    it('つよい：フォーカードなら、ほぼ勝つ。弱い手で、相手にペアが見えていれば、ほとんど負ける', () => {
        expect(monteCarloEquity(fakeView(quads), createRandom(1), 300)).toBeGreaterThan(0.97);
        expect(monteCarloEquity(fakeView(junk), createRandom(1), 300)).toBeLessThan(0.3);
    });

    it('つよい：賭けてきた相手は強いと読む（同じ札でも、勝つ確率が下がる）', () => {
        const calm = fakeView({ street: 6, down: 'KS KD 9H', players: [{ up: 'AC 7C 4D 2S' }, { up: '9S 8D 5C 3H', bets: 0 }], pot: 100 });
        const aggressive = fakeView({ street: 6, down: 'KS KD 9H', players: [{ up: 'AC 7C 4D 2S' }, { up: '9S 8D 5C 3H', bets: 3 }], pot: 100 });
        const base = monteCarloEquity(calm, createRandom(2), 600);
        const read = monteCarloEquity(aggressive, createRandom(2), 600);
        expect(read).toBeLessThan(base - 0.03);
    });

    it('つよい：降りた相手は数えない。相手が増えるほど、勝つ確率は下がる', () => {
        const one = fakeView({ street: 5, down: 'AS KD 9H', players: [{ up: 'AC KC 4D' }, { up: '9S 8D 5C' }] });
        const two = fakeView({ street: 5, down: 'AS KD 9H', players: [{ up: 'AC KC 4D' }, { up: '9S 8D 5C' }, { up: 'QS JD 7C' }] });
        const folded = fakeView({ street: 5, down: 'AS KD 9H', players: [{ up: 'AC KC 4D' }, { up: '9S 8D 5C' }, { up: 'QS JD 7C', inHand: false }] });
        const a = monteCarloEquity(one, createRandom(3), 500);
        const b = monteCarloEquity(two, createRandom(3), 500);
        expect(b).toBeLessThan(a);
        expect(monteCarloEquity(folded, createRandom(3), 500)).toBeCloseTo(a, 1);
    });

    it('ふつう：相手の表の札にペアが見えていると、勝つ確率の見込みが下がる', () => {
        const calm = fakeView({ street: 5, down: 'KS KD 9H', players: [{ up: 'AC 7C 4D' }, { up: '2S 7D 5C' }] });
        const pair = fakeView({ street: 5, down: 'KS KD 9H', players: [{ up: 'AC 7C 4D' }, { up: 'AS AD 5C' }] });
        expect(visibleEquity(pair)).toBeLessThan(visibleEquity(calm));
        const strong = fakeView({ street: 5, down: 'AS AD AH', players: [{ up: 'AC 7C 4D' }, { up: '2S 7D 5C' }] });
        expect(visibleEquity(strong)).toBeGreaterThan(visibleEquity(calm));
    });
});

describe('賭け方の記録', () => {
    it('よく上げて、弱い手を見せた席の賭けは軽く読む。回数が少ないうちは変えない', () => {
        expect(trustIn(undefined)).toBe(1);
        expect(trustIn({ turns: 3, raises: 3, shows: 1, weak: 1 })).toBe(1);
        expect(trustIn({ turns: 100, raises: 30, shows: 10, weak: 3 })).toBe(1);
        expect(trustIn({ turns: 100, raises: 70, shows: 20, weak: 12 })).toBeLessThan(0.2);
    });

    it('操作の記録から作り直しても同じ値になり、ビューと保存には入らない', () => {
        const game = makeGame(12, { level: 'strong' }, 3);
        for (let i = 0; i < 60 && !game.isOver(); i++) runCpuStep(game, game.turn, PROFILES.normal);
        const saved = game.persist();
        expect(Game.replay(saved.players, saved.options, saved.commands).habits).toEqual(game.habits);
        expect(game.habits.reduce((sum, h) => sum + h.turns, 0)).toBe(game.commands.length);
        expect(createGameView(game, 0)).not.toHaveProperty('habits');
        expect(saved).not.toHaveProperty('habits');
    });
});

describe('賭けの選び方', () => {
    const none = () => 0.9; // でたらめな手を選ばない乱数

    it('やさしい：降りずについていき、強い手でも上げない（相手の札は見ない）', () => {
        const legal = { fold: true, check: false, call: 10, bet: 20, raise: null };
        const strongHand = fakeView({ street: 7, down: 'AS AD AH', players: [{ up: 'AC KS 3C 8D' }, { up: '2S 5D 9H JC' }], legal });
        const weakHand = fakeView({ street: 7, down: '2S 5D 9H', players: [{ up: 'JC 7C 4D KS' }, { up: 'QS QD 7S 3H' }], legal });
        expect(decide(strongHand, none, PROFILES.easy)).toEqual({ type: 'call' });
        expect(decide(weakHand, none, PROFILES.easy)).toEqual({ type: 'call' });
        const free = { fold: false, check: true, call: null, bet: 20, raise: null };
        expect(decide({ ...weakHand, legal: free }, none, PROFILES.easy)).toEqual({ type: 'check' });
    });

    it('つよい：コールが重く、勝てそうにないときは降りる。勝てそうなら、上げる', () => {
        const legal = { fold: true, check: false, call: 40, bet: null, raise: 80 };
        const junk = fakeView({ street: 7, down: '2S 5D 9H', players: [{ up: 'JC 7C 4D KS' }, { up: 'QS QD 7S 3H' }], legal, pot: 120 });
        const quads = fakeView({ street: 7, down: 'AS AD AH', players: [{ up: 'AC KS 3C 8D' }, { up: '2S 5D 9H JC' }], legal, pot: 120 });
        expect(decide(junk, createRandom(5), PROFILES.strong)).toEqual({ type: 'fold' });
        expect(decide(quads, createRandom(5), PROFILES.strong)).toEqual({ type: 'raise' });
    });

    it('つよい：同じビューと乱数からは、同じ手を選ぶ。ヒントはブラフを使わない', () => {
        const view = fakeView({ street: 6, down: 'KS KD 9H', players: [{ up: 'AC 7C 4D 2S' }, { up: '9S 8D 5C 3H' }], legal: { fold: false, check: true, call: null, bet: 40, raise: null } });
        expect(plan(view, createRandom(8), PROFILES.strong)).toEqual(plan(view, createRandom(8), PROFILES.strong));
        expect(plan(view, createRandom(8), { ...PROFILES.strong, hint: true }).command).toEqual(plan(view, createRandom(8), { ...PROFILES.strong, hint: true }).command);
    });
});

describe('最後まで進む', () => {
    it('どの強さでも、打つ手はいつも受け付けられる（受け付けられずに別の手に差し替えることがない）', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            const game = makeGame(21, { hands: 10 }, 4);
            game.players.forEach(p => { p.isCPU = true; });
            for (let i = 0; i < 400 && !game.isOver(); i++) {
                const seat = cpuActors(game)[0];
                const command = chooseCpuCommand(game, seat, PROFILES[level]);
                expect(game.applyCommand(seat, command), `${level} ${i}: ${JSON.stringify(command)} ${game.lastError}`).toBe(true);
            }
        }
    });

    it('どの強さの組み合わせでも、止まらずに終わり、チップの合計は変わらない', () => {
        for (const levels of [['easy', 'easy', 'easy'], ['normal', 'strong', 'easy'], ['strong', 'strong', 'random'], ['random', 'random', 'random']]) {
            for (const seed of [1, 2]) {
                const game = playToEnd(makeGame(seed, { hands: 10 }, 3), levels);
                expect(game.isOver()).toBe(true);
                expect(game.players.reduce((s, p) => s + p.chips, 0)).toBe(TOTAL(3));
            }
        }
    });

    it('CPU の1手は、手番の席にだけ打てる', () => {
        const game = makeGame(22, {}, 3);
        game.players.forEach(p => { p.isCPU = true; });
        const other = (game.turn + 1) % 3;
        expect(runCpuStep(game, other, PROFILES.normal)).toBe(false);
        expect(runCpuStep(game, game.turn, PROFILES.normal)).toBe(true);
        expect(totalChips(game)).toBe(TOTAL(3));
    });
});

describe('強さの順', () => {
    // 同じシードで、席の並びを回しながら対戦させる（速く、毎回同じ結果になる）
    const gap = (profiles, games) => {
        const r = runMatches({ games, profiles, hands: 10 });
        expect(r.stuck).toBe(0);
        return mean(r.chips[0]) - mean(r.chips.slice(1).flat());
    };

    it('つよいは、ふつうに勝ち越す', () => {
        expect(gap(['strong', 'normal', 'normal', 'normal'], 200)).toBeGreaterThan(40);
    });

    it('ふつうは、やさしいに勝ち越す', () => {
        expect(gap(['normal', 'easy', 'easy', 'easy'], 400)).toBeGreaterThan(200);
    });
});
