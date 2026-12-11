import { describe, it, expect } from 'vitest';
import { N, CELLS, FIRST, SECOND, LOOPS, LOOP_SLOTS, LOOP_LEN, startBoard, destinationsFrom, stepTargets, captureTargets, captureRoute, legalMoves, boardAfter, countPieces, coordName, positionHash, sideOfSeat, otherSide, loopPathD } from '../public/js/rules.js';
import { createRandom } from '../public/js/random.js';
import { boardOf, sq } from './helpers.js';

const caps = (board, rc) => captureTargets(board, sq(rc));
const cells = (list) => list.map(sq).sort((a, b) => a - b);

describe('始めの並び', () => {
    it('6×6で、黒は下の2段、白は上の2段に12個ずつ', () => {
        const b = startBoard();
        expect(N).toBe(6);
        expect(b).toHaveLength(CELLS);
        expect(countPieces(b)).toEqual({ 1: 12, 2: 12 });
        for (let c = 0; c < 6; c++) {
            expect([b[sq([0, c])], b[sq([1, c])]]).toEqual([SECOND, SECOND]);
            expect([b[sq([4, c])], b[sq([5, c])]]).toEqual([FIRST, FIRST]);
        }
        for (let c = 0; c < 6; c++) expect([b[sq([2, c])], b[sq([3, c])]]).toEqual([0, 0]);
    });

    it('始めから、前列の駒は縦のループで相手の前列の駒を取れる（左右対称）', () => {
        const b = startBoard();
        expect(legalMoves(b, FIRST).filter(m => m.capture).map(m => `${m.from}-${m.to}`).sort()).toEqual(
            [[4, 1, 1, 1], [4, 2, 1, 2], [4, 3, 1, 3], [4, 4, 1, 4]].map(([r, c, r2, c2]) => `${sq([r, c])}-${sq([r2, c2])}`).sort());
        expect(legalMoves(b, SECOND).filter(m => m.capture)).toHaveLength(4);
    });

    it('陣営と席の対応・マスの呼び名', () => {
        expect(sideOfSeat(0, 0)).toBe(FIRST);
        expect(sideOfSeat(1, 0)).toBe(SECOND);
        expect(sideOfSeat(1, 1)).toBe(FIRST);
        expect(otherSide(FIRST)).toBe(SECOND);
        expect(coordName(sq([5, 0]))).toBe('a1');
        expect(coordName(sq([0, 5]))).toBe('f6');
    });
});

describe('ループ', () => {
    it('2本のループは、どちらも24の位置を一周する。交わる点は2回通り、四隅はどちらにも載らない', () => {
        expect(LOOPS).toHaveLength(2);
        LOOPS.forEach(l => expect(l).toHaveLength(LOOP_LEN));
        [[0, 0], [0, 5], [5, 0], [5, 5]].forEach(rc => expect(LOOP_SLOTS[sq(rc)]).toHaveLength(0));
        expect(LOOP_SLOTS[sq([1, 1])].map(s => s.loop)).toEqual([0, 0]);
        expect(LOOP_SLOTS[sq([2, 2])].map(s => s.loop)).toEqual([1, 1]);
        expect(LOOP_SLOTS[sq([1, 2])].map(s => s.loop).sort()).toEqual([0, 1]);
        expect(LOOP_SLOTS[sq([0, 1])]).toHaveLength(1);
        // 輪の隣り合う位置は、盤で隣り合うマス（円弧でつながる所は、盤の端どうし）
        LOOPS.forEach(l => l.forEach((s, i) => {
            const t = l[(i + 1) % LOOP_LEN];
            const d = Math.abs(Math.floor(s / N) - Math.floor(t / N)) + Math.abs((s % N) - (t % N));
            expect(d === 1 || [s, t].every(x => Math.floor(x / N) % 5 === 0 || x % N === 0 || x % N === 5)).toBe(true);
        }));
    });

    it('絵のための道が両方の輪で作れる', () => {
        expect(loopPathD(1)).toContain('A 1 1');
        expect(loopPathD(2)).toContain('A 2 2');
    });
});

