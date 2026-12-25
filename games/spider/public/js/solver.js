/**
 * スパイダーソリティアのソルバー（DOM に触れない。乱数を使わない）
 *
 * 伏せた札と山札の並びも見て、上がりまでの手順を深さ優先で探す。調べる局面の数（maxNodes）で打ち切る
 * 手の数を抑えるため、役に立ちにくい手（ほかのマークの上から、ほかのマークの上への横すべりなど）は調べない
 * 手順が長くなりすぎる枝は切り（MAX_DEPTH）、見つからなければ手の並びを少し変えて探し直す（RESTARTS）
 * そのため、見つからなくても「上がれない」とは言えない（status は 'solved' か 'unknown'）。マーク4種類は、ほとんど見つからない
 *
 * 中では、札を「マーク×13＋ランク」の数で持つ（同じマーク・同じランクの札は区別しない）
 */

import { RANKS, KING, setsOf, rankOf, suitOf, mixSeed, createGame } from './game.js';

export const DAILY_MAX_NODES = 60000; // 今日の問題の候補1つを調べる局面の数
export const DAILY_TRIES = 12; // 今日の問題で調べる候補の数

const rank = (code) => code % RANKS;
const sameSuit = (a, b) => Math.floor(a / RANKS) === Math.floor(b / RANKS);

function toNode(game) {
    const code = (card) => suitOf(card, game.suits) * RANKS + rankOf(card);
    return {
        cols: game.tableau.map(pile => pile.up.map(code)),
        down: game.tableau.map(pile => pile.down.map(code)), // 伏せた札（探している間は書き換えず、枚数だけ downN で持つ）
        downN: game.tableau.map(pile => pile.down.length),
        stock: game.stock.map(code),
        stockN: game.stock.length,
        sets: game.sets.length,
        total: setsOf(game), // そろえる組の数
        scorpion: game.scorpion === true
    };
}

const cloneNode = (node) => ({ ...node, cols: node.cols.map(col => col.slice()), downN: node.downN.slice() });

function nodeKey(node) {
    let key = String(node.stockN);
    for (let i = 0; i < node.cols.length; i++) {
        key += `/${node.downN[i]}`;
        const col = node.cols[i];
        for (let j = 0; j < col.length; j++) key += String.fromCharCode(48 + col[j]);
    }
    return key;
}

// 列の上から、同じマークで順に続いている枚数
function runOf(col) {
    if (!col.length) return 0;
    let count = 1;
    while (count < col.length && sameSuit(col[col.length - count], col[col.length - count - 1]) && rank(col[col.length - count]) + 1 === rank(col[col.length - count - 1])) count++;
    return count;
}

function settle(node, index) {
    const col = node.cols[index];
    if (col.length >= RANKS && rank(col[col.length - 1]) === 0 && rank(col[col.length - RANKS]) === KING && runOf(col) >= RANKS) {
        col.length -= RANKS;
        node.sets++;
    }
    if (!col.length && node.downN[index] > 0) col.push(node.down[index][--node.downN[index]]);
}

function applyTo(node, command) {
    if (command.type === 'deal') {
        for (let i = 0; i < node.cols.length && node.stockN > 0; i++) node.cols[i].push(node.stock[--node.stockN]);
        for (let i = 0; i < node.cols.length; i++) settle(node, i);
        return;
    }
    const from = node.cols[command.from];
    const moved = from.splice(from.length - command.count);
    node.cols[command.to].push(...moved);
    settle(node, command.from);
    settle(node, command.to);
}

const cardCount = (node) => node.cols.reduce((sum, col, i) => sum + col.length + node.downN[i], 0);

