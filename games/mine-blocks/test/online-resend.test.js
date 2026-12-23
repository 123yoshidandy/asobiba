import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// オンライン対戦のモジュールは <script> で読む作りなので、決まりごとの関数だけを取り出して確かめる
const code = readFileSync(new URL('../public/js/online.js', import.meta.url), 'utf8');
const isSolvedUnreported = new Function('NetplayClient', 'getServerUrl', `${code}
return isSolvedUnreported;`)(class {}, () => '');

const game = (phase, number, results) => ({ phase, round: { number, results } });
const solved = { matchId: 'a', round: 2 };

describe('解いた知らせの送り直し', () => {
    it('今の問題に自分の結果がまだなければ送り直す', () => {
        expect(isSolvedUnreported(solved, 'a', game('playing', 2, [null, null]), 0)).toBe(true);
    });

    it('届いていた・問題が替わった・別の試合・解いていないときは送らない', () => {
        expect(isSolvedUnreported(solved, 'a', game('playing', 2, [{ result: 'solved' }, null]), 0)).toBe(false);
        expect(isSolvedUnreported(solved, 'a', game('roundEnd', 2, [null, null]), 0)).toBe(false);
        expect(isSolvedUnreported(solved, 'a', game('playing', 3, [null, null]), 0)).toBe(false);
        expect(isSolvedUnreported(solved, 'b', game('playing', 2, [null, null]), 0)).toBe(false);
        expect(isSolvedUnreported(null, 'a', game('playing', 2, [null, null]), 0)).toBe(false);
    });
});