describe('ふつうの動き（隣の空きマスへ1マス）', () => {
    it('8方向の空きマスへ動ける。駒のいるマスへは動けない。盤の外へは出ない', () => {
        const b = boardOf([[3, 3], [3, 4]], [[2, 2]]);
        expect([...stepTargets(b, sq([3, 3]))].sort((a, b2) => a - b2)).toEqual(cells([[2, 3], [2, 4], [3, 2], [4, 2], [4, 3], [4, 4]]));
        expect([...stepTargets(boardOf([[0, 0]]), sq([0, 0]))].sort((a, b2) => a - b2)).toEqual(cells([[0, 1], [1, 0], [1, 1]]));
    });
});

describe('取る動き（ループに沿って滑る）', () => {
    it('同じ縦の線の上で、間が空いていれば取れる。通った空きマスが分かる', () => {
        const b = boardOf([[4, 1]], [[1, 1]]);
        expect(caps(b, [4, 1])).toContain(sq([1, 1]));
        expect(captureRoute(b, sq([4, 1]), sq([1, 1]))).toEqual([sq([3, 1]), sq([2, 1])]);
        const { board, taken } = boardAfter(b, sq([4, 1]), sq([1, 1]));
        expect(taken).toEqual([sq([1, 1])]);
        expect(board[sq([1, 1])]).toBe(FIRST);
        expect(board[sq([4, 1])]).toBe(0);
    });

    it('ループの角（円弧）を曲がって、別の線から取れる', () => {
        const b = boardOf([[1, 2]], [[3, 4]]);
        expect(caps(b, [1, 2])).toContain(sq([3, 4]));
        // 上の線を右へ（1,3）（1,4）（1,5）、円弧、縦の線を下へ（0,4）（1,4）（2,4）、そして（3,4）
        expect(captureRoute(b, sq([1, 2]), sq([3, 4]))).toEqual([[1, 3], [1, 4], [1, 5], [0, 4], [1, 4], [2, 4]].map(sq));
    });

    it('最初にぶつかった相手の駒だけが取れる（その先の駒は飛び越せない）', () => {
        const b = boardOf([[4, 1]], [[2, 1], [1, 1]]);
        const t = caps(b, [4, 1]);
        expect(t).toContain(sq([2, 1]));
        // 上へは（2,1）で止まる。（1,1）には、反対回りのループで届くかもしれないが、上からは届かない
        expect(captureRoute(b, sq([4, 1]), sq([1, 1]))?.includes(sq([2, 1])) ?? false).toBe(false);
    });

    it('自分の駒にぶつかると、その向きには進めない', () => {
        const b = boardOf([[3, 1], [2, 1], [4, 1]], [[0, 1]]);
        expect(caps(b, [3, 1])).toEqual([]);
        expect(caps(b, [2, 1])).toEqual([sq([0, 1])]);
    });

    it('自分の駒の元の位置は、空きとして通れる（輪を回って戻ってきて、その先の駒を取る）', () => {
        // （1,1）の駒が左へ：（1,0）、円弧、（0,1）、そして元の（1,1）を通って（2,1）の相手の駒へ。
        // 直接下へ進む道を（2,1）の相手の駒より手前でふさぐことはできないので、独立の計算（下の oracle）と合わせて確かめる
        const b = boardOf([[1, 1]], [[2, 1]]);
        expect(caps(b, [1, 1])).toContain(sq([2, 1]));
    });

    it('四隅の駒は、取る動きができない（ループに載っていない）', () => {
        const b = boardOf([[0, 0]], [[0, 1], [1, 0], [1, 1]]);
        expect(caps(b, [0, 0])).toEqual([]);
        expect(destinationsFrom(b, sq([0, 0]))).toEqual([]);
    });

    it('取れるのは相手の駒だけ。動き先は、1マスの動きと取る動きを合わせたもの', () => {
        const b = boardOf([[4, 1], [4, 2]], [[1, 1], [1, 2]]);
        destinationsFrom(b, sq([4, 1])).forEach(to => {
            if (b[to]) expect(b[to]).toBe(SECOND);
        });
        const m = legalMoves(b, FIRST).find(x => x.from === sq([4, 1]) && x.to === sq([1, 1]));
        expect(m.capture).toBe(1);
        expect(legalMoves(b, FIRST).find(x => x.from === sq([4, 1]) && x.to === sq([4, 2]))).toBeUndefined();
    });
});

