/**
 * クロンダイクのソルバー（DOM に触れない。乱数も時刻も使わない）
 *
 * 伏せた札も山札の並びも見たうえで、上がりまでの手順を深さ優先で探す
 * - 調べた局面の数（maxNodes）で打ち切る。時間ではなく数で区切るので、どの端末でも同じ結果になる
 * - 山札とめくった札は、めくる順の1本の並び（talon）と、めくった枚数（pos）で持つ。
 *   「何回かめくって、その札を使う」を1手として扱い、手順に直すときに「めくる」の操作を足す
 * - 一度調べた局面は、文字列の鍵で覚えて調べ直さない
 * - まず、役に立ちそうな手に絞って探す（列の途中から動かすのは、組札に置ける札が出るときだけ、など）。
 *   それで尽きたら、絞らずにすべての手で探し直す。「上がれない」と答えるのは、すべての手で調べ尽くしたときだけ
 *
 * solve(game, { maxNodes }) → { status: 'solved' | 'unsolvable' | 'unknown', commands, nodes }
 *   solved     上がれる。commands は game から上がりまでの操作の列（game.js の applyCommand にそのまま通せる）
 *   unsolvable 調べ尽くして、上がれないと分かった
 *   unknown    打ち切りまでに決まらなかった
 */

import { RANKS, PILES, KING, suitOf, rankOf, stacksOn, cardOf, createGame, mixSeed } from './game.js';

export const DEFAULT_MAX_NODES = 60000;
// 「解ける配置だけ」で、1つの配置を調べる上限と、調べる配置の数の上限
export const SELECT_MAX_NODES = 20000;
export const SELECT_MAX_TRIES = 40;

// 赤（1・2）と黒（0・3）で、色の違うスートの組
const OPPOSITE = [[1, 2], [0, 3], [0, 3], [1, 2]];

// game.js の局面を、ソルバーの局面に直す
function fromGame(game) {
    return {
        down: game.tableau.map(pile => pile.down),
        dn: game.tableau.map(pile => pile.down.length), // 伏せた札の残り（down の先頭から dn 枚）
        up: game.tableau.map(pile => pile.up),
        found: game.foundations.slice(),
        talon: game.waste.concat(game.stock.slice().reverse()),
        pos: game.waste.length
    };
}

function keyOf(s, draw) {
    let key = '';
    for (let i = 0; i < PILES; i++) {
        key += String.fromCharCode(65 + s.dn[i]);
        const up = s.up[i];
        for (let n = 0; n < up.length; n++) key += String.fromCharCode(48 + up[n]);
        key += '|';
    }
    key += String.fromCharCode(48 + s.found[0], 48 + s.found[1], 48 + s.found[2], 48 + s.found[3]);
    for (let n = 0; n < s.talon.length; n++) key += String.fromCharCode(48 + s.talon[n]);
    // 1枚めくりは、どの札もいつでも使えるので、めくった枚数を区別しない
    return draw === 1 ? key : `${key}#${s.pos}`;
}

// 局面の鍵（同じ鍵なら、この先にできることは同じ）。通った局面へ戻る手順を避けるのに使う
export const stateKey = (game) => keyOf(fromGame(game), game.draw);

// 今の局面から、めくるだけで使えるようになる札
export function reachableCards(game) {
    const state = fromGame(game);
    return reachable(state, game.draw).map(p => state.talon[p - 1]);
}

// 今の pos から、めくり続けて一番上にできる「めくった枚数」の一覧（近い順）
function reachable(s, draw) {
    const n = s.talon.length;
    const list = [];
    if (!n) return list;
    const seen = new Set();
    const add = (p) => {
        if (p > 0 && !seen.has(p)) {
            seen.add(p);
            list.push(p);
        }
    };
    add(s.pos);
    for (let p = s.pos + draw; p < n; p += draw) add(p);
    if (s.pos < n) add(n);
    for (let p = draw; p < n; p += draw) add(p);
    add(n);
    return list;
}

