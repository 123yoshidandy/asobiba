/**
 * 今の置き方から、枠を埋め切れるかを調べる
 * いちばん上の左の空きますから順に、置ける形を試す。5の倍数でない空きの島ができたら、そこで打ち切る
 * 画面を止めないように、step(節の数) で少しずつ進める
 */

import { ORIENTATIONS } from './shapes.js';

export const NODE_LIMIT = 4000000;

// taken：埋まっているます（穴と、置いた形）。pieces：まだ置いていない形
export function createSearch(width, height, taken, pieces, limit = NODE_LIMIT) {
    const size = width * height;
    const board = Uint8Array.from({ length: size }, (_, i) => (taken.has(i) ? 1 : 0));
    const mark = new Uint8Array(size);
    const stack = new Int32Array(size);
    const left = [...pieces];
    const placed = [];
    let nodes = 0;

    function regionsFit() {
        mark.set(board);
        for (let i = 0; i < size; i++) {
            if (mark[i]) continue;
            let top = 0;
            let count = 0;
            stack[top++] = i;
            mark[i] = 1;
            while (top) {
                const at = stack[--top];
                count++;
                const x = at % width;
                if (x > 0 && !mark[at - 1]) { mark[at - 1] = 1; stack[top++] = at - 1; }
                if (x < width - 1 && !mark[at + 1]) { mark[at + 1] = 1; stack[top++] = at + 1; }
                if (at >= width && !mark[at - width]) { mark[at - width] = 1; stack[top++] = at - width; }
                if (at + width < size && !mark[at + width]) { mark[at + width] = 1; stack[top++] = at + width; }
            }
            if (count % 5) return false;
        }
        return true;
    }

    function* search(from) {
        let at = from;
        while (at < size && board[at]) at++;
        if (at === size) return true;
        const ax = at % width;
        const ay = (at - ax) / width;
        for (let p = 0; p < left.length; p++) {
            const name = left[p];
            if (name === null) continue;
            for (let o = 0; o < ORIENTATIONS[name].length; o++) {
                const cells = ORIENTATIONS[name][o];
                const x = ax - cells[0][0];
                const y = ay - cells[0][1];
                if (!cells.every(([cx, cy]) => x + cx >= 0 && x + cx < width && y + cy >= 0 && y + cy < height && !board[(y + cy) * width + x + cx])) continue;
                for (const [cx, cy] of cells) board[(y + cy) * width + x + cx] = 1;
                left[p] = null;
                placed.push({ piece: name, o, x, y });
                nodes++;
                if (nodes % 500 === 0 || nodes >= limit) yield;
                if (regionsFit() && (yield* search(at + 1))) return true;
                placed.pop();
                left[p] = name;
                for (const [cx, cy] of cells) board[(y + cy) * width + x + cx] = 0;
            }
        }
        return false;
    }

    const possible = size - board.reduce((sum, v) => sum + v, 0) === left.length * 5 && regionsFit();
    const run = search(0);
    let result = possible ? null : { status: 'none' };
    return {
        get nodes() { return nodes; },
        // 戻り値：{ status: 'more' | 'found' | 'none' | 'limit', solution }
        step(budget = 20000) {
            if (result) return result;
            const until = nodes + budget;
            while (nodes < until) {
                if (nodes >= limit) return (result = { status: 'limit' });
                const next = run.next();
                if (next.done) return (result = next.value ? { status: 'found', solution: [...placed] } : { status: 'none' });
            }
            return { status: 'more' };
        }
    };
}

export function solveNow(width, height, taken, pieces, limit = NODE_LIMIT) {
    const search = createSearch(width, height, taken, pieces, limit);
    let result = search.step(limit + 1);
    while (result.status === 'more') result = search.step(limit);
    return result;
}