// 盤の上の線の動きだけから、取れる駒を求める別の計算（円弧のつなぎ方を、座標から決める）
function oracleTargets(board, from) {
    const side = board[from];
    const r0 = Math.floor(from / N);
    const c0 = from % N;
    const found = new Set();
    const onLine = (r, c, dr) => (dr === 0 ? r >= 1 && r <= 4 : c >= 1 && c <= 4);
    for (const [dr, dc] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        if (!onLine(r0, c0, dr)) continue;
        let r = r0;
        let c = c0;
        let ddr = dr;
        let ddc = dc;
        for (let step = 0; step < 4 * LOOP_LEN; step++) {
            let nr = r + ddr;
            let nc = c + ddc;
            if (nr < 0 || nr >= N || nc < 0 || nc >= N) {
                // 盤の端から円弧へ。つなぎ先の線へ入る
                if (ddc === 1) { // 右へ出る
                    if (r < 3) { nr = 0; nc = 5 - r; ddr = 1; ddc = 0; } else { nr = 5; nc = r === 4 ? 4 : 3; ddr = -1; ddc = 0; }
                } else if (ddc === -1) { // 左へ出る
                    if (r < 3) { nr = 0; nc = r; ddr = 1; ddc = 0; } else { nr = 5; nc = 5 - r; ddr = -1; ddc = 0; }
                } else if (ddr === -1) { // 上へ出る
                    if (c < 3) { nr = c; nc = 0; ddr = 0; ddc = 1; } else { nr = 5 - c; nc = 5; ddr = 0; ddc = -1; }
                } else if (c < 3) { nr = 5 - c; nc = 0; ddr = 0; ddc = 1; } else { nr = c; nc = 5; ddr = 0; ddc = -1; } // 下へ出る
            }
            r = nr;
            c = nc;
            const sqn = r * N + c;
            if (sqn === from) continue;
            const v = board[sqn];
            if (!v) continue;
            if (v !== side) found.add(sqn);
            break;
        }
    }
    return [...found].sort((a, b) => a - b);
}

describe('取れる駒は、座標から別に求めた結果と一致する', () => {
    it('ランダムな盤で、どの駒の取れる先も同じ（始めの並びと、駒を減らした盤を含む）', () => {
        const random = createRandom(11);
        const boards = [startBoard()];
        for (let n = 0; n < 300; n++) {
            const b = Array(CELLS).fill(0);
            const count = 2 + Math.floor(random() * 22);
            for (let i = 0; i < count; i++) b[Math.floor(random() * CELLS)] = random() < 0.5 ? FIRST : SECOND;
            boards.push(b);
        }
        for (const b of boards) {
            for (let from = 0; from < CELLS; from++) {
                if (b[from]) expect(captureTargets(b, from), `${b.join('')} ${from}`).toEqual(oracleTargets(b, from));
            }
        }
    });
});

describe('局面の印', () => {
    it('盤と手番で決まる。手番が違えば違う印', () => {
        const b = startBoard();
        expect(positionHash(b, FIRST)).toBe(positionHash([...b], FIRST));
        expect(positionHash(b, FIRST)).not.toBe(positionHash(b, SECOND));
        const { board } = boardAfter(b, sq([4, 1]), sq([1, 1]));
        expect(positionHash(board, FIRST)).not.toBe(positionHash(b, FIRST));
    });
});
