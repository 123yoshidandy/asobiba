import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import {
    decide, runCpuStep, cpuActors, expectedTurns, decisionCosts, PROFILES, LEVELS, normalizeLevel, stateOf, NORMAL_MIN_GAIN
} from '../public/js/cpu-player.js';
import { BOARDS, BOARD_IDS, GOAL_RULES, previewMove } from '../public/js/boards.js';
import { runMatches } from '../scripts/cpu-match.mjs';
import { players, place, snapshot } from './helpers.js';
import { createRandom } from '../public/js/random.js';

const fixed = () => 0.99; // でたらめにならない乱数

// 手番の人（席0）を pos に置いて、券を t 枚持たせた状態を取り出す
function stateAt(board, pos, tickets = 2, rule = 'exact') {
    const game = new Game(players(2, true), { seed: 3, board, goalRule: rule, tickets });
    place(game, 0, pos);
    game.players[0].tickets = tickets;
    return stateOf(game);
}

describe('CPU の判断', () => {
    it('券がなければ、振るだけ', () => {
        ['easy', 'normal', 'strong', 'random'].forEach(level => {
            for (const r of [0.01, 0.5, 0.99]) expect(decide(stateAt('small', 1, 0), () => r, PROFILES[level])).toEqual({ type: 'roll' });
        });
    });

    it('つよいは、券の使いどころを選ぶ：大きなはしごを狙う目は使うが、早いうちの小さな得には取っておく', () => {
        // ふつうの盤の 22：目6で 28 のはしご（→56、+34）
        expect(decide(stateAt('classic', 22), fixed, PROFILES.strong)).toEqual({ type: 'pick', value: 6 });
        // 70：目1で 71 のはしご（→91）
        expect(decide(stateAt('classic', 70), fixed, PROFILES.strong)).toEqual({ type: 'pick', value: 1 });
        // 小さい盤の 1 は、目2で 3 のはしご（+18）が届くが、券を取っておいて振る
        expect(decide(stateAt('small', 1), fixed, PROFILES.strong)).toEqual({ type: 'roll' });
        expect(decide(stateAt('classic', 40), fixed, PROFILES.strong)).toEqual({ type: 'roll' });
    });

    it('つよいは、ゴールにちょうど着く目があれば、使う価値のある所でだけ券を使う。券がなければ使えない', () => {
        // ちょうどのとき、63 は目1だけがゴール：振ると 1/6 なので券を使う
        expect(decide(stateAt('small', 63, 1), fixed, PROFILES.strong)).toEqual({ type: 'pick', value: 1 });
        // 越えてOKの 63 は、どの目でもゴール：券は使わない
        expect(decide(stateAt('small', 63, 2, 'free'), fixed, PROFILES.strong)).toEqual({ type: 'roll' });
    });

    it('つよいは、振るより期待値が小さいときだけ選ぶ（選ぶ目の値が、振る値より小さい）', () => {
        BOARD_IDS.forEach(id => GOAL_RULES.forEach(rule => {
            for (let pos = 0; pos < BOARDS[id].goal; pos += 3) {
                const state = stateAt(id, pos, 2, rule);
                const { roll, picks } = decisionCosts(state);
                const command = decide(state, fixed, PROFILES.strong);
                if (command.type === 'pick') expect(picks[command.value - 1]).toBeLessThan(roll);
                else expect(Math.min(...picks)).toBeGreaterThanOrEqual(roll - 1e-9);
            }
        }));
    });

    it('ふつうは、ゴールに着く目か、大きく進める目があれば使い、なければ振る（ヘビを避けるためには使わない）', () => {
        // 小さい盤の 63：ちょうど、目1だけがゴール → 使う
        expect(decide(stateAt('small', 63, 2), fixed, PROFILES.normal)).toEqual({ type: 'pick', value: 1 });
        // 小さい盤の 1：目2で +18 のはしご → 使う
        expect(decide(stateAt('small', 1), fixed, PROFILES.normal)).toEqual({ type: 'pick', value: 2 });
        // ふつうの盤の 40：大きく進める目も、ゴールもない → 振る
        expect(decide(stateAt('classic', 40), fixed, PROFILES.normal)).toEqual({ type: 'roll' });
        // 22：目6で 28 のはしご（+34）→ 使う。つよいと同じ
        expect(decide(stateAt('classic', 22), fixed, PROFILES.normal)).toEqual({ type: 'pick', value: 6 });
        expect(NORMAL_MIN_GAIN).toBe(12);
    });

    it('どの強さでも、打つ手は必ず通る。2つの盤・3つのゴールの決まり・券の数で最後まで進む', () => {
        BOARD_IDS.forEach(board => GOAL_RULES.forEach(goalRule => [0, 1, 2].forEach(tickets => {
            ['easy', 'normal', 'strong', 'random'].forEach(level => {
                const game = new Game(players(3, true), { seed: 11, board, goalRule, tickets });
                let steps = 0;
                while (!game.isOver() && steps++ < 20000) {
                    expect(runCpuStep(game, cpuActors(game)[0], PROFILES[level]), `${board} ${goalRule} ${tickets} ${level}`).toBe(true);
                }
                expect(game.isOver(), `${board} ${goalRule} ${tickets} ${level}`).toBe(true);
            });
        })));
    });

    it('CPU はゲームの乱数を使わない（考えても状態が変わらない）。乱数を渡して同じなら、同じ手', () => {
        const game = new Game(players(2, true), { seed: 4 });
        const before = snapshot(game);
        const state = stateAt('classic', 20);
        [PROFILES.easy, PROFILES.normal, PROFILES.strong].forEach(profile => {
            expect(decide(state, createRandom(5), profile)).toEqual(decide(state, createRandom(5), profile));
        });
        expect(snapshot(game)).toBe(before);
    });

    it('stateOf は、いる場所・券・6つの目の行き先を取り出す', () => {
        const state = stateAt('small', 1, 1);
        expect(state).toMatchObject({ phase: 'roll', board: 'small', rule: 'exact', pos: 1, tickets: 1 });
        expect(state.moves).toHaveLength(6);
        expect(state.moves[1]).toEqual(previewMove(BOARDS.small, 1, 2, 'exact'));
    });
});

