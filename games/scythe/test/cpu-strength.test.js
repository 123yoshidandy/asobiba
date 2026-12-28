// 強さの順の対局は時間がかかるので、別のファイルにして並行して流す
import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { runCpuStep, cpuActors, decide, normalizeLevel, PROFILES } from '../public/js/cpu-player.js';
import { playMatch, runMatches } from '../scripts/cpu-match.mjs';
import { snapshot } from './helpers.js';

describe('CPU', () => {
    // CPU は時間で打ち切らず、判断もシードだけで決まるので、勝敗は毎回同じになる。
    // 1試合が手元で約1.6秒かかり、CI は2倍ほど遅いので、試合数は10に抑え、時間にも余裕を持たせる。
    // 先手の有利で結果がゆがまないよう、席を入れ替えて半分ずつ戦う。
    it('やさしい < ふつう：ふつうは、やさしいに大きく勝ち越す', () => {
        const first = runMatches({ games: 5, profiles: ['normal', 'easy'], seedBase: 100 });
        const second = runMatches({ games: 5, profiles: ['easy', 'normal'], seedBase: 100 });
        expect(first.finished + second.finished).toBe(10);
        expect(first.wins[0] + second.wins[1]).toBeGreaterThanOrEqual(9);
    }, 120000);

    it('つよいも、やさしいに勝ち越す', () => {
        const r = runMatches({ games: 4, profiles: ['strong', 'easy'], seedBase: 300 });
        expect(r.finished).toBe(4);
        expect(r.wins[0]).toBeGreaterThanOrEqual(3);
    }, 120000);
});
