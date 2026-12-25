/**
 * フリーセルのソルバー（DOM に触れない）
 *
 * 局面の「散らかり具合」が小さいものから先に調べる（最良優先の探索）。フリーセルと列の並び順だけが違う局面は、同じものとして1度だけ調べる
 * solve(game, { maxNodes, deadline }) → {
 *   status:   'solved'（上がりまでの手順が見つかった）| 'unsolvable'（調べ尽くして、上がれないと分かった）| 'unknown'（打ち切った）,
 *   commands: 手順（game.js の操作の列。'solved' のときだけ）,
 *   nodes:    調べた局面の数
 * }
 * 打ち切りは調べた局面の数（maxNodes）で決めるので、同じ局面なら、どの端末でも同じ答えになる
 * deadline（Date.now() と比べる時刻）は、ヒントのように待たせたくないときだけ渡す
 */

import {
    COLUMNS, CELL0, FOUND0, COL0, RANKS, CARDS, MAX_NUMBER,
    KING, suitOf, rankOf, stacksOn, cloneState, moveCards, autoMoves, isWon, runLength, placeName, createGame, mixSeed
} from './game.js';

export const VERIFY_MAX_NODES = 60000; // 「解ける問題だけ」の確かめ
export const CANDIDATE_TRIES = 6;

// 局面の散らかり具合（小さいほど上がりに近い）
export function disorder(state) {
    let score = 0;
    let onFoundation = 0;
    for (const n of state.found) onFoundation += n;
    score += (CARDS - onFoundation) * 3;
    for (const col of state.cols) {
        // 自分より小さい札を下に敷いている札（どかさないと、下の札を上げられない）
        let min = RANKS;
        for (let i = 0; i < col.length; i++) {
            const rank = rankOf(col[i]);
            if (rank > min) score += 4;
            else min = rank;
            // 下の札に順に重なっていない札（まとめて動かせない切れ目）
            if (i > 0 && !stacksOn(col[i], col[i - 1], state.sameSuit)) score += 1;
        }
        if (!col.length) score -= 3;
    }
    // 次に上げたい札の上に載っている枚数
    for (let suit = 0; suit < 4; suit++) {
        const want = suit * RANKS + state.found[suit];
        if (state.found[suit] >= RANKS) continue;
        for (const col of state.cols) {
            const at = col.indexOf(want);
            if (at >= 0) {
                score += (col.length - 1 - at) * 2;
                break;
            }
        }
    }
    for (const card of state.cells) if (card >= 0) score += 3;
    return score;
}

// 同じ形の局面を見分ける文字列（フリーセルの並びと列の並びは、そろえてから比べる）
function keyOf(state) {
    const cells = state.cells.filter(card => card >= 0).sort((a, b) => a - b);
    const cols = state.cols.map(col => String.fromCharCode(...col.map(card => card + 48))).sort();
    return `${String.fromCharCode(...cells.map(card => card + 48))}|${cols.join('|')}`;
}

// 局面の鍵（同じ鍵なら、この先にできることは同じ）。通った局面へ戻る手順を避けるのに使う
export const stateKey = keyOf;

/**
 * 局面からの手の一覧（[from, to, count] の配列。場所は数）
 * 空いたフリーセル・空いた列は、どれに置いても同じなので、左の1つだけを行き先にする
 */
export function movesOf(state) {
    const moves = [];
    const freeCell = state.cells.indexOf(-1);
    const emptyCol = state.cols.findIndex(col => !col.length);
    let emptyCols = 0;
    for (const col of state.cols) if (!col.length) emptyCols++;
    let free = 0;
    for (const card of state.cells) if (card < 0) free++;
    // エイト・オフは、空いた列に K しか置けず、空いた列は運ぶ助けにもならない
    const max = state.eightOff ? free + 1 : (free + 1) * 2 ** emptyCols;
    const maxToEmpty = state.eightOff ? free + 1 : (free + 1) * 2 ** Math.max(0, emptyCols - 1);

    const toFoundation = (card, from) => {
        if (state.found[suitOf(card)] === rankOf(card)) moves.push([from, FOUND0 + suitOf(card), 1]);
    };
    for (let i = 0; i < state.cells.length; i++) {
        const card = state.cells[i];
        if (card < 0) continue;
        toFoundation(card, CELL0 + i);
        for (let j = 0; j < COLUMNS; j++) {
            const col = state.cols[j];
            if (col.length && stacksOn(card, col[col.length - 1], state.sameSuit)) moves.push([CELL0 + i, COL0 + j, 1]);
        }
        if (emptyCol >= 0 && (!state.eightOff || rankOf(card) === KING)) moves.push([CELL0 + i, COL0 + emptyCol, 1]);
    }
    for (let i = 0; i < COLUMNS; i++) {
        const col = state.cols[i];
        if (!col.length) continue;
        const top = col[col.length - 1];
        const run = runLength(col, state.sameSuit);
        toFoundation(top, COL0 + i);
        for (let j = 0; j < COLUMNS; j++) {
            if (j === i) continue;
            const target = state.cols[j];
            if (!target.length) continue;
            // 行き先の一番上に重なる札は、ランクの差で決まる
            const count = rankOf(target[target.length - 1]) - rankOf(top);
            if (count >= 1 && count <= run && count <= max && stacksOn(col[col.length - count], target[target.length - 1], state.sameSuit)) moves.push([COL0 + i, COL0 + j, count]);
        }
        if (emptyCol >= 0 && state.eightOff) {
            // K から上をまとめて移す（K が列の底なら、動かす意味がない）
            const count = KING - rankOf(top) + 1;
            if (count <= run && count <= maxToEmpty && count < col.length && rankOf(col[col.length - count]) === KING) moves.push([COL0 + i, COL0 + emptyCol, count]);
        } else if (emptyCol >= 0 && col.length > 1) {
            const count = Math.min(run, maxToEmpty, col.length - 1);
            moves.push([COL0 + i, COL0 + emptyCol, count]);
            if (count > 1) moves.push([COL0 + i, COL0 + emptyCol, 1]);
        }
        if (freeCell >= 0) moves.push([COL0 + i, CELL0 + freeCell, 1]);
    }
    return moves;
}

