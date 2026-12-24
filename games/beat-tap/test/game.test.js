import { describe, it, expect } from 'vitest';
import {
    LANES, LEVELS, LEVEL_RULES, WINDOWS, MAX_SCORE,
    advance, applyCommand, createState, isFullCombo, offsetFromTaps, rankOf, ratio, scoreOf, songSeconds
} from '../public/js/game.js';
import { SONGS } from '../public/js/songs.js';
import { chartOf, compiledOf, songs } from './helpers.js';

describe('曲と押す時刻', () => {
    it('6 曲あり、タイトルの曲は別にある', () => {
        expect(SONGS.length).toBe(6);
        for (const { id } of SONGS) expect(songs[id]).toBeDefined();
        expect(songs.title).toBeDefined();
    });

    it.each(SONGS.map((s) => s.id))('%s：難しいほど音が多く、時刻は曲の中で、間隔は決まり以上', (id) => {
        const charts = LEVELS.map((level) => chartOf(id, level));
        expect(charts[0].length).toBeGreaterThan(40);
        expect(charts[1].length).toBeGreaterThan(charts[0].length);
        expect(charts[2].length).toBeGreaterThan(charts[1].length);
        const length = songSeconds(compiledOf(id));
        charts.forEach((chart, i) => {
            const rule = LEVEL_RULES[LEVELS[i]];
            for (let n = 0; n < chart.length; n++) {
                const { time, lane } = chart[n];
                expect(Number.isInteger(lane) && lane >= 0 && lane < LANES).toBe(true);
                expect(time).toBeGreaterThan(1);
                expect(time).toBeLessThan(length);
                if (!n) continue;
                const gap = time - chart[n - 1].time;
                expect(gap).toBeGreaterThanOrEqual(0);
                // 同時押し（むずかしいだけ）は、別のレーン
                if (gap < 1e-9) {
                    expect(rule.chords).toBe(true);
                    expect(lane).not.toBe(chart[n - 1].lane);
                } else expect(gap).toBeGreaterThanOrEqual(rule.gap - 1e-9);
            }
        });
    });

    it('同じ曲と難しさなら、いつも同じ', () => {
        expect(chartOf('jewel', 'strong')).toEqual(chartOf('jewel', 'strong'));
    });
});

describe('判定', () => {
    const chart = [{ time: 1, lane: 0 }, { time: 2, lane: 1 }, { time: 3, lane: 2 }, { time: 4, lane: 3 }];
    const tap = (state, lane, time) => applyCommand(state, { type: 'tap', lane, time });

    it('ずれの大きさで3段階に分け、はやい・おそいを数える', () => {
        const state = createState(chart);
        expect(tap(state, 0, 1.01).result).toBe('perfect');
        expect(tap(state, 1, 1.92).result).toBe('good');
        expect(tap(state, 2, 3 + WINDOWS.ok - 0.01).result).toBe('ok');
        expect([state.fast, state.slow]).toEqual([1, 1]);
        advance(state, 10);
        expect(state.counts).toEqual({ perfect: 1, good: 1, ok: 1, miss: 1 });
        expect(state.combo).toBe(0);
        expect(state.maxCombo).toBe(3);
        expect(isFullCombo(state)).toBe(false);
        expect(ratio(state)).toBeCloseTo((1 + 0.7 + 0.4) / 4);
    });

    it('音のないところ・違うレーン・おかしな操作は、何も減らない', () => {
        const state = createState(chart);
        expect(tap(state, 0, 0.5)).toBeNull();
        expect(tap(state, 1, 1)).toBeNull();
        expect(tap(state, 7, 1)).toBeNull();
        expect(tap(state, 0, NaN)).toBeNull();
        expect(state.counts.miss).toBe(0);
        expect(tap(state, 0, 1).result).toBe('perfect');
        expect(tap(state, 0, 1.02)).toBeNull();
    });

    it('全部ぴったりなら満点で、全部つないだになる', () => {
        const state = createState(chart);
        for (const note of chart) tap(state, note.lane, note.time);
        expect(scoreOf(state)).toBe(MAX_SCORE);
        expect(rankOf(ratio(state))).toBe('S');
        expect(isFullCombo(state)).toBe(true);
    });
});

describe('ずれの調整', () => {
    it('まん中の値をミリ秒で出し、外れた値は数えない', () => {
        expect(offsetFromTaps([0.1, 0.11, 0.09, 0.1, 0.12, 0.08, 0.9])).toBe(100);
        expect(offsetFromTaps([0.1, 0.1])).toBeNull();
    });
});