// スコーピオン：札は1枚ずつなので、重ねられる先は「同じマークの1つ大きい札」が一番上の列だけ（K は空いた列）
function scorpionMoves(node) {
    const moves = [];
    const emptyIndex = node.cols.findIndex(col => !col.length);
    const tops = new Map();
    node.cols.forEach((col, i) => { if (col.length) tops.set(col[col.length - 1], i); });
    for (let from = 0; from < node.cols.length; from++) {
        const col = node.cols[from];
        for (let count = 1; count <= col.length; count++) {
            const head = col[col.length - count];
            const reveals = col.length === count && node.downN[from] > 0;
            const clears = col.length === count && node.downN[from] === 0;
            if (rank(head) === KING) {
                if (emptyIndex < 0 || clears) continue;
                moves.push({ command: { type: 'move', from, to: emptyIndex, count }, value: reveals ? 90 : 30 });
                continue;
            }
            const to = tops.get(head + 1);
            if (to === undefined || to === from) continue;
            moves.push({ command: { type: 'move', from, to, count }, value: (reveals ? 100 : clears ? 60 : 40) + runOf(node.cols[to]) });
        }
    }
    if (node.stockN > 0) moves.push({ command: { type: 'deal' }, value: 0 });
    return moves.sort((a, b) => b.value - a.value);
}

/**
 * 調べる手を、よさそうな順に並べて返す（{ command, value }）
 * 価値の目安：同じマークにつなぐ > 伏せた札をめくる・列を空ける > ほかのマークに重ねる > 空いた列へ > 配る
 */
export function orderedMoves(node) {
    if (node.scorpion) return scorpionMoves(node);
    const moves = [];
    const runs = node.cols.map(runOf);
    const emptyIndex = node.cols.findIndex(col => !col.length);
    const hasEmpty = emptyIndex >= 0;
    for (let from = 0; from < node.cols.length; from++) {
        const col = node.cols[from];
        const run = runs[from];
        if (!run) continue;
        for (let count = 1; count <= run; count++) {
            const head = col[col.length - count];
            const whole = count === run; // 続いている札をそっくり動かす
            const below = col.length > count ? col[col.length - count - 1] : null;
            const seated = below !== null && rank(below) === rank(head) + 1; // いまも、数字が1つ大きい札の上にある
            const reveals = col.length === count && node.downN[from] > 0;
            const clears = col.length === count && node.downN[from] === 0;
            for (let to = 0; to < node.cols.length; to++) {
                if (to === from) continue;
                const target = node.cols[to];
                if (!target.length) {
                    // 空いた列へ：最初の空きだけ。続きをそっくり動かし、下の札が新しく使えるようになる手だけ
                    if (to !== emptyIndex || !whole || clears || seated) continue;
                    moves.push({ command: { type: 'move', from, to, count }, value: (reveals ? 45 : 8) + count });
                    continue;
                }
                const top = target[target.length - 1];
                if (rank(top) !== rank(head) + 1) continue;
                const joins = sameSuit(top, head);
                if (!whole) {
                    // 続きを途中で分けるのは、同じマークにつないで、もっと長い続きになるときだけ
                    if (!joins || runs[to] + count <= run) continue;
                } else if (!joins && seated) {
                    continue; // ほかのマークの上から、ほかのマークの上へ移すだけ
                }
                let value = joins ? 100 + runs[to] + count : 20;
                if (reveals) value += 60;
                else if (clears) value += 50;
                else if (!seated) value += 10;
                moves.push({ command: { type: 'move', from, to, count }, value });
            }
        }
    }
    if (node.stockN > 0) {
        if (!hasEmpty || cardCount(node) < node.cols.length) {
            moves.push({ command: { type: 'deal' }, value: 0 });
        } else {
            // 配るには空いた列を埋める必要がある。上のどの手でも埋まらないときのために、1枚か続きを空いた列へ置く手も足す
            for (let from = 0; from < node.cols.length; from++) {
                const col = node.cols[from];
                if (col.length < 2 && !(col.length === 1 && node.downN[from] > 0)) continue;
                for (const count of new Set([runs[from], 1])) {
                    if (col.length === count && node.downN[from] === 0) continue;
                    if (moves.some(m => m.command.from === from && m.command.to === emptyIndex && m.command.count === count)) continue;
                    moves.push({ command: { type: 'move', from, to: emptyIndex, count }, value: 1 });
                }
            }
        }
    }
    return moves.sort((a, b) => b.value - a.value);
}

export const MAX_DEPTH = 300; // 手順の長さの上限（これを超える枝は切る）
export const RESTARTS = 24; // 見つからないとき、手の並びを変えて探し直す回数

/**
 * 深さ優先で、上がりまでの手順を探す。手順が MAX_DEPTH 手を超える枝は切る（遠回りの手順になるため）
 * variant が 0 でなければ、手の並びに小さなずれを入れて、別の枝から探し直す
 */
