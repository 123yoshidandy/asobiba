import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { decide, runCpuStep, cpuActors, expectedTurns, optionCost, PROFILES, LEVELS, normalizeLevel, stateOf } from '../public/js/cpu-player.js';
import { BOARDS, BOARD_IDS } from '../public/js/boards.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, snapshot } from './helpers.js';
import { createRandom } from '../public/js/random.js';

const fixed = () => 0.99; // でたらめにならない乱数
const choiceState = (board, at, rule = 'bounce') => ({ phase: 'choose', board, rule, at, options: BOARDS[board].cells[at].fx.options });

describe('CPU の判断', () => {
    it('振る前は振る', () => {
        expect(decide({ phase: 'roll' }, fixed, PROFILES.strong)).toEqual({ type: 'roll' });
        expect(decide({ phase: 'roll' }, fixed, PROFILES.easy)).toEqual({ type: 'roll' });
    });

    it('つよいは、期待値が小さい項目を選ぶ：休みの損が大きい近道は断り、もう1回は進むより選ぶ', () => {
        // 東海道 6（藤沢）：9マス進んで3回休み か そのまま → 3回休みは大きな損
        expect(decide(choiceState('tokaido', 6), fixed, PROFILES.strong)).toEqual({ type: 'choose', index: 1 });
        // 東海道 13（原）：もう1回振る か 1マス進む → もう1回
        expect(decide(choiceState('tokaido', 13), fixed, PROFILES.strong)).toEqual({ type: 'choose', index: 0 });
        // 東海道 9（箱根のふもと）：2マス戻ってもう1回 か そのまま
        const state = choiceState('tokaido', 9);
        const costs = state.options.map(o => optionCost('tokaido', 'bounce', 9, o));
        expect(decide(state, fixed, PROFILES.strong).index).toBe(costs[0] <= costs[1] ? 0 : 1);
    });

    it('ふつうは、進めるマスで選ぶ：休みは2.5マス分の損、もう1回は2.5マス分の得として数える', () => {
        // 東海道 6：9マス進んで3回休み = 9 - 7.5 = +1.5 → 近道をとる（つよいとは違う）
        expect(decide(choiceState('tokaido', 6), fixed, PROFILES.normal)).toEqual({ type: 'choose', index: 0 });
        // 東海道 13：もう1回 = +2.5、1マス進む = +1 → もう1回
        expect(decide(choiceState('tokaido', 13), fixed, PROFILES.normal)).toEqual({ type: 'choose', index: 0 });
    });

    it('どの強さでも、選ぶ手は必ず通る。3つの盤・2つのゴールの決まりで最後まで進む', () => {
        BOARD_IDS.forEach(board => ['bounce', 'exact'].forEach(goalRule => {
            ['easy', 'normal', 'strong', 'random'].forEach(level => {
                const game = new Game(players(3, true), { seed: 11, board, goalRule });
                let steps = 0;
                while (!game.isOver() && steps++ < 20000) {
                    expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), `${board} ${goalRule} ${level}`).toBe(true);
                }
                expect(game.isOver(), `${board} ${goalRule} ${level}`).toBe(true);
            });
        }));
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）。乱数を渡して同じなら、同じ手', () => {
        const game = new Game(players(2, true), { seed: 4 });
        const before = snapshot(game);
        const state = choiceState('sweets', 4);
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(state, createRandom(5), profile)).toEqual(decide(state, createRandom(5), profile));
        });
        expect(snapshot(game)).toBe(before);
    });

    it('stateOf は、選ぶ待ちのマスと項目を取り出す', () => {
        const game = new Game(players(2, true), { seed: 4, board: 'space' });
        expect(stateOf(game).options).toEqual([]);
        game.players[0].pos = 7;
        game.random = () => 0.01;
        game.applyCommand(0, { type: 'roll' }); // 7+1 = 8（ロケット工場：選ぶ）
        expect(stateOf(game)).toMatchObject({ phase: 'choose', board: 'space', at: 8 });
        expect(stateOf(game).options).toHaveLength(2);
    });
});

describe('ゴールまでの手番の期待値の表', () => {
    it('戻る効果・休み・もう1回を含めて、収まる。つよいが選ぶと、選ばないより必ず期待値が小さい', () => {
        BOARD_IDS.forEach(id => {
            const T = expectedTurns(id, 'bounce');
            BOARDS[id].cells.forEach((c, at) => {
                if (c.fx?.type !== 'choice') return;
                const best = decide(choiceState(id, at), fixed, PROFILES.strong).index;
                const costs = c.fx.options.map(o => optionCost(id, 'bounce', at, o));
                expect(costs[best]).toBeLessThanOrEqual(Math.min(...costs) + 1e-9);
            });
            expect(T[0]).toBeGreaterThan(T[10]);
        });
    });
});

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦。席は回す）', () => {
        const strongVsNormal = runMatches({ games: 3000, profiles: ['strong', 'normal'], seedBase: 900 });
        const normalVsEasy = runMatches({ games: 3000, profiles: ['normal', 'easy'], seedBase: 900 });
        const strongVsEasy = runMatches({ games: 3000, profiles: ['strong', 'easy'], seedBase: 900 });
        [strongVsNormal, normalVsEasy, strongVsEasy].forEach(r => expect(r.stuck).toBe(0));
        expect(strongVsNormal.wins[0]).toBeGreaterThan(strongVsNormal.wins[1]);
        expect(normalVsEasy.wins[0]).toBeGreaterThan(normalVsEasy.wins[1]);
        expect(strongVsEasy.wins[0]).toBeGreaterThan(strongVsEasy.wins[1] * 1.15);
    });
});
