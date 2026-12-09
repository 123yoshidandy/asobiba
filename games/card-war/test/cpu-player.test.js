import { describe, it, expect } from 'vitest';
import Game, { DECK } from '../public/js/game.js';
import { PROFILES, LEVELS, normalizeLevel, decidePlay, opponentCards, tendencyOf, runCpuStep, cpuActors, chooseCpuCommand } from '../public/js/cpu-player.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, setup, players } from './helpers.js';

// 手札と、相手が持つ札だけを決めた、戦略モードのビュー
function viewWith(top, opponent, { sum = 0, count = 0 } = {}) {
    const owned = DECK.filter(c => !opponent.includes(c));
    return {
        you: 0, mode: 'strategy', top, owned, myDown: [], pot: { up: [], down: [0, 0] },
        players: [{ habit: { sum: 0, count: 0 } }, { habit: { sum, count } }]
    };
}

describe('CPU の強さ', () => {
    it('強さは3段階で、古い名前は読み替える（知らない名前はふつう）', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(Object.values(LEVELS)).toEqual(['やさしい', 'ふつう', 'つよい']);
        expect(['practice', 'novice', '見習い', 'easy'].map(normalizeLevel)).toEqual(['easy', 'easy', 'easy', 'easy']);
        expect(['hard', 'expert', 'master', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'strong']);
        expect(['normal', 'x', undefined, null, 3].map(normalizeLevel)).toEqual(['normal', 'normal', 'normal', 'normal', 'normal']);
    });

    it('ふつうはやさしいに、つよいはふつうに、はっきり勝ち越す（戦略モード・シード固定の対戦）', () => {
        const normalOverEasy = runMatches({ games: 120, profiles: ['normal', 'easy'] });
        expect(normalOverEasy.stuck).toBe(0);
        expect(normalOverEasy.wins[0]).toBeGreaterThan(normalOverEasy.wins[1] * 1.3);
        const strongOverNormal = runMatches({ games: 120, profiles: ['strong', 'normal'] });
        expect(strongOverNormal.stuck).toBe(0);
        expect(strongOverNormal.wins[0]).toBeGreaterThan(strongOverNormal.wins[1] * 1.8);
    });
});

describe('見積もり', () => {
    it('相手の持つ札は、自分の札と場の表の札を除いた残り', () => {
        const view = viewWith(['3S'], ['AS', 'KS']);
        expect(opponentCards(view).sort()).toEqual(['AS', 'KS']);
        view.pot.up = [['AS', 'AH']];
        view.owned = DECK.filter(c => !['AS', 'KS'].includes(c));
        expect(opponentCards(view)).toEqual(['KS']);
    });

    it('相手の傾向は、強い札を出しがちなほど大きい（記録がなければ 0.5）', () => {
        expect(tendencyOf(viewWith(['3S'], ['AS']))).toBe(0.5);
        expect(tendencyOf(viewWith(['3S'], ['AS'], { sum: 9, count: 10 }))).toBeGreaterThan(0.65);
        expect(tendencyOf(viewWith(['3S'], ['AS'], { sum: 1, count: 10 }))).toBeLessThan(0.35);
    });
});

describe('出す札の選び方（戦略モード）', () => {
    const chosen = (view, profile, n = 30) => Array.from({ length: n }, (_, i) => decidePlay(view, createRandom(i + 1), profile));

    it('つよい：相手が弱い札ばかりなら、勝てる札のうち強すぎない札を出す', () => {
        const view = viewWith(['AD', '9H', '3S'], ['2C', '2D', '3C', '4C', '5C', '6C']);
        chosen(view, PROFILES.strong).forEach(i => expect(i).toBe(1));
    });

    it('つよい：勝てそうにないときは、一番弱い札を捨てる', () => {
        const view = viewWith(['3S', '4H', '6D'], ['AC', 'AD', 'KC', 'KD', 'QC', 'QD']);
        chosen(view, PROFILES.strong).forEach(i => expect(i).toBe(0));
    });

    it('ふつう：強い札（J 以上）があればたいてい出し、なければ一番弱い札', () => {
        const strongHand = chosen(viewWith(['3S', 'QH', '5D'], ['9C']), PROFILES.normal, 100);
        expect(strongHand.filter(i => i === 1).length).toBeGreaterThan(60);
        expect(strongHand.every(i => i === 1 || i === 0)).toBe(true);
        chosen(viewWith(['7S', '9H', '5D'], ['9C']), PROFILES.normal).forEach(i => expect(i).toBe(2));
    });

    it('やさしい：ほとんどでたらめ（どの札も選ばれる）', () => {
        const picks = new Set(chosen(viewWith(['3S', '9H', 'QD'], ['9C']), PROFILES.easy, 60));
        expect(picks.size).toBe(3);
    });

    it('札が1枚しかなければ、それを出す', () => {
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => expect(decidePlay(viewWith(['3S'], ['9C']), createRandom(1), profile)).toBe(0));
    });
});

describe('CPU を動かす', () => {
    it('基本モードは、いつも一番上を出す', () => {
        const game = new Game(players(true), { seed: 3, mode: 'basic' });
        for (const level of Object.values(PROFILES)) {
            expect(chooseCpuCommand(game, 0, level)).toEqual({ type: 'play', index: 0 });
        }
    });

    it('まだ出していない CPU だけが動き、決めた手は選べる範囲に入る', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }], { seed: 4, mode: 'strategy' });
        expect(cpuActors(game)).toEqual([1]);
        expect(runCpuStep(game, 1, PROFILES.strong)).toBe(true);
        expect(game.chosen[1]).toBeGreaterThanOrEqual(0);
        expect(game.chosen[1]).toBeLessThan(3);
        expect(cpuActors(game)).toEqual([]);
        expect(runCpuStep(game, 1, PROFILES.strong)).toBe(false);
        game.applyCommand(0, { type: 'play', index: 0 });
        expect(game.rounds).toBe(1);
    });

    it('CPU の判断は、ゲームの乱数を使わない（同じ記録から同じ状態になる）', () => {
        const a = makeGame(7, 'strategy');
        const b = makeGame(7, 'strategy');
        for (let i = 0; i < 40; i++) {
            runCpuStep(a, a.actors()[0], PROFILES.strong);
            runCpuStep(b, b.actors()[0], PROFILES.strong);
        }
        expect(a.commands).toEqual(b.commands);
    });

    it('相手が何を出したかは、ビューに入っていない', () => {
        const game = makeGame(2, 'strategy');
        game.applyCommand(1, { type: 'play', index: 2 });
        const view = createGameView(game, 0);
        expect(view.chosen).toBe(null);
        expect(view.ready).toEqual([false, true]);
        expect(createGameView(game, 1).chosen).toBe(2);
    });
});
