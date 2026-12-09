/**
 * ピラミッドのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 山札の並びも見たうえで、上がりまでの手順を深さ優先で探す
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 局面は、ピラミッドの取った札の集合（28ビット）・山札側の残っている札の集合（24ビット）・めくった札の数・戻した回数
 *   山札とめくった札は、めくる順の1本の並び（talon）として持つ。残っている札のうち、先頭の waste 枚がめくった札
 *   山札に戻しても並びは変わらない（めくった順のまま、また先頭から出てくる）
 * - 一度調べた局面は、鍵で覚えて調べ直さない。戻せる回数に制限がないときは、戻した回数を鍵に入れない
 * - K の1枚取りは、いつ取っても損をしないので、あれば最初にそれだけを試す
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { SLOTS, TARGET, valueOf, coveredBy, slotRow, createGame, mixSeed, redealLimit } from './game.js';

export const DEFAULT_MAX_NODES = 200000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 20000;
export const SELECT_MAX_TRIES = 60;

const COVER = Array.from({ length: SLOTS }, (_, i) => coveredBy(i).reduce((mask, j) => mask | (1 << j), 0));
const ROW = Array.from({ length: SLOTS }, (_, i) => slotRow(i));
const ALL = (1 << SLOTS) - 1;
const TALON_SHIFT = 16777216; // 2^24

// game.js の局面を、ソルバーの問題に直す
function fromGame(game) {
    const talon = game.waste.concat(game.stock.slice().reverse()); // めくる順
    return {
        pyramid: game.pyramid.map(card => (card < 0 ? -1 : valueOf(card))), // 数（取った札は -1）
        removed: game.pyramid.reduce((mask, card, i) => (card < 0 ? mask | (1 << i) : mask), 0),
        talon: talon.map(valueOf),
        present: (1 << talon.length) - 1,
        waste: game.waste.length,
        recycled: game.recycled,
        limit: redealLimit(game.redeals)
    };
}

const keyOf = (p, s) => `${s.removed * TALON_SHIFT + s.present}:${s.waste * 8 + (p.limit === Infinity ? 0 : s.recycled)}`;

// present の下から n 番目（1 始まり）の位置
function nthBit(mask, n) {
    let index = 0;
    for (let seen = 0; ; index++) {
        if (mask & (1 << index) && ++seen === n) return index;
    }
}

// 次の手の一覧（よさそうな順）。1手は { state（次の局面）, command（手順に直すための記録） }
function expand(p, s) {
    const exposed = [];
    for (let i = 0; i < SLOTS; i++) {
        if (!(s.removed & (1 << i)) && (s.removed & COVER[i]) === COVER[i]) exposed.push(i);
    }
    const wasteIndex = s.waste ? nthBit(s.present, s.waste) : -1;
    const wasteValue = wasteIndex >= 0 ? p.talon[wasteIndex] : 0;
    const take = (a, b) => {
        const next = { ...s };
        const command = { type: 'remove', a: a >= 0 ? `p${a}` : 'w' };
        if (a >= 0) next.removed = s.removed | (1 << a);
        else {
            next.present = s.present & ~(1 << wasteIndex);
            next.waste = s.waste - 1;
        }
        if (b !== undefined) {
            command.b = b >= 0 ? `p${b}` : 'w';
            if (b >= 0) next.removed |= 1 << b;
            else {
                next.present = next.present & ~(1 << wasteIndex);
                next.waste = next.waste - 1;
            }
        }
        return { state: next, command };
    };

    // K の1枚取りは、取って損をしない
    for (const i of exposed) if (p.pyramid[i] === TARGET) return [take(i)];
    if (wasteValue === TARGET) return [take(-1)];

    const pairs = [];
    for (let x = 0; x < exposed.length; x++) {
        for (let y = x + 1; y < exposed.length; y++) {
            const i = exposed[x];
            const j = exposed[y];
            if (p.pyramid[i] + p.pyramid[j] === TARGET) pairs.push({ ...take(i, j), depth: ROW[i] + ROW[j] });
        }
    }
    // めくった札との組：場の札を取るほうを先に（下の段ほど、ほかの札を出す）
    const withWaste = [];
    if (wasteValue) {
        for (const i of exposed) if (p.pyramid[i] + wasteValue === TARGET) withWaste.push({ ...take(i, -1), depth: ROW[i] });
    }
    // 下の段の札を取る手を先に調べる（上の段の札を出すので）
    pairs.sort((l, r) => r.depth - l.depth);
    withWaste.sort((l, r) => r.depth - l.depth);
    const moves = [...pairs, ...withWaste];

    // めくる（山札に残りがあるか、戻せる回数が残っているとき）
    const total = countBits(s.present);
    if (s.waste < total) moves.push({ state: { ...s, waste: s.waste + 1 }, command: { type: 'draw' } });
    else if (s.waste > 0 && s.recycled < p.limit) moves.push({ state: { ...s, waste: 0, recycled: s.recycled + 1 }, command: { type: 'draw' } });
    return moves;
}

function countBits(mask) {
    let n = 0;
    for (let m = mask; m; m &= m - 1) n++;
    return n;
}

export function solve(game, { maxNodes = DEFAULT_MAX_NODES } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const p = fromGame(game);
    const root = { state: initialState(p), parent: null, command: null };
    const seen = new Set([keyOf(p, root.state)]);
    const stack = [root];
    let nodes = 0;
    while (stack.length) {
        if (nodes >= maxNodes) return { status: 'unknown', commands: [], nodes };
        const node = stack.pop();
        nodes++;
        const children = expand(p, node.state);
        // よさそうな手を先に調べるので、逆の順に積む
        for (let c = children.length - 1; c >= 0; c--) {
            const { state, command } = children[c];
            const child = { state, parent: node, command };
            if (state.removed === ALL) return { status: 'solved', commands: pathCommands(child), nodes };
            const key = keyOf(p, state);
            if (seen.has(key)) continue;
            seen.add(key);
            stack.push(child);
        }
    }
    return { status: 'unsolvable', commands: [], nodes };
}

const initialState = (p) => ({ removed: p.removed, present: p.present, waste: p.waste, recycled: p.recycled });

function pathCommands(node) {
    const commands = [];
    for (let n = node; n.parent; n = n.parent) commands.push(n.command);
    return commands.reverse();
}

/**
 * 解ける配置を探す（ジェネレーター）。base から決まる候補を順に調べ、1つ調べるたびに { index, seed, solved } を返す
 * 画面は、1つごとに描画へ戻りながら回す。上がれると分かった最初の候補で終わる
 * 決まらなかった配置（unknown）は選ばないので、選ばれるのは、上限までに手順が見つかる配置だけになる
 */
export function* solvableCandidates(base, redeals, { maxNodes = SELECT_MAX_NODES, maxTries = SELECT_MAX_TRIES } = {}) {
    for (let index = 0; index < maxTries; index++) {
        const seed = mixSeed(base, index);
        const solved = solve(createGame({ seed, redeals }), { maxNodes }).status === 'solved';
        yield { index, seed, solved };
        if (solved) return;
    }
}

// 解ける配置のシード（見つからなければ、最初の候補。まず起きない）
export function pickSolvableSeed(base, redeals, options) {
    for (const candidate of solvableCandidates(base, redeals, options)) if (candidate.solved) return candidate.seed;
    return mixSeed(base, 0);
}

/**
 * ソルバーが最初に調べる手（手順が決まらないときのおすすめに使う）。なければ null
 * 返り値は game.js の操作
 */
export function firstChoice(game) {
    if (game.won) return null;
    const p = fromGame(game);
    const children = expand(p, initialState(p));
    return children.length ? children[0].command : null;
}
