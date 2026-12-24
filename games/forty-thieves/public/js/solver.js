/**
 * フォーティーシーブズのソルバー（DOM に触れない。乱数を使わない）
 *
 * 山札の並びも見て、上がりまでの手順を深さ優先で探す。調べる局面の数（maxNodes）で打ち切る
 * ・組札へ積んでも損をしない札（A、2、または同じマークの1つ小さい札が2枚とも組札にある札）は、探さずに自動で積む
 * ・それ以外の手は、動かしたあとの局面を評価して、よさそうな順に調べる
 * ・手順が長くなりすぎる枝は切り（MAX_DEPTH）、見つからなければ評価に小さなずれを入れて探し直す（RESTARTS）
 * そのため、見つからなくても「上がれない」とは言えない（status は 'solved' か 'unknown'）
 *
 * 中では、札を「マーク×13＋ランク」の数（0〜51）で持つ（2組のどちらかは区別しない）
 */

import { PILES, FOUNDATIONS, RANKS, mixSeed, createGame, isRed } from './game.js';

export const DAILY_MAX_NODES = 12000; // 解ける配置の候補1つを調べる局面の数
export const DAILY_TRIES = 80; // 解ける配置を探すとき、調べる候補の数

const rank = (code) => code % RANKS;
const suit = (code) => Math.floor(code / RANKS);
// 列の below の上に code を重ねられるか（alt は色違いの重ね方）
const fits = (alt, code, below) => (alt ? isRed(suit(below)) !== isRed(suit(code)) : suit(below) === suit(code)) && rank(below) === rank(code) + 1;

function toNode(game) {
    const code = (card) => card % 52;
    return {
        alt: game.rule === 'streets',
        cols: game.tableau.map(pile => pile.map(code)),
        waste: game.waste.map(code),
        stockN: game.stock.length,
        fh: game.found.map(pile => pile.length) // 組札ごとの積んだ枚数（組札 f のマークは f >> 1）
    };
}

const cloneNode = (node) => ({ ...node, cols: node.cols.map(col => col.slice()), waste: node.waste.slice(), fh: node.fh.slice() });

function nodeKey(node) {
    const cols = node.cols.map(col => String.fromCharCode(...col.map(c => 48 + c)));
    cols.sort();
    const pairs = [];
    for (let s = 0; s < 4; s++) pairs.push(Math.min(node.fh[s * 2], node.fh[s * 2 + 1]) * 14 + Math.max(node.fh[s * 2], node.fh[s * 2 + 1]));
    return `${cols.join('/')}|${String.fromCharCode(...node.waste.map(c => 48 + c))}|${node.stockN}|${pairs.join(',')}`;
}

// 局面の鍵（同じ鍵なら、この先にできることは同じ）。通った局面へ戻る手順を避けるのに使う
export const stateKey = (game) => nodeKey(toNode(game));

// code を積める組札（なければ -1）
function foundationOf(node, code) {
    const s = suit(code);
    if (node.fh[s * 2] === rank(code)) return s * 2;
    if (node.fh[s * 2 + 1] === rank(code)) return s * 2 + 1;
    return -1;
}

// 組札へ積んでも損をしないか：その札の上に置く札（同じマークの1つ小さい札）が、もう場に残っていない
// 色違いの重ね方は、積める札は全部積む（損をする場合もあるが、枝が減って、上がる手順がずっと多く見つかる。見つかった手順は正しい）
function isSafe(node, code, f) {
    const r = rank(code);
    if (r <= 1 || node.alt) return true;
    const s = suit(code);
    return Math.min(node.fh[s * 2], node.fh[s * 2 + 1]) >= r;
}

const wasteTop = (node) => node.waste[node.waste.length - 1];

// 損をしない組札への積みを、できるだけ行う（commands に追記する）
function autoFoundation(node, commands) {
    let moved = true;
    while (moved) {
        moved = false;
        const top = wasteTop(node);
        if (top !== undefined) {
            const f = foundationOf(node, top);
            if (f >= 0 && isSafe(node, top, f)) {
                node.waste.pop();
                node.fh[f]++;
                commands.push({ type: 'found', from: 'w' });
                moved = true;
            }
        }
        for (let i = 0; i < PILES; i++) {
            const col = node.cols[i];
            if (!col.length) continue;
            const f = foundationOf(node, col[col.length - 1]);
            if (f >= 0 && isSafe(node, col[col.length - 1], f)) {
                col.pop();
                node.fh[f]++;
                commands.push({ type: 'found', from: i });
                moved = true;
            }
        }
    }
}

const cardsLeft = (node) => RANKS * 8 - node.fh.reduce((sum, h) => sum + h, 0);
const isWon = (node) => cardsLeft(node) === 0;