function search(game, maxNodes, variant, avoid) {
    const root = toNode(game);
    const seen = new Set([nodeKey(root), ...avoid]);
    const order = (node) => {
        const moves = orderedMoves(node);
        if (!variant) return moves;
        moves.forEach((m, i) => { m.value += ((Math.imul(i + 1, 0x9E3779B1) ^ Math.imul(variant, 0x85EBCA6B)) >>> 0) % 40 - 10; });
        return moves.sort((a, b) => b.value - a.value);
    };
    const stack = [{ node: root, moves: order(root), index: 0 }];
    const path = [];
    let nodes = 1;
    let partial = { value: -Infinity, commands: [] };
    while (stack.length) {
        const frame = stack[stack.length - 1];
        if (frame.index >= frame.moves.length || path.length >= MAX_DEPTH) {
            stack.pop();
            path.pop();
            continue;
        }
        const { command } = frame.moves[frame.index++];
        const next = cloneNode(frame.node);
        applyTo(next, command);
        if (next.sets === next.total) return { status: 'solved', commands: [...path, command], nodes };
        const key = nodeKey(next);
        if (seen.has(key)) continue;
        seen.add(key);
        if (++nodes > maxNodes) return { status: 'unknown', commands: [], nodes, partial };
        path.push(command);
        const value = next.sets * 100 - next.downN.reduce((a, b) => a + b, 0);
        if (value > partial.value) partial = { value, commands: path.slice() };
        stack.push({ node: next, moves: order(next), index: 0 });
    }
    return { status: 'unknown', commands: [], nodes, partial };
}

/**
 * 上がりまでの手順を探す
 * 返り値：{ status: 'solved' | 'unknown', commands（'solved' のときの、game.js の操作の列）, nodes, partial }
 * avoid：通らない局面の鍵（stateKey）
 * partial：'unknown' のとき、調べた中でそろえた組がいちばん多く、表にした札が多い局面までの手順（オンラインの CPU が、上がれなくても進めるのに使う）
 */
export function solve(game, { maxNodes = 30000, avoid = [] } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const share = Math.floor(maxNodes / RESTARTS);
    let nodes = 0;
    let partial = { value: -Infinity, commands: [] };
    for (let variant = 0; variant < RESTARTS; variant++) {
        const result = search(game, share, variant, avoid);
        nodes += result.nodes;
        if (result.status === 'solved') return { ...result, nodes: Math.min(nodes, maxNodes) };
        if (result.partial.value > partial.value) partial = result.partial;
    }
    return { status: 'unknown', commands: [], nodes: Math.min(nodes, maxNodes), partial: partial.commands };
}

// 局面の鍵（同じ鍵なら、この先にできることは同じ。配牌が同じときだけ比べられる）
export const stateKey = (game) => nodeKey(toNode(game));

// 手順が決まらないときの、よさそうな手（なければ null）。avoid の局面へ戻る手は出さない
export function firstChoice(game, { avoid } = {}) {
    if (game.won) return null;
    const node = toNode(game);
    const back = ({ command }) => {
        const next = cloneNode(node);
        applyTo(next, command);
        return avoid.has(nodeKey(next));
    };
    const moves = orderedMoves(node);
    return (avoid ? moves.find(move => !back(move)) : moves[0])?.command ?? null;
}

/**
 * 上がれる配置の候補を、順に調べる（1つ調べるたびに { seed, solved } を返す。画面は、その間に描画へ戻れる）
 * base と番号から決まるシードを順に試し、上がれると分かったところで終わる
 */
export function* solvableCandidates(base, suits, { tries = DAILY_TRIES, maxNodes = DAILY_MAX_NODES, small = false } = {}) {
    for (let i = 0; i < tries; i++) {
        const seed = mixSeed(base, i);
        const solved = solve(createGame({ seed, suits, small }), { maxNodes }).status === 'solved';
        yield { seed, solved };
        if (solved) return;
    }
}

// 上がれる配置のシード（見つからなければ、最初の候補）
export function pickSolvableSeed(base, suits, options) {
    let first = null;
    for (const { seed, solved } of solvableCandidates(base, suits, options)) {
        first ??= seed;
        if (solved) return seed;
    }
    return first;
}
