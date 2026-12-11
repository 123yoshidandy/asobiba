import { describe, it, expect } from 'vitest';
import { startBoard, legalMoves, capturesFrom, stepsFrom, findMove, boardAfter, boardAtStep, countPieces, coordName, positionKey, sideOfPiece, isKing, FIRST, SECOND } from '../public/js/rules.js';
import { boardOf, sq, pathOf } from './helpers.js';

const routes = (moves) => moves.map(m => m.path.join('-')).sort();
const routeOf = (...points) => pathOf(...points).join('-');

describe('盤と始めの並び', () => {
    it('8×8 で各16個。黒は下から2・3段目、白は上から2・3段目。手前の段は空き', () => {
        const board = startBoard();
        expect(board).toHaveLength(64);
        expect(countPieces(board)).toEqual({ 1: 16, 2: 16 });
        for (let c = 0; c < 8; c++) {
            expect([board[sq([0, c])], board[sq([1, c])], board[sq([2, c])]]).toEqual([0, 2, 2]);
            expect([board[sq([5, c])], board[sq([6, c])], board[sq([7, c])]]).toEqual([1, 1, 0]);
        }
        expect(board.every(v => v < 3)).toBe(true);
    });

    it('始めの黒の手は、前へ動く8つ（取りも横の動きもない）。白も対称に8つ', () => {
        const board = startBoard();
        const black = legalMoves(board, FIRST);
        expect(black).toHaveLength(8);
        expect(black.every(m => m.capture === 0 && m.to === m.from - 8)).toBe(true);
        const white = legalMoves(board, SECOND);
        expect(white).toHaveLength(8);
        expect(white.every(m => m.to === m.from + 8)).toBe(true);
    });

    it('駒の見分けと呼び名', () => {
        expect([0, 1, 2, 3, 4].map(sideOfPiece)).toEqual([0, 1, 2, 1, 2]);
        expect([1, 2, 3, 4].map(isKing)).toEqual([false, false, true, true]);
        expect(coordName(sq([7, 0]))).toBe('A1');
        expect(coordName(sq([0, 7]))).toBe('H8');
    });
});

describe('駒の動き（取らない）', () => {
    it('前と左右に1マス。後ろと斜めには動けない', () => {
        const black = stepsFrom(boardOf([[4, 3]]), sq([4, 3]));
        expect(black.map(m => m.to).sort((a, b) => a - b)).toEqual([sq([3, 3]), sq([4, 2]), sq([4, 4])]);
        const white = stepsFrom(boardOf([], [[4, 3]]), sq([4, 3]));
        expect(white.map(m => m.to).sort((a, b) => a - b)).toEqual([sq([4, 2]), sq([4, 4]), sq([5, 3])]);
    });

    it('埋まったマス・盤の端へは動けない', () => {
        expect(stepsFrom(boardOf([[4, 0]], [[3, 0], [4, 1]]), sq([4, 0]))).toEqual([]);
        expect(stepsFrom(boardOf([[4, 7], [3, 7]]), sq([4, 7])).map(m => m.to).sort()).toEqual([sq([4, 6])]);
    });

    it('最奥の段に着く手は、王に成る手（promote）', () => {
        const [m] = legalMoves(boardOf([[1, 3]]), FIRST).filter(x => x.to === sq([0, 3]));
        expect(m.promote).toBe(true);
        expect(boardAfter(boardOf([[1, 3]]), m).board[sq([0, 3])]).toBe(3);
        const [w] = legalMoves(boardOf([], [[6, 3]]), SECOND).filter(x => x.to === sq([7, 3]));
        expect(boardAfter(boardOf([], [[6, 3]]), w).board[sq([7, 3])]).toBe(4);
        // 最奥の段へ横に動いても（すでに王でない駒はいない）、途中の段では成らない
        expect(legalMoves(boardOf([[3, 3]]), FIRST).every(m2 => !m2.promote)).toBe(true);
    });
});

