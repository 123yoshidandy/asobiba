import { describe, it, expect } from 'vitest';
import Game, { DECK, countRanks } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { createRandom } from '../public/js/random.js';
import { PROFILES, LEVELS, normalizeLevel, decideGuess, countingChoice, ruleOfThumb, chooseCpuCommand, runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { makeGame, players, stack, snapshot } from './helpers.js';

// 場の札と、山札に残っている札（カードの一覧）からビューを作る
const viewWith = (field, remaining) => ({ field, remaining: countRanks(remaining), you: 0, turn: 0 });
const chosen = (view, profile, n = 40) => Array.from({ length: n }, (_, i) => decideGuess(view, createRandom(i + 1), profile));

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
    });
});

describe('選び方', () => {
    it('つよい：残りの札を数えて、多いほうを選ぶ（場の札の数字だけでは決めない）', () => {
        // 場の札は 3 だが、低い札（2）はすべて出てしまい、高い札が少ない → ローのほうが多い…ではなく、ロー側が 0 枚なのでハイ
        expect(countingChoice(viewWith('3S', DECK.filter(c => c[0] !== '2')), createRandom(1))).toBe('high');
        // 場の札は 9 だが、高い札がほとんど出てしまった → ロー
        const remaining = DECK.filter(c => !'TJQKA'.includes(c[0]));
        expect(countingChoice(viewWith('9S', remaining), createRandom(1))).toBe('low');
        chosen(viewWith('9S', remaining), PROFILES.strong).forEach(c => expect(c).toBe('low'));
    });

    it('ふつう：数えない。7 以下ならハイ、9 以上ならロー（ときどき逆）', () => {
        const high = chosen(viewWith('4S', DECK), PROFILES.normal, 200);
        expect(high.filter(c => c === 'high').length).toBeGreaterThan(130);
        expect(high.filter(c => c === 'low').length).toBeGreaterThan(5);
        const low = chosen(viewWith('QS', DECK), PROFILES.normal, 200);
        expect(low.filter(c => c === 'low').length).toBeGreaterThan(130);
        expect(ruleOfThumb(viewWith('2S', DECK), createRandom(1))).toBe('high');
        expect(ruleOfThumb(viewWith('AS', DECK), createRandom(1))).toBe('low');
    });

    it('やさしい：ほとんどでたらめ（どちらも選ばれる）', () => {
        const picks = chosen(viewWith('2S', DECK), PROFILES.easy, 100);
        expect(picks.filter(c => c === 'low').length).toBeGreaterThan(20);
        expect(picks.filter(c => c === 'high').length).toBeGreaterThan(20);
    });
});

describe('CPU を動かす', () => {
    it('今の番が CPU のときだけ動く。決めた手は ハイ か ロー', () => {
        const game = new Game([{ name: 'A', isCPU: false }, { name: 'B', isCPU: true }], { seed: 4 });
        expect(cpuActors(game)).toEqual([]);
        expect(runCpuStep(game, 1, PROFILES.strong)).toBe(false);   // 人の番
        game.applyCommand(0, { type: 'guess', choice: 'high' });
        if (game.turn === 1) {
            expect(cpuActors(game)).toEqual([1]);
            expect(['high', 'low']).toContain(chooseCpuCommand(game, 1, PROFILES.normal).choice);
            expect(runCpuStep(game, 1, PROFILES.strong)).toBe(true);
        }
    });

    it('CPU の判断は、ゲームの乱数を使わない（同じ記録から同じ状態になる）', () => {
        const a = makeGame(7, 3, true);
        const b = makeGame(7, 3, true);
        for (let i = 0; i < 30; i++) {
            runCpuStep(a, a.turn, PROFILES.easy);
            runCpuStep(b, b.turn, PROFILES.easy);
        }
        expect(a.commands).toEqual(b.commands);
        expect(snapshot(a)).toBe(snapshot(b));
    });

    it('山札の並びは見ない（ビューだけで決める）', () => {
        const game = makeGame(2, 2, true);
        const view = createGameView(game, 0, { since: 0 });
        expect(JSON.stringify(view)).not.toContain('"deck"');
        // 山札の並びを入れ替えても、決める手は同じ
        const other = makeGame(2, 2, true);
        other.deck.reverse();
        expect(chooseCpuCommand(other, 0, PROFILES.strong)).toEqual(chooseCpuCommand(game, 0, PROFILES.strong));
    });

    it('全員 CPU の対局は、どの強さでも止まらずに終わる', () => {
        for (const level of ['easy', 'normal', 'strong', 'random']) {
            for (const n of [2, 3, 4]) {
                const game = new Game(players(n, true), { seed: n * 7 });
                for (let i = 0; i < 5000 && !game.isOver(); i++) expect(runCpuStep(game, game.turn, PROFILES[level])).toBe(true);
                expect(game.isOver(), `${level}・${n}人`).toBe(true);
            }
        }
    });

    it('stack で作った局面：場の札が A なら、つよいはローを選ぶ', () => {
        const game = makeGame(1, 2, true);
        stack(game, 'AS', ['2C', '3C']);
        expect(chooseCpuCommand(game, 0, PROFILES.strong).choice).toBe('low');
    });
});