/**
 * 局面の評価（大きいほどよい）
 * 組札に積んだ枚数、空いた列、続いている札（同じマークで1つずつ小さい）、次に組札へ積みたい札の上の札の少なさ
 */
function evaluate(node, stock) {
    let h = 0;
    for (const f of node.fh) h += 40 * f;
    for (const col of node.cols) {
        if (!col.length) h += 25;
        for (let i = 1; i < col.length; i++) {
            if (fits(node.alt, col[i], col[i - 1])) h += node.alt ? 8 : 1;
        }
    }
    // 次に積みたい札が、どれだけ深く埋まっているか
    for (let f = 0; f < FOUNDATIONS; f++) {
        const need = node.fh[f];
        if (need >= RANKS) continue;
        const code = (f >> 1) * RANKS + need;
        let depth = 60; // 山札の中
        for (let i = 0; i < PILES && depth > 0; i++) {
            const col = node.cols[i];
            for (let j = 0; j < col.length; j++) {
                if (col[j] === code) depth = Math.min(depth, col.length - 1 - j);
            }
        }
        const w = node.waste.lastIndexOf(code);
        if (w >= 0) depth = Math.min(depth, node.waste.length - 1 - w + 1);
        else if (depth === 60) {
            const s = stock.lastIndexOf(code, node.stockN - 1);
            if (s >= 0) depth = Math.min(depth, 8 + Math.floor((node.stockN - 1 - s) / 4));
        }
        h -= Math.min(depth, 12) * 4;
    }
    return h;
}

/**
 * 今できる手を、動かしたあとの局面つきで返す（{ command, node, commands }）。commands は、自動の組札積みを含む操作の列
 * 次の手は調べない：空いた列へは最初の空きだけ、1枚だけの列から空いた列への移動、同じ札どうしの無駄な往復
 */
function expand(node, stock) {
    const out = [];
    const push = (command, apply) => {
        const next = cloneNode(node);
        apply(next);
        const commands = [command];
        autoFoundation(next, commands);
        out.push({ command, node: next, commands });
    };
    const sources = [];
    const top = wasteTop(node);
    if (top !== undefined) sources.push({ from: 'w', code: top });
    for (let i = 0; i < PILES; i++) {
        const col = node.cols[i];
        if (col.length) sources.push({ from: i, code: col[col.length - 1] });
    }
    const emptyIndex = node.cols.findIndex(col => !col.length);
    for (const { from, code } of sources) {
        const take = (next) => (from === 'w' ? next.waste.pop() : next.cols[from].pop());
        const f = foundationOf(node, code);
        if (f >= 0) {
            push({ type: 'found', from }, (next) => { take(next); next.fh[f]++; });
        }
        for (let to = 0; to < PILES; to++) {
            if (to === from) continue;
            const target = node.cols[to];
            if (!target.length) {
                if (to !== emptyIndex) continue;
                if (from !== 'w' && node.cols[from].length === 1) continue;
                push({ type: 'move', from, to }, (next) => { next.cols[to].push(take(next)); });
                continue;
            }
            const below = target[target.length - 1];
            if (!fits(node.alt, code, below)) continue;
            push({ type: 'move', from, to }, (next) => { next.cols[to].push(take(next)); });
        }
    }
    if (node.stockN > 0) {
        push({ type: 'draw' }, (next) => { next.waste.push(stock[--next.stockN]); });
    }
    return out;
}

export const MAX_DEPTH = 220; // 手順の長さの上限（これを超える枝は切る）
export const RESTARTS = 16; // 見つからないとき、評価を変えて探し直す回数

/**
 * 深さ優先で、上がりまでの手順を探す。variant が 0 でなければ、評価に小さなずれを入れて別の枝から探し直す
 */
function search(game, maxNodes, variant, avoid) {
    const stock = game.stock.map(card => card % 52);
    const root = toNode(game);
    const rootCommands = [];
    autoFoundation(root, rootCommands);
    if (isWon(root)) return { status: 'solved', commands: rootCommands, nodes: 1 };
    const seen = new Set([nodeKey(root), ...avoid]);
    const order = (node) => {
        const children = expand(node, stock);
        children.forEach((child, i) => {
            child.value = evaluate(child.node, stock);
            if (variant) child.value += (((Math.imul(i + 1, 0x9E3779B1) ^ Math.imul(variant, 0x85EBCA6B)) >>> 0) % 21) - 10;
        });
        return children.sort((a, b) => b.value - a.value);
    };
    const stack = [{ children: order(root), index: 0 }];
    const path = [rootCommands];
    let nodes = 1;
    let partial = { left: Infinity, commands: [] };
    while (stack.length) {
        const frame = stack[stack.length - 1];
        if (frame.index >= frame.children.length || path.length > MAX_DEPTH) {
            stack.pop();
            path.pop();
            continue;
        }
        const child = frame.children[frame.index++];
        if (isWon(child.node)) return { status: 'solved', commands: [...path, child.commands].flat(), nodes };
        const key = nodeKey(child.node);
        if (seen.has(key)) continue;
        seen.add(key);
        if (++nodes > maxNodes) return { status: 'unknown', commands: [], nodes, partial };
        path.push(child.commands);
        const left = cardsLeft(child.node);
        if (left < partial.left) partial = { left, commands: path.flat() };
        stack.push({ children: order(child.node), index: 0 });
    }
    return { status: 'unknown', commands: [], nodes, partial };
}