describe('駒の取り', () => {
    it('前と左右に、隣の相手の駒を飛び越えて、すぐ向こうの空きへ。飛び越えた駒を取る', () => {
        const fwd = capturesFrom(boardOf([[4, 3]], [[3, 3]]), sq([4, 3]));
        expect(routes(fwd)).toEqual([routeOf([4, 3], [2, 3])]);
        expect(fwd[0].over).toEqual([sq([3, 3])]);
        const side = capturesFrom(boardOf([[4, 3]], [[4, 4]]), sq([4, 3]));
        expect(side.map(m => m.to)).toEqual([sq([4, 5])]);
    });

    it('後ろ・斜めへは飛べない。向こうが埋まっている・自分の駒・遠い駒・盤の外も飛べない', () => {
        expect(capturesFrom(boardOf([[4, 3]], [[5, 3]]), sq([4, 3]))).toEqual([]);
        expect(capturesFrom(boardOf([[4, 3]], [[3, 4]]), sq([4, 3]))).toEqual([]);
        expect(capturesFrom(boardOf([[4, 3]], [[3, 3], [2, 3]]), sq([4, 3]))).toEqual([]);
        expect(capturesFrom(boardOf([[4, 3], [3, 3]]), sq([4, 3]))).toEqual([]);
        expect(capturesFrom(boardOf([[4, 3]], [[2, 3]]), sq([4, 3]))).toEqual([]);
        expect(capturesFrom(boardOf([[1, 0]], [[1, 1]]), sq([1, 0])).map(m => m.to)).toEqual([sq([1, 2])]);
        expect(capturesFrom(boardOf([[4, 6]], [[4, 7]]), sq([4, 6]))).toEqual([]);
        expect(capturesFrom(boardOf([[1, 3]], [[0, 3]]), sq([1, 3]))).toEqual([]);
    });

    it('王の駒（相手の王）も、1つの駒として飛び越えて取れる', () => {
        const moves = capturesFrom(boardOf([[4, 3]], [], [], [[3, 3]]), sq([4, 3]));
        expect(moves).toHaveLength(1);
        expect(boardAfter(boardOf([[4, 3]], [], [], [[3, 3]]), moves[0]).board[sq([3, 3])]).toBe(0);
    });

    it('飛んだあと、さらに飛べるなら続けて飛ぶ（前・左右で向きを変えてよい）。途中では止まれない', () => {
        const board = boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3]]);
        const moves = capturesFrom(board, sq([5, 1]));
        expect(moves).toHaveLength(1);
        expect(moves[0].path).toEqual(pathOf([5, 1], [3, 1], [3, 3], [1, 3]));
        expect(moves[0].over).toEqual([sq([4, 1]), sq([3, 2]), sq([2, 3])]);
        expect(moves[0].capture).toBe(3);
        expect(findMove(board, FIRST, pathOf([5, 1], [3, 1]))).toBeNull();
        expect(findMove(board, FIRST, pathOf([5, 1], [3, 1], [3, 3], [1, 3]))).not.toBeNull();
    });

    it('連続ジャンプで後ろへは戻れない（横へ飛んだあとも、前と左右だけ）', () => {
        // (3,1) に着いたあと、後ろ（下）の (4,1)... は取った駒で、下には飛べない。下に別の白がいても飛べない
        const board = boardOf([[5, 1]], [[4, 1], [3, 2], [4, 3], [5, 3]]);
        const moves = capturesFrom(board, sq([5, 1]));
        expect(moves.every(m => m.over.length === 2)).toBe(true);
        expect(moves.flatMap(m => m.over)).not.toContain(sq([4, 3]));
    });

    it('同じ駒を2度は飛べない。取った駒は手が終わるまで盤に残る（邪魔になる）', () => {
        // 黒 (3,3)：左の白 (3,2) を飛んで (3,1)、前の白 (2,1) を飛んで (1,1)、右の白 (1,2) を飛んで (1,3)。(3,2) は盤に残るが、もう飛ばない
        const board = boardOf([[3, 3]], [[3, 2], [2, 1], [1, 2]]);
        const [m] = capturesFrom(board, sq([3, 3]));
        expect(m.capture).toBe(3);
        // 取った駒が盤に残るので、その上へは飛べない：左の2つ並びを飛んだあと、戻って右へ飛べるマスがふさがれる
        const blocked = capturesFrom(boardOf([[3, 3]], [[3, 2], [3, 4]]), sq([3, 3]));
        expect(routes(blocked)).toEqual([routeOf([3, 3], [3, 1]), routeOf([3, 3], [3, 5])]);
    });

    it('取る義務：取れる手があるときは、取る手だけが指せる手になる', () => {
        const board = boardOf([[4, 3], [5, 6]], [[3, 3], [0, 0]]);
        const moves = legalMoves(board, FIRST);
        expect(moves.every(m => m.capture > 0)).toBe(true);
        expect(moves.every(m => m.from === sq([4, 3]))).toBe(true);
        expect(legalMoves(boardOf([[5, 6]], [[0, 0]]), FIRST).every(m => m.capture === 0)).toBe(true);
    });

    it('最多で取る義務：多く取れる手が1つでもあれば、少ない取りは指せない。同数ならどれも指せる', () => {
        // 左の黒は1個、右の黒は2個（前→右）取れる
        const board = boardOf([[5, 1], [5, 5]], [[4, 1], [4, 5], [3, 6]]);
        expect(routes(legalMoves(board, FIRST))).toEqual([routeOf([5, 5], [3, 5], [3, 7])]);
        expect(findMove(board, FIRST, pathOf([5, 1], [3, 1]))).toBeNull();
        // 同数（どちらも1個）なら、どちらも指せる
        const same = boardOf([[5, 1], [5, 5]], [[4, 1], [4, 5]]);
        expect(routes(legalMoves(same, FIRST))).toEqual([routeOf([5, 1], [3, 1]), routeOf([5, 5], [3, 5])].sort());
    });
});