// 小さい順に取り出す入れ物（二分ヒープ）
class Heap {
    constructor() {
        this.items = [];
    }

    get size() {
        return this.items.length;
    }

    push(node) {
        const items = this.items;
        let i = items.length;
        items.push(node);
        while (i > 0) {
            const parent = (i - 1) >> 1;
            if (items[parent].f <= node.f) break;
            items[i] = items[parent];
            i = parent;
        }
        items[i] = node;
    }

    pop() {
        const items = this.items;
        const top = items[0];
        const last = items.pop();
        if (items.length) {
            let i = 0;
            for (;;) {
                let child = i * 2 + 1;
                if (child >= items.length) break;
                if (child + 1 < items.length && items[child + 1].f < items[child].f) child++;
                if (items[child].f >= last.f) break;
                items[i] = items[child];
                i = child;
            }
            items[i] = last;
        }
        return top;
    }
}

const toCommand = ([from, to, count]) => ({ type: 'move', from: placeName(from), to: placeName(to), count });

// avoid：通らない局面の鍵（stateKey）。渡したときの 'unsolvable' は、それを通らずには上がれないという意味になる
export function solve(game, { maxNodes = VERIFY_MAX_NODES, deadline = Infinity, avoid = [] } = {}) {
    const start = cloneState(game);
    autoMoves(start);
    if (isWon(start)) return { status: 'solved', commands: [], nodes: 0 };
    const seen = new Set([keyOf(start), ...avoid]);
    const heap = new Heap();
    heap.push({ state: start, parent: null, move: null, depth: 0, f: disorder(start) });
    let nodes = 0;
    while (heap.size) {
        if (nodes >= maxNodes || ((nodes & 255) === 255 && Date.now() > deadline)) return { status: 'unknown', commands: [], nodes };
        const node = heap.pop();
        nodes++;
        for (const move of movesOf(node.state)) {
            const state = cloneState(node.state);
            moveCards(state, move[0], move[1], move[2]);
            autoMoves(state);
            const child = { state, parent: node, move, depth: node.depth + 1, f: 0 };
            if (isWon(state)) {
                const commands = [];
                for (let n = child; n.parent; n = n.parent) commands.push(toCommand(n.move));
                return { status: 'solved', commands: commands.reverse(), nodes };
            }
            const key = keyOf(state);
            if (seen.has(key)) continue;
            seen.add(key);
            // 手数が長くなりすぎないよう、深さも少しだけ足す
            child.f = disorder(state) + child.depth * 0.3;
            heap.push(child);
        }
    }
    return { status: 'unsolvable', commands: [], nodes };
}

// 手順が決まらないときの、よさそうな1手（散らかり具合がいちばん小さくなる手）。手がなければ null
// avoid の局面へ戻る手は、ほかに手がないときだけ選ぶ
export function firstChoice(game, { avoid = new Set() } = {}) {
    const start = cloneState(game);
    let best = null;
    let bestScore = Infinity;
    for (const move of movesOf(start)) {
        const state = cloneState(start);
        moveCards(state, move[0], move[1], move[2]);
        autoMoves(state);
        const score = disorder(state) + (avoid.has(keyOf(state)) ? 1e6 : 0);
        if (score < bestScore) {
            bestScore = score;
            best = move;
        }
    }
    return best ? toCommand(best) : null;
}

// base から決まる、i 番目の候補の番号（1〜MAX_NUMBER）
export const candidateNumber = (base, index) => 1 + (mixSeed(base >>> 0, index) % MAX_NUMBER);

/**
 * 解ける問題を探す：base から決まる候補を順に確かめ、{ number, solved } を1つずつ返す（解けるものが出たら終わり）
 * 同じ base なら、どの端末でも同じ順で同じ答えになる（今日の問題に使う）
 */
export function* solvableCandidates(base, { tries = CANDIDATE_TRIES, maxNodes = VERIFY_MAX_NODES } = {}) {
    for (let i = 0; i < tries; i++) {
        const number = candidateNumber(base, i);
        const solved = solve(createGame({ number }), { maxNodes }).status === 'solved';
        yield { number, solved };
        if (solved) return;
    }
}
