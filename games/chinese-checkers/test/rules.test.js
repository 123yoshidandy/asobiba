import { describe, it, expect } from 'vitest';
import {
    CELLS, CORNERS, CORNER_OF, HOLES, HOLES_PER_ROW, NEIGHBOR, JUMP, SEAT_CORNERS, PIECES, DIRS,
    holeAt, initialBoard, reachFrom, legalMoves, checkPath, hasWon, goalOf, homeOf, opposite, stepDistance, validPlayerCount, planeOf, CENTER
} from '../public/js/rules.js';
import { at } from './helpers.js';

const boardWith = (list) => {
    const board = new Int8Array(CELLS);
    list.forEach(([r, x, owner]) => { board[at(r, x)] = owner; });
    return board;
};

describe('盤', () => {
    it('穴は121個で、行ごとの数は 1・2・3・4・13・12・11・10・9・10・11・12・13・4・3・2・1', () => {
        expect(CELLS).toBe(121);
        expect(HOLES_PER_ROW).toEqual([1, 2, 3, 4, 13, 12, 11, 10, 9, 10, 11, 12, 13, 4, 3, 2, 1]);
        const rows = Array(17).fill(0);
        HOLES.forEach(h => rows[h.row]++);
        expect(rows).toEqual(HOLES_PER_ROW);
    });

    it('星は中心について、60度の回転でも同じ形（どの穴も、60度回した先に穴がある）', () => {
        const points = HOLES.map((_, i) => planeOf(i));
        const clean = (v) => (Math.round(v * 1000) / 1000 + 0).toFixed(3);
        const keyOf = ([x, y]) => `${clean(x)},${clean(y)}`;
        const set = new Set(points.map(keyOf));
        const a = Math.PI / 3;
        for (const [x, y] of points) {
            const dx = x - CENTER[0];
            const dy = y - CENTER[1];
            const r = [CENTER[0] + dx * Math.cos(a) - dy * Math.sin(a), CENTER[1] + dx * Math.sin(a) + dy * Math.cos(a)];
            expect(set.has(keyOf(r)), keyOf([x, y])).toBe(true);
        }
    });

    it('隣は6方向で、向かい合う向きは行って戻れる。隣の組の数は、距離 1 の穴の組の数と一致する', () => {
        let edges = 0;
        for (let i = 0; i < CELLS; i++) {
            for (let d = 0; d < 6; d++) {
                const n = NEIGHBOR[i][d];
                if (n < 0) continue;
                edges++;
                expect(NEIGHBOR[n][(d + 3) % 6]).toBe(i);
            }
        }
        // 平面の座標で距離が 1 の組を数え直した数と、同じ（片側ずつ数えたので2で割る）
        let geometric = 0;
        for (let a = 0; a < CELLS; a++) {
            for (let b = a + 1; b < CELLS; b++) {
                const [ax, ay] = planeOf(a);
                const [bx, by] = planeOf(b);
                if (Math.abs(Math.hypot(ax - bx, ay - by) - 1) < 1e-9) geometric++;
            }
        }
        expect(edges / 2).toBe(geometric);
        expect(geometric).toBe(312);
        // 角の先端の穴の隣は2つ、真ん中の穴の隣は6つ
        expect(NEIGHBOR[at(0, 12)].filter(n => n >= 0)).toHaveLength(2);
        expect(NEIGHBOR[at(8, 12)].filter(n => n >= 0)).toHaveLength(6);
    });

    it('飛び越しの先は、隣の隣（同じ向き）。盤の外へは飛べない', () => {
        const center = at(8, 12);
        DIRS.forEach(([dr, dx], d) => {
            expect(JUMP[center][d]).toBe(at(8 + 2 * dr, 12 + 2 * dx));
        });
        expect(JUMP[at(0, 12)][4]).toBe(-1);
        expect(JUMP[at(0, 12)][1]).toBe(at(2, 14));
    });

    it('6つの陣は、穴が10個ずつの三角形で、たがいに重ならない。向かいは (c+3)%6', () => {
        expect(CORNERS.map(c => c.length)).toEqual(Array(6).fill(10));
        expect(new Set(CORNERS.flat()).size).toBe(60);
        // 先端から 1・2・3・4 個の段
        expect(CORNERS[0].map(i => HOLES[i].row)).toEqual([0, 1, 1, 2, 2, 2, 3, 3, 3, 3]);
        CORNERS.forEach((holes, c) => holes.forEach(i => expect(CORNER_OF[i]).toBe(c)));
        // 向かい合う陣は、中心について点対称
        for (let c = 0; c < 6; c++) {
            const mirrored = CORNERS[c].map(i => holeAt(16 - HOLES[i].row, 24 - HOLES[i].x)).sort((a, b) => a - b);
            expect(mirrored).toEqual([...CORNERS[opposite(c)]].sort((a, b) => a - b));
        }
    });

    it('人数ごとの初期配置：2・3・4・6人。1人10個ずつで、ゴールは向かいの陣', () => {
        expect([1, 2, 3, 4, 5, 6, 7].filter(validPlayerCount)).toEqual([2, 3, 4, 6]);
        [2, 3, 4, 6].forEach(n => {
            const board = initialBoard(n);
            for (let seat = 0; seat < n; seat++) {
                expect(board.filter(v => v === seat + 1)).toHaveLength(PIECES);
                CORNERS[homeOf(n, seat)].forEach(i => expect(board[i]).toBe(seat + 1));
            }
            expect(board.filter(Boolean)).toHaveLength(n * PIECES);
            // 向かい合う陣（4人は2組）が、たがいのゴール
            if (n !== 3) SEAT_CORNERS[n].forEach((c, seat) => expect(SEAT_CORNERS[n].includes(opposite(c))).toBe(true) && expect(seat).toBeGreaterThanOrEqual(0));
        });
        expect(SEAT_CORNERS[2].map(c => opposite(c))).toEqual([3, 0]);
        expect(goalOf(3, 0)).toBe(3);
        // 3人のゴールは、だれも使わない陣
        expect(SEAT_CORNERS[3].map(c => SEAT_CORNERS[3].includes(opposite(c)))).toEqual([false, false, false]);
    });

    it('stepDistance：隣は 1、同じ行で x が 2 離れると 1、先端から先端は盤の端から端', () => {
        expect(stepDistance(at(8, 12), at(8, 14))).toBe(1);
        expect(stepDistance(at(8, 12), at(9, 13))).toBe(1);
        expect(stepDistance(at(8, 12), at(8, 16))).toBe(2);
        expect(stepDistance(at(0, 12), at(16, 12))).toBe(16);
    });
});