describe('ゴールまでの手番の期待値の表', () => {
    it('券が多いほど、ゴールが近いほど、期待値が小さい。収まる', () => {
        BOARD_IDS.forEach(id => GOAL_RULES.forEach(rule => {
            const W = expectedTurns(id, rule);
            expect(W.length).toBe(3);
            for (let pos = 0; pos < BOARDS[id].goal; pos++) {
                expect(W[1][pos]).toBeLessThanOrEqual(W[0][pos] + 1e-9);
                expect(W[2][pos]).toBeLessThanOrEqual(W[1][pos] + 1e-9);
            }
            expect(W[0][0]).toBeGreaterThan(W[0][BOARDS[id].goal - 6]);
            expect(W[0][BOARDS[id].goal - 1]).toBeGreaterThanOrEqual(1);
        }));
    });
});

describe('CPU の強さ', () => {
    it('旧い強さの名前を読み替える', () => {
        expect(Object.keys(LEVELS)).toEqual(['easy', 'normal', 'strong']);
        expect(['hard', 'expert', 'strong', 'normal', 'easy', 'practice', 'zzz', undefined].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong', 'normal', 'easy', 'easy', 'normal', 'normal']);
    });

    it('つよい > ふつう > やさしい の順に強い（決まったシードの小さな対戦。席は回す）', () => {
        // 既定（ふつうの盤・ちょうど・券2枚）。つよいはふつうに、はっきり勝ち越す
        const options = { boards: ['classic'], rules: ['exact'], seedBase: 900 };
        const strongVsNormal = runMatches({ games: 2400, profiles: ['strong', 'normal'], ...options });
        const normalVsEasy = runMatches({ games: 2400, profiles: ['normal', 'easy'], ...options });
        const strongVsEasy = runMatches({ games: 2400, profiles: ['strong', 'easy'], ...options });
        [strongVsNormal, normalVsEasy, strongVsEasy].forEach(r => expect(r.stuck).toBe(0));
        expect(strongVsNormal.wins[0] / strongVsNormal.finished).toBeGreaterThan(0.54);
        expect(normalVsEasy.wins[0] / normalVsEasy.finished).toBeGreaterThan(0.55);
        expect(strongVsEasy.wins[0] / strongVsEasy.finished).toBeGreaterThan(0.7);
    });
});
