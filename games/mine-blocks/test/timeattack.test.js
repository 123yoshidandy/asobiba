import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// タイムアタックのモジュールは <script> で読む作りなので、決まりごとの関数だけを取り出して確かめる（画面の部分は呼ばない）
const code = readFileSync(new URL('../public/js/timeattack.js', import.meta.url), 'utf8');
const storage = new Map();
const localStorage = {
    getItem: key => (storage.has(key) ? storage.get(key) : null),
    setItem: (key, value) => storage.set(key, value)
};
const api = new Function('localStorage', `${code}
return { ATTACK_PUZZLES, ATTACK_MODES, attackSeeds, formatAttackTime, isNewBest, attackAssistsLeft, loadAttackBest, saveAttackBest };`)(localStorage);
const { ATTACK_PUZZLES, ATTACK_MODES, attackSeeds, formatAttackTime, isNewBest, attackAssistsLeft, loadAttackBest, saveAttackBest } = api;

describe('タイムアタックの問題', () => {
    it('同じ種なら同じ5問、種が違えば別の問題になる', () => {
        expect(attackSeeds(12345)).toEqual(attackSeeds(12345));
        expect(attackSeeds(12345)).not.toEqual(attackSeeds(12346));
        expect(attackSeeds(12345)).toHaveLength(ATTACK_PUZZLES);
    });

    it('5問は重ならず、32bit の符号なし整数になる', () => {
        for (const run of [0, 1, 4294967295, 987654321]) {
            const seeds = attackSeeds(run);
            expect(new Set(seeds).size).toBe(ATTACK_PUZZLES);
            seeds.forEach(seed => {
                expect(Number.isInteger(seed)).toBe(true);
                expect(seed).toBeGreaterThanOrEqual(0);
                expect(seed).toBeLessThan(4294967296);
            });
        }
    });
});

describe('モードの決まり', () => {
    it('旗なしは、おすすめの手も降参も使えない', () => {
        expect(ATTACK_MODES.noflag).toMatchObject({ assists: 0, surrender: false });
        expect(attackAssistsLeft('noflag', 0)).toBe(0);
    });

    it('お助け1回は、1問に1回だけおすすめの手を使える（降参は終了になる）', () => {
        expect(ATTACK_MODES.assist1).toMatchObject({ assists: 1, surrender: true });
        expect(attackAssistsLeft('assist1', 0)).toBe(1);
        expect(attackAssistsLeft('assist1', 1)).toBe(0);
        expect(attackAssistsLeft('assist1', 3)).toBe(0);
    });

    it('知らないモードでは、おすすめの手は使えない', () => {
        expect(attackAssistsLeft('unknown', 0)).toBe(0);
    });
});

describe('タイムの表示とベスト', () => {
    it('0.1秒の位まで、1分を超えたら分も出す', () => {
        expect(formatAttackTime(0)).toBe('0.0秒');
        expect(formatAttackTime(12345)).toBe('12.3秒');
        expect(formatAttackTime(59999)).toBe('59.9秒');
        expect(formatAttackTime(62300)).toBe('1分02.3秒');
        expect(formatAttackTime(-5)).toBe('0.0秒');
    });

    it('ベストがなければ更新、あれば速いときだけ更新', () => {
        expect(isNewBest(undefined, 50000)).toBe(true);
        expect(isNewBest(60000, 50000)).toBe(true);
        expect(isNewBest(50000, 50000)).toBe(false);
        expect(isNewBest(50000, 60000)).toBe(false);
    });

    it('ベストはモードごとに保存され、壊れた保存は無視する', () => {
        expect(loadAttackBest()).toEqual({});
        saveAttackBest('noflag', 61000);
        saveAttackBest('assist1', 45000);
        expect(loadAttackBest()).toEqual({ noflag: 61000, assist1: 45000 });
        storage.set('mine-blocks.attack-best', '{"noflag":"x","assist1":-3,"other":9}');
        expect(loadAttackBest()).toEqual({});
        storage.set('mine-blocks.attack-best', 'not json');
        expect(loadAttackBest()).toEqual({});
    });
});