describe('駒の動き', () => {
    it('歩く：隣の空き穴へ。駒のある穴へは歩けない', () => {
        const board = boardWith([[8, 12, 1], [8, 14, 2]]);
        const moves = reachFrom(board, at(8, 12));
        const dests = moves.map(m => m.to);
        // 隣6つのうち、駒のある右（8,14）は歩けない。ただし、その駒を飛び越して (8,16) へは飛べる
        [[8, 10], [7, 11], [7, 13], [9, 11], [9, 13]].forEach(([r, x]) => expect(dests).toContain(at(r, x)));
        expect(dests).not.toContain(at(8, 14));
        const step = moves.find(m => m.to === at(8, 10));
        expect(step.path).toEqual([at(8, 12), at(8, 10)]);
        expect(step.jump).toBe(false);
    });

    it('飛ぶ：隣の駒（だれの駒でも）を飛び越して、すぐ向こうの空きへ。向こうが埋まっていれば飛べない', () => {
        const mine = reachFrom(boardWith([[8, 12, 1], [8, 14, 1]]), at(8, 12)).map(m => m.to);
        expect(mine).toContain(at(8, 16));
        const theirs = reachFrom(boardWith([[8, 12, 1], [8, 14, 2]]), at(8, 12));
        expect(theirs.find(m => m.to === at(8, 16))?.jump).toBe(true);
        // 向こうの穴が埋まっていれば飛べない
        const blocked = reachFrom(boardWith([[8, 12, 1], [8, 14, 2], [8, 16, 2]]), at(8, 12)).map(m => m.to);
        expect(blocked).not.toContain(at(8, 16));
        // 2つ以上離れた駒は飛び越せない（隣でないと飛べない）
        const far = reachFrom(boardWith([[8, 12, 1], [8, 16, 2]]), at(8, 12)).map(m => m.to);
        expect(far).not.toContain(at(8, 20));
    });

    it('飛び越した駒は取らない：動かしたあとも、盤に残る', () => {
        const board = boardWith([[8, 12, 1], [8, 14, 2]]);
        const check = checkPath(board, 0, [at(8, 12), at(8, 16)]);
        expect(check).toMatchObject({ ok: true, jump: true });
    });

    it('連続ジャンプ：着いた先から続けて飛べる。途中の穴にも着ける。道すじは最短', () => {
        // (10,6) → (10,10) → (8,12) → (8,16)
        const board = boardWith([[10, 6, 1], [10, 8, 2], [9, 11, 2], [8, 14, 2]]);
        const moves = reachFrom(board, at(10, 6));
        const to = (r, x) => moves.find(m => m.to === at(r, x));
        expect(to(10, 10).path).toEqual([at(10, 6), at(10, 10)]);
        expect(to(8, 12).path).toEqual([at(10, 6), at(10, 10), at(8, 12)]);
        expect(to(8, 16).path).toEqual([at(10, 6), at(10, 10), at(8, 12), at(8, 16)]);
        expect(to(8, 16).jump).toBe(true);
    });

    it('歩いたあとに飛ぶことはできない：歩いた先は、そこで終わり', () => {
        // 隣 (8,10) へ歩いた先から (8,12) の駒を飛び越す手は、道すじにない
        const board = boardWith([[8, 8, 1], [8, 12, 2]]);
        const moves = reachFrom(board, at(8, 8));
        expect(moves.find(m => m.to === at(8, 10)).path).toHaveLength(2);
        expect(moves.map(m => m.to)).not.toContain(at(8, 14));
        expect(checkPath(board, 0, [at(8, 8), at(8, 10), at(8, 14)]).ok).toBe(false);
    });

    it('出発の穴は、動く駒がいなくなるので空き：自分の駒の列を、折り返して飛べる', () => {
        // 動く駒が (8,12)。(8,14)・(7,13)… の周りで、出発の穴を使った輪が作れる
        const board = boardWith([[8, 12, 1], [8, 14, 2], [7, 15, 2], [7, 17, 2]]);
        // 経路上の「元の穴」を、飛び越す駒としては数えない
        const moves = reachFrom(board, at(8, 12));
        moves.forEach(m => {
            const check = checkPath(board, 0, m.path);
            expect(check.ok, JSON.stringify(m.path)).toBe(true);
        });
    });

    it('どの動きも、checkPath で認められる（全人数の初期配置・乱数の局面で）', () => {
        [2, 3, 4, 6].forEach(n => {
            const board = initialBoard(n);
            for (let seat = 0; seat < n; seat++) {
                for (const m of legalMoves(board, seat)) {
                    expect(checkPath(board, seat, m.path).ok).toBe(true);
                }
            }
        });
    });

    it('初期配置で動ける手：2人なら、先端の駒は動けず、動ける駒は底の段の4個を含む7個。手は14通り（歩き8・飛び6）', () => {
        const board = initialBoard(2);
        // 先端の駒は囲まれていて動けない
        expect(reachFrom(board, CORNERS[0][0])).toHaveLength(0);
        const moves = legalMoves(board, 0);
        expect(moves).toHaveLength(14);
        expect(moves.filter(m => m.jump)).toHaveLength(6);
        expect(new Set(moves.map(m => m.from)).size).toBe(7);
    });
});