// 列 i から上の count 枚を取ったあとの列（表がなくなったら、伏せた札を表にする）
function takeFromPile(s, next, i, count) {
    const up = s.up[i].slice(0, s.up[i].length - count);
    if (!up.length && s.dn[i] > 0) {
        next.dn = next.dn === s.dn ? s.dn.slice() : next.dn;
        next.dn[i] = s.dn[i] - 1;
        up.push(s.down[i][s.dn[i] - 1]);
    }
    next.up[i] = up;
}

const copy = (s) => ({ down: s.down, dn: s.dn, up: s.up.slice(), found: s.found, talon: s.talon, pos: s.pos });

// 組札に置いても損をしない札か：色の違う2つのスートが、1つ下のランクまで組札にある（A と 2 はいつでも）
function isSafe(s, card) {
    const rank = rankOf(card);
    if (rank <= 1) return true;
    const [a, b] = OPPOSITE[suitOf(card)];
    return s.found[a] >= rank && s.found[b] >= rank;
}

/**
 * 次の手の一覧（よさそうな順）。1手は { next（次の局面）, move（手順に直すための記録） }
 * 損をしない組札への手があれば、それ1つだけを返す
 */
function expand(s, draw, full) {
    // 損をしない組札への手（場の札。1枚めくりなら、めくった札の一番上も）
    for (let i = 0; i < PILES; i++) {
        const up = s.up[i];
        if (!up.length) continue;
        const card = up[up.length - 1];
        if (s.found[suitOf(card)] === rankOf(card) && isSafe(s, card)) return [toFoundationFromPile(s, i)];
    }
    const talonPositions = reachable(s, draw);
    if (draw === 1) {
        for (const p of talonPositions) {
            const card = s.talon[p - 1];
            if (s.found[suitOf(card)] === rankOf(card) && isSafe(s, card)) return [fromTalon(s, p, -1)];
        }
    }

    const reveal = []; // 伏せた札を表にする手
    const foundation = []; // 組札へ
    const talonToPile = []; // めくった札を場へ
    const empties = []; // 列を空ける手・K を空いた列へ
    const partial = []; // 列の途中から動かして、組札に置ける札を出す手
    const back = []; // 組札から場へ戻す手

    let firstEmpty = -1;
    for (let j = 0; j < PILES; j++) {
        if (!s.up[j].length) {
            firstEmpty = j;
            break;
        }
    }

    for (let i = 0; i < PILES; i++) {
        const up = s.up[i];
        if (!up.length) continue;
        const top = up[up.length - 1];
        if (s.found[suitOf(top)] === rankOf(top)) foundation.push(toFoundationFromPile(s, i));
        const base = up[0];
        for (let j = 0; j < PILES; j++) {
            if (j === i || !s.up[j].length) continue;
            const target = s.up[j][s.up[j].length - 1];
            // 表の札をまとめて動かす
            if (stacksOn(base, target)) (s.dn[i] > 0 ? reveal : empties).push(pileToPile(s, i, j, up.length));
            // 途中から動かす：出てくる札が、すぐ組札に置けるときだけ
            for (let m = 1; m < up.length; m++) {
                if (!stacksOn(up[m], target)) continue;
                const exposed = up[m - 1];
                if (full || s.found[suitOf(exposed)] === rankOf(exposed)) partial.push(pileToPile(s, i, j, up.length - m));
            }
        }
        // K から始まる表の札を、空いた列へ（伏せた札が出るときだけ）
        if (firstEmpty >= 0 && rankOf(base) === KING && s.dn[i] > 0) reveal.push(pileToPile(s, i, firstEmpty, up.length));
    }

    for (const p of talonPositions) {
        const card = s.talon[p - 1];
        if (s.found[suitOf(card)] === rankOf(card)) foundation.push(fromTalon(s, p, -1));
        if (rankOf(card) === KING) {
            if (firstEmpty >= 0) empties.push(fromTalon(s, p, firstEmpty));
            continue;
        }
        for (let j = 0; j < PILES; j++) {
            const up = s.up[j];
            if (up.length && stacksOn(card, up[up.length - 1])) talonToPile.push(fromTalon(s, p, j));
        }
    }

    // 組札から戻す：戻した札の上に、すぐ重ねられる札があるときだけ
    for (let suit = 0; suit < 4; suit++) {
        const count = s.found[suit];
        if (count < (full ? 1 : 2)) continue;
        const card = cardOf(suit, count - 1);
        if (!full && !wanted(s, card, talonPositions)) continue;
        for (let j = 0; j < PILES; j++) {
            const up = s.up[j];
            if (up.length && stacksOn(card, up[up.length - 1])) back.push(fromFoundation(s, suit, j));
        }
        if (full && rankOf(card) === KING && firstEmpty >= 0) back.push(fromFoundation(s, suit, firstEmpty));
    }

    // 伏せた札が多い列から表にする
    reveal.sort((a, b) => b.gain - a.gain);
    return [...reveal, ...foundation, ...talonToPile, ...empties, ...partial, ...back];
}