describe('王（スルタン）', () => {
    it('縦横に何マスでも動く（後ろにも）。駒には飛び越えられず、空きの所だけ', () => {
        const board = boardOf([], [[4, 3]], [[4, 0]], []);
        const dests = stepsFrom(board, sq([4, 0])).map(m => m.to);
        expect(dests).toContain(sq([0, 0]));
        expect(dests).toContain(sq([7, 0]));
        expect(dests).toContain(sq([4, 2]));
        expect(dests).not.toContain(sq([4, 3]));
        expect(dests).not.toContain(sq([4, 4]));
        expect(dests).not.toContain(sq([3, 1]));
        expect(stepsFrom(boardOf([], [], [[4, 0]]), sq([4, 0]))).toHaveLength(7 + 7);
    });

    it('離れた相手の駒を、間が空きなら飛び越えて、向こうの空きの好きなマスに止まれる', () => {
        const board = boardOf([], [[3, 4]], [[3, 1]], []);
        expect(routes(legalMoves(board, FIRST))).toEqual([routeOf([3, 1], [3, 5]), routeOf([3, 1], [3, 6]), routeOf([3, 1], [3, 7])]);
    });

    it('間に別の駒があると飛べない。向こうが埋まっていても飛べない', () => {
        expect(capturesFrom(boardOf([], [[3, 3], [3, 2]], [[3, 1]], []), sq([3, 1]))).toEqual([]);
        expect(capturesFrom(boardOf([[3, 2]], [[3, 4]], [[3, 1]], []), sq([3, 1]))).toEqual([]);
        expect(capturesFrom(boardOf([[3, 3]], [[3, 4]], [[3, 1]], []), sq([3, 1]))).toEqual([]);
        expect(capturesFrom(boardOf([], [[3, 4], [3, 5]], [[3, 1]], []), sq([3, 1]))).toEqual([]);
    });

    it('続けて飛べる着地を選んだ手だけが、最多の手になる', () => {
        // 王 (3,1) が (3,4) を飛ぶ。着地 (3,5)・(3,6)・(3,7) のうち、(3,6) からは上の (2,6) の白を飛べる（(1,6)・(0,6) に着地）。2個取れる手だけが残る
        const board = boardOf([], [[3, 4], [2, 6]], [[3, 1]], []);
        const moves = legalMoves(board, FIRST);
        expect(routes(moves)).toEqual([routeOf([3, 1], [3, 6], [0, 6]), routeOf([3, 1], [3, 6], [1, 6])].sort());
        expect(moves[0].capture).toBe(2);
    });

    it('取った駒は手が終わるまで残る：同じ駒を2度は飛べず、その先へも進めない', () => {
        const board = boardOf([], [[3, 3], [1, 3]], [[3, 1]], []);
        // (3,3) を飛んで (3,4) へ。そこから戻って (3,3) をもう一度は飛べない
        const moves = capturesFrom(board, sq([3, 1]));
        expect(moves.every(m => new Set(m.over).size === m.over.length)).toBe(true);
    });

    it('相手の王も取れる。王は、成っても王のまま（成る手ではない）', () => {
        const board = boardOf([], [], [[3, 1]], [[3, 4]]);
        expect(legalMoves(board, FIRST).every(m => m.capture === 1 && !m.promote)).toBe(true);
        expect(stepsFrom(boardOf([], [], [[1, 1]]), sq([1, 1])).every(m => !m.promote)).toBe(true);
    });

    it('連続して取っている途中で最奥の段に着いても、その手の間は駒のまま（横へ続けて取れる）。手が終わると王に成る', () => {
        // 黒 (2,3) が前の白 (1,3) を飛んで (0,3) に着き、横の白 (0,4) を飛んで (0,5) に止まる
        const board = boardOf([[2, 3]], [[1, 3], [0, 4]]);
        const [m] = legalMoves(board, FIRST);
        expect(m.path).toEqual(pathOf([2, 3], [0, 3], [0, 5]));
        expect(m.promote).toBe(true);
        expect(boardAfter(board, m).board[sq([0, 5])]).toBe(3);
    });
});