describe('道すじの検査（checkPath）', () => {
    const board = boardWith([[8, 12, 1], [8, 14, 2], [8, 8, 1]]);
    it('正しい歩き・飛びは通る', () => {
        expect(checkPath(board, 0, [at(8, 12), at(7, 13)]).ok).toBe(true);
        expect(checkPath(board, 0, [at(8, 12), at(8, 16)])).toMatchObject({ ok: true, to: at(8, 16), jump: true });
    });
    it('だめな道すじ：形が違う・自分の駒でない・空きでない・飛ぶ駒がない・同じ穴に2度着く', () => {
        const bad = [null, 'x', [], [at(8, 12)], [at(8, 12), 999], [at(8, 12), -1], [1.5, 2], Array(61).fill(at(8, 12))];
        bad.forEach(path => expect(checkPath(board, 0, path).ok).toBe(false));
        expect(checkPath(board, 0, [at(8, 14), at(8, 16)]).ok).toBe(false);     // 相手の駒
        expect(checkPath(board, 0, [at(8, 10), at(8, 12)]).ok).toBe(false);     // 空きの穴から
        expect(checkPath(board, 0, [at(8, 12), at(8, 14)]).ok).toBe(false);     // 駒のある穴へ歩く
        expect(checkPath(board, 0, [at(8, 12), at(8, 20)]).ok).toBe(false);     // 遠すぎる
        expect(checkPath(board, 0, [at(8, 12), at(7, 11), at(6, 10)]).ok).toBe(false); // 飛び越す駒がない
        // 同じ穴に2度着く道すじ
        const loop = boardWith([[8, 12, 1], [8, 14, 2], [9, 15, 2], [9, 13, 2], [7, 13, 2]]);
        expect(checkPath(loop, 0, [at(8, 12), at(8, 16), at(10, 14), at(8, 12)]).ok).toBe(false);
    });
});