/**
 * 上がりまでの手順を探す
 * 返り値：{ status: 'solved' | 'unknown', commands（'solved' のときの、game.js の操作の列）, nodes, partial }
 * partial：'unknown' のとき、調べた中で組札の枚数がいちばん多い局面までの手順（オンラインの CPU が、上がれなくても進めるのに使う）
 */
// avoid：通らない局面の鍵（stateKey）
export function solve(game, { maxNodes = 30000, avoid = [] } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const share = Math.floor(maxNodes / RESTARTS);
    let nodes = 0;
    let partial = { left: Infinity, commands: [] };
    for (let variant = 0; variant < RESTARTS; variant++) {
        const result = search(game, share, variant, avoid);
        nodes += result.nodes;
        if (result.status === 'solved') return { ...result, nodes: Math.min(nodes, maxNodes) };
        if (result.partial.left < partial.left) partial = result.partial;
    }
    return { status: 'unknown', commands: [], nodes: Math.min(nodes, maxNodes), partial: partial.commands };
}

// 手順が決まらないときの、よさそうな手（なければ null）。avoid の局面になる手は選ばない
export function firstChoice(game, { avoid = new Set() } = {}) {
    if (game.won) return null;
    const stock = game.stock.map(card => card % 52);
    const root = toNode(game);
    // 自動で積める札は、ここでは動かさない（局面の評価だけに使う）
    // 自動の組札積みが続く手は、積んだあとの局面になるので、打った直後の局面で比べる
    const children = expand(root, stock).filter(child => !avoid.has(keyAfter(root, stock, child.command)));
    if (!children.length) return null;
    children.forEach(child => { child.value = evaluate(child.node, stock) - (child.command.type === 'draw' ? 50 : 0); });
    children.sort((a, b) => b.value - a.value);
    return children[0].command;
}

// command を1つだけ打ったあとの局面の鍵
function keyAfter(node, stock, command) {
    const next = cloneNode(node);
    if (command.type === 'draw') next.waste.push(stock[--next.stockN]);
    else {
        const code = command.from === 'w' ? next.waste.pop() : next.cols[command.from].pop();
        if (command.type === 'found') next.fh[foundationOf(next, code)]++;
        else next.cols[command.to].push(code);
    }
    return nodeKey(next);
}

export const DEAD_END_MAX_NODES = 2000;

/**
 * もう進められないか：山札が空で、場の札をどう並べ替えても、組札へも、捨て札から場へも動かせない
 * （このときは必ず上がれない。並べ替えが maxNodes より多ければ false）
 */
export function isDeadEnd(game, { maxNodes = DEAD_END_MAX_NODES } = {}) {
    if (game.won || game.stock.length) return false;
    const root = toNode(game);
    const seen = new Set([nodeKey(root)]);
    const queue = [root];
    while (queue.length) {
        for (const child of expand(queue.pop(), [])) {
            if (child.commands.some(command => command.type === 'found' || command.from === 'w')) return false;
            const key = nodeKey(child.node);
            if (seen.has(key)) continue;
            if (seen.size >= maxNodes) return false;
            seen.add(key);
            queue.push(child.node);
        }
    }
    return true;
}

/**
 * 解ける配置の候補を、順に調べる（1つ調べるたびに { seed, solved } を返す。画面は、その間に描画へ戻れる）
 * base と番号から決まるシードを順に試し、解けると分かったところで終わる
 */
export function* solvableCandidates(base, { tries = DAILY_TRIES, maxNodes = DAILY_MAX_NODES, rule } = {}) {
    for (let i = 0; i < tries; i++) {
        const seed = mixSeed(base, i);
        const solved = solve(createGame({ seed, rule }), { maxNodes }).status === 'solved';
        yield { seed, solved };
        if (solved) return;
    }
}

// 解ける配置のシード（見つからなければ、最初の候補）
export function pickSolvableSeed(base, options) {
    let first = null;
    for (const { seed, solved } of solvableCandidates(base, options)) {
        first ??= seed;
        if (solved) return seed;
    }
    return first;
}