describe('盤の更新', () => {
    it('boardAfter：動いて、飛び越えた駒が消える。元の盤は変わらない', () => {
        const board = boardOf([[4, 3]], [[3, 3]]);
        const move = legalMoves(board, FIRST)[0];
        const { board: after, taken } = boardAfter(board, move);
        expect(after[sq([4, 3])]).toBe(0);
        expect(after[sq([2, 3])]).toBe(1);
        expect(after[sq([3, 3])]).toBe(0);
        expect(taken).toEqual([sq([3, 3])]);
        expect(board[sq([4, 3])]).toBe(1);
    });

    it('boardAtStep：連続ジャンプの途中まで動かした盤', () => {
        const board = boardOf([[5, 1]], [[4, 1], [3, 2], [2, 3]]);
        const path = pathOf([5, 1], [3, 1], [3, 3], [1, 3]);
        const mid = boardAtStep(board, path, 2);
        expect(mid[sq([3, 1])]).toBe(1);
        expect(mid[sq([5, 1])]).toBe(0);
        expect(mid[sq([4, 1])]).toBe(0);
        expect(mid[sq([3, 2])]).toBe(2);
        expect(boardAtStep(board, path, 1)).toEqual(board);
        expect(boardAtStep(board, path, 4)).toEqual(boardAfter(board, capturesFrom(board, sq([5, 1]))[0]).board);
    });

    it('局面の見分けは、並びと手番で決まる', () => {
        const board = startBoard();
        expect(positionKey(board, 1)).not.toBe(positionKey(board, 2));
        expect(positionKey(board, 1)).toBe(positionKey([...board], 1));
    });
});