describe('勝ち', () => {
    it('10個がゴールの陣に全部入ったら勝ち', () => {
        const board = new Int8Array(CELLS);
        CORNERS[3].forEach(i => { board[i] = 1; });
        expect(hasWon(board, 0, 2)).toBe(true);
        expect(hasWon(board, 1, 2)).toBe(false);
    });

    it('9個が入り、ゴールの穴が全部ふさがっているとき（相手の駒が1つ居座っている）も勝ち。8個や、穴が空いていれば勝てない', () => {
        const board = new Int8Array(CELLS);
        CORNERS[3].forEach((i, k) => { board[i] = k === 0 ? 2 : 1; });
        expect(hasWon(board, 0, 2)).toBe(true);
        board[CORNERS[3][1]] = 2;
        expect(hasWon(board, 0, 2)).toBe(false);
        board[CORNERS[3][1]] = 0;
        board[CORNERS[3][0]] = 0;
        expect(hasWon(board, 0, 2)).toBe(false);
    });

    it('blockedWin：ゴールが埋まり、ほかの駒がどれも元の陣に残っている駒なら、自分の駒1個でも勝ち', () => {
        const board = new Int8Array(CELLS);
        CORNERS[3].forEach((i, k) => { board[i] = k === 0 ? 1 : 2; });   // 席1の陣に、席0が1個
        expect(hasWon(board, 0, 2)).toBe(false);                         // 設定がなければ前の判定
        expect(hasWon(board, 0, 2, true)).toBe(true);
        board[CORNERS[3][0]] = 2;
        expect(hasWon(board, 0, 2, true)).toBe(false);                   // 自分の駒がない
        board[CORNERS[3][0]] = 0;
        expect(hasWon(board, 0, 2, true)).toBe(false);                   // 穴が空いている
    });

    it('blockedWin：自分の陣に自分の駒が残っていれば、まだ勝ちではない', () => {
        const board = new Int8Array(CELLS);
        CORNERS[3].forEach((i, k) => { board[i] = k === 0 ? 1 : 2; });
        board[CORNERS[homeOf(2, 0)][0]] = 1;
        expect(hasWon(board, 0, 2, true)).toBe(false);
        board[CORNERS[homeOf(2, 0)][0]] = 0;
        expect(hasWon(board, 0, 2, true)).toBe(true);
    });

    it('blockedWin：よそから来た他人の駒があれば、前の判定のまま', () => {
        const board = new Int8Array(CELLS);
        // 4人の席0のゴール（左下の陣）：持ち主は席2。席1の駒はよそから来た駒
        CORNERS[goalOf(4, 0)].forEach((i, k) => { board[i] = k === 0 ? 1 : k === 1 ? 2 : 3; });
        expect(homeOf(4, 2)).toBe(goalOf(4, 0));
        expect(hasWon(board, 0, 4, true)).toBe(false);
        board[CORNERS[goalOf(4, 0)][1]] = 3;
        expect(hasWon(board, 0, 4, true)).toBe(true);
    });

    it('初期配置では、どの席も勝っていない（6人でも）', () => {
        [2, 3, 4, 6].forEach(n => {
            const board = initialBoard(n);
            for (let seat = 0; seat < n; seat++) expect(hasWon(board, seat, n)).toBe(false);
        });
    });
});