// card の上に重ねたい札（色が違い、1つ小さい）が、場の表の札の先頭か、使える山札にあるか
function wanted(s, card, talonPositions) {
    for (let i = 0; i < PILES; i++) {
        const up = s.up[i];
        if (up.length && s.dn[i] > 0 && stacksOn(up[0], card)) return true;
    }
    for (const p of talonPositions) if (stacksOn(s.talon[p - 1], card)) return true;
    return false;
}

function toFoundationFromPile(s, i) {
    const next = copy(s);
    const card = s.up[i][s.up[i].length - 1];
    takeFromPile(s, next, i, 1);
    next.found = s.found.slice();
    next.found[suitOf(card)]++;
    return { next, move: { kind: 'pile', from: i, to: -1, count: 1 }, gain: 0 };
}

function pileToPile(s, i, j, count) {
    const next = copy(s);
    const cards = s.up[i].slice(s.up[i].length - count);
    takeFromPile(s, next, i, count);
    next.up[j] = s.up[j].concat(cards);
    return { next, move: { kind: 'pile', from: i, to: j, count }, gain: s.dn[i] };
}

// めくった枚数が p になるまでめくり、その一番上の札を使う（to は列。-1 なら組札）
function fromTalon(s, p, to) {
    const next = copy(s);
    const card = s.talon[p - 1];
    next.talon = s.talon.slice(0, p - 1).concat(s.talon.slice(p));
    next.pos = p - 1;
    if (to < 0) {
        next.found = s.found.slice();
        next.found[suitOf(card)]++;
    } else {
        next.up[to] = s.up[to].concat(card);
    }
    return { next, move: { kind: 'talon', p, to }, gain: 0 };
}

function fromFoundation(s, suit, j) {
    const next = copy(s);
    next.found = s.found.slice();
    next.found[suit]--;
    next.up[j] = s.up[j].concat(cardOf(suit, next.found[suit]));
    return { next, move: { kind: 'found', suit, to: j }, gain: 0 };
}

// めくった枚数を pos から p にするための「めくる」の回数（山札を戻す1回を含む）
export function drawsTo(pos, p, n, draw) {
    if (p === pos) return 0;
    if (p > pos && ((p - pos) % draw === 0 || p === n)) return Math.ceil((p - pos) / draw);
    return Math.ceil((n - pos) / draw) + 1 + Math.ceil(p / draw);
}

// ソルバーの1手を、game.js の操作の列に直す（s は手を打つ前の局面）
function toCommands(s, move, draw) {
    const place = (to) => (to < 0 ? 'f' : `t${to}`);
    if (move.kind === 'pile') return [{ type: 'move', from: `t${move.from}`, to: place(move.to), count: move.count }];
    if (move.kind === 'found') return [{ type: 'move', from: `f${move.suit}`, to: place(move.to), count: 1 }];
    const commands = [];
    const draws = drawsTo(s.pos, move.p, s.talon.length, draw);
    for (let i = 0; i < draws; i++) commands.push({ type: 'draw' });
    commands.push({ type: 'move', from: 'w', to: place(move.to), count: 1 });
    return commands;
}

