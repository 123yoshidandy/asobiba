import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, expect } from 'vitest';
import { mayRetryAuto } from '../public/js/game-controller.js';

const view = (commandCount) => ({ commandCount });
const tries = (state, ready, at, times) => Array.from({ length: times }, () => mayRetryAuto(state, ready, view(at))).filter(Boolean).length;

describe('オンラインで操作が断られたときの、自動の手番終了', () => {
    it('つながっていない間は、予約し直さない', () => {
        expect(tries({}, false, 1, 3)).toBe(0);
    });

    it('つながっているときは、3回まで予約し直す', () => {
        expect(tries({}, true, 1, 5)).toBe(3);
    });

    it('対局が進んだら、数え直す', () => {
        const state = {};
        expect(tries(state, true, 1, 4)).toBe(3);
        expect(tries(state, true, 2, 1)).toBe(1);
    });

    // main.js は読み込むと画面を組み立てるので、書き方を確かめる
    it('断られたら理由を出し、送り直せないときは予約を取り消す', () => {
        const source = readFileSync(join(import.meta.dirname, '../public/js/main.js'), 'utf8');
        expect(source).toMatch(/onError: \(message\) => \{[^}]*toast\(message\);\s*update\(\);[^}]*mayRetryAuto\([^\n]*clearTimeout\(app\.autoEnd\);/);
    });
});