const isWon = (s) => s.found[0] + s.found[1] + s.found[2] + s.found[3] === 4 * RANKS;

// avoid：通らない局面の鍵（stateKey）。渡したときの 'unsolvable' は、それを通らずには上がれないという意味になる
export function solve(game, { maxNodes = DEFAULT_MAX_NODES, avoid = [] } = {}) {
    if (game.won) return { status: 'solved', commands: [], nodes: 0 };
    const first = search(game, false, maxNodes, avoid);
    if (first.status !== 'unsolvable') return first;
    const second = search(game, true, maxNodes - first.nodes, avoid);
    return { ...second, nodes: first.nodes + second.nodes };
}

function search(game, full, maxNodes, avoid) {
    const draw = game.draw;
    const root = { state: fromGame(game), parent: null, move: null };
    const seen = new Set([keyOf(root.state, draw), ...avoid]);
    const stack = [root];
    let nodes = 0;
    while (stack.length) {
        if (nodes >= maxNodes) return { status: 'unknown', commands: [], nodes };
        const node = stack.pop();
        nodes++;
        const children = expand(node.state, draw, full);
        // よさそうな手を先に調べるので、逆の順に積む
        for (let c = children.length - 1; c >= 0; c--) {
            const { next, move } = children[c];
            const child = { state: next, parent: node, move };
            if (isWon(next)) return { status: 'solved', commands: pathCommands(child, draw), nodes };
            const key = keyOf(next, draw);
            if (seen.has(key)) continue;
            seen.add(key);
            stack.push(child);
        }
    }
    return { status: 'unsolvable', commands: [], nodes };
}

function pathCommands(node, draw) {
    const steps = [];
    for (let n = node; n.parent; n = n.parent) steps.push(n);
    steps.reverse();
    return steps.flatMap(step => toCommands(step.parent.state, step.move, draw));
}

/**
 * 解ける配置を探す（ジェネレーター）。base から決まる候補を順に調べ、1つ調べるたびに { index, seed, solved } を返す
 * 画面は、1つごとに描画へ戻りながら回す。上がれると分かった最初の候補で終わる
 * 決まらなかった配置（unknown）は選ばないので、選ばれるのは、上限までに手順が見つかる配置だけになる
 */
export function* solvableCandidates(base, draw, { maxNodes = SELECT_MAX_NODES, maxTries = SELECT_MAX_TRIES } = {}) {
    for (let index = 0; index < maxTries; index++) {
        const seed = mixSeed(base, index);
        const solved = solve(createGame({ seed, draw }), { maxNodes }).status === 'solved';
        yield { index, seed, solved };
        if (solved) return;
    }
}

// 解ける配置のシード（見つからなければ、最初の候補。まず起きない）
export function pickSolvableSeed(base, draw, options) {
    for (const candidate of solvableCandidates(base, draw, options)) if (candidate.solved) return candidate.seed;
    return mixSeed(base, 0);
}

/**
 * ソルバーが最初に調べる手（手順が決まらないときのおすすめに使う）。なければ null
 * 返り値は game.js の操作（めくる回数が要るときは、最初の「めくる」）
 */
export function firstChoice(game, { avoid = new Set() } = {}) {
    if (game.won) return null;
    const state = fromGame(game);
    const children = expand(state, game.draw, false);
    const child = children.find(({ next }) => !avoid.has(keyOf(next, game.draw))) ?? children[0];
    return child ? toCommands(state, child.move, game.draw)[0] : null;
}

// テストから中の関数を確かめられるようにする
export const _internals = { fromGame, reachable };
