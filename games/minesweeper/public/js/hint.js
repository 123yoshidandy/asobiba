/**
 * ヒント（確実に決まるマス）。DOM に触れない
 *
 * suggest(game) → {
 *   kind:  'first'（まだ1つも開けていない）| 'wrongFlag'（旗を立てたマスが、確実に安全）
 *          | 'safe'（確実に安全なマス）| 'mine'（確実に地雷のマス）| 'luck'（確実に決まるマスがない）| 'none'（遊びが終わっている）,
 *   cell:  マスの番号（safe・mine・wrongFlag のとき。なければ null）,
 *   from:  根拠になった数字のマス（分からなければ null。2つ以上あるときは、その1つ目）,
 *   basis: 根拠になった数字のマスの一覧（地雷の残りの数も要るときは空）,
 *   rule:  使った手（solver.js の rule）,
 *   value: そのマスの地雷の数（mine・wrongFlag のとき。multi でなければ 1、wrongFlag で安全なら 0）
 * }
 * 旗や印は見ない。見えている数字だけから決める
 * 決まるマスの中では、根拠の数字が少ないものを先にすすめる
 */

import { deduce, viewOf } from './solver.js';
import { cellRow, cellCol, neighborsOf, flagValue, isFlag, MULTI_MAX, frontier } from './game.js';

export const HINT_MAX_NODES = 20000;

const RULE_ORDER = { basic: 0, subset: 1, enum: 2, count: 3 };
const byRule = ([a, x], [b, y]) => (RULE_ORDER[x.rule] - RULE_ORDER[y.rule]) || (a - b);

// ---------- 根拠の数字 ----------

const EXPLAIN_NODES = 4000; // 根拠を1回確かめる手数の上限（超えたら、その数字の組では決まらないものとする）
const EXPLAIN_TRIES = 12;   // 根拠の少ないマスを探すために調べる候補の数

// 数字 numbers のまわりの閉じたマスだけを見て、cell の地雷の数が target に決まるか
function forced(game, numbers, cell, target) {
    const nb = neighborsOf(game.cols, game.rows, game.torus, game.hex);
    const max = game.multi ? MULTI_MAX : 1;
    const all = Array.from({ length: max + 1 }, (_, v) => v);
    // うそつきは、数字の +1 か -1 のどちらか
    const cons = numbers.map(i => ({ needs: game.liar ? [game.numbers[i] - 1, game.numbers[i] + 1] : [game.numbers[i]], cells: nb[i].filter(j => !game.opened[j]) }));
    const cells = [...new Set(cons.flatMap(con => con.cells))];
    if (!cells.includes(cell)) return false;
    const of = new Map(cells.map(j => [j, cons.filter(con => con.cells.includes(j))]));
    for (const con of cons) {
        con.mines = 0;
        con.free = con.cells.length;
    }
    let nodes = 0;
    const put = (j, value, sign) => of.get(j).forEach(con => {
        con.mines += sign * value;
        con.free -= sign;
    });
    const fits = (j) => of.get(j).every(con => con.needs.some(need => con.mines <= need && con.mines + max * con.free >= need));
    const order = [cell, ...cells.filter(j => j !== cell)];
    // 反対の値を置いて、全部の数字に合う置き方が1つでもあれば、決まらない
    const found = (k) => {
        if (k === order.length) return true;
        if (++nodes > EXPLAIN_NODES) return true;
        const j = order[k];
        for (const value of k === 0 ? all.filter(v => v !== target) : all) {
            put(j, value, 1);
            const ok = fits(j) && found(k + 1);
            put(j, value, -1);
            if (ok) return true;
        }
        return false;
    };
    return !found(0);
}

// cell が決まるのに要る数字を、近いほうから足して、要らないものを外す（地雷の残りの数も要るなら空）
function basisOf(game, cell, target, flags) {
    const nb = neighborsOf(game.cols, game.rows, game.torus, game.hex);
    const numbersAround = (j) => nb[j].filter(i => game.opened[i]);
    // 正しいと分かる旗だけで地雷が足りる数字があれば、それ1つで安全と分かる
    const counted = (i) => nb[i].reduce((sum, j) => sum + (flags.has(j) ? flagValue(game.marks[j]) : 0), 0);
    const full = target || game.liar ? undefined : numbersAround(cell).find(i => counted(i) === game.numbers[i]);
    if (full !== undefined) return [full];
    const list = [];
    const seen = new Set();
    let layer = numbersAround(cell);
    while (layer.length) {
        layer.forEach(i => seen.add(i));
        list.push(...layer);
        if (forced(game, list, cell, target)) break;
        layer = [...new Set(layer.flatMap(i => nb[i].filter(j => !game.opened[j]).flatMap(numbersAround)))].filter(i => !seen.has(i));
    }
    if (!layer.length) return [];
    let needed = list;
    for (let k = list.length - 1; k >= 0; k--) {
        const without = needed.filter(i => i !== list[k]);
        if (without.length < needed.length && forced(game, without, cell, target)) needed = without;
    }
    return needed;
}

export function suggest(game, { maxNodes = HINT_MAX_NODES } = {}) {
    if (game.status === 'won' || game.status === 'lost') return { kind: 'none', cell: null, from: null, rule: null };
    if (game.status === 'ready') return { kind: 'first', cell: null, from: null, rule: null };
    const { safe, mines } = deduce(viewOf(game), { maxNodes });
    // 旗のうち、地雷と確かめられるもの
    const flags = new Set([...mines].filter(([i, r]) => flagValue(game.marks[i]) === r.value).map(([i]) => i));
    const pick = (kind, entries) => {
        let best = null;
        for (const [cell, reason] of entries.sort(byRule).slice(0, EXPLAIN_TRIES)) {
            const value = reason.value ?? 0;
            const basis = basisOf(game, cell, value, flags);
            const size = basis.length || Infinity;
            if (!best || size < best.size) best = { size, hint: { kind, cell, from: basis[0] ?? null, basis, rule: reason.rule, value } };
            if (size === 1) break;
        }
        return best.hint;
    };
    // 安全なマスの旗と、個数のちがう旗
    const wrong = [...safe, ...[...mines].filter(([i]) => isFlag(game.marks[i]) && !flags.has(i))].filter(([i]) => isFlag(game.marks[i]));
    if (wrong.length) return pick('wrongFlag', wrong);
    // 道をたどる盤は、今開けられるマスをすすめる
    const next = game.path ? frontier(game) : null;
    const open = [...safe].filter(([i]) => !next || next.has(i));
    if (open.length) return pick('safe', open);
    const unflagged = [...mines].filter(([i]) => !isFlag(game.marks[i]));
    if (unflagged.length) return pick('mine', unflagged);
    return { kind: 'luck', cell: null, from: null, rule: null };
}

// マスの呼び名（'3行目の5列目'）。flip は、盤を縦横入れ替えて描いているとき
export const cellName = (game, i, flip = false) => {
    const [row, col] = [cellRow(game, i), cellCol(game, i)];
    return flip ? `${col + 1}行${row + 1}列` : `${row + 1}行${col + 1}列`;
};

// 根拠の文。数字のマスは、盤で点線の枠が付く
function reasonText(game, hint, flip) {
    const basis = hint.basis ?? [];
    const mine = hint.kind === 'mine' || hint.value > 0;
    const result = !mine ? '地雷ではありません' : game.multi ? `地雷が${hint.value}個です` : '地雷です';
    const name = cellName(game, hint.cell, flip);
    const number = (i) => `${cellName(game, i, flip)}の ${game.numbers[i]}`;
    if (!basis.length) return `${name}は、${result}（地雷の残りの数と合わせて分かります）`;
    if (game.liar) {
        const read = basis.length === 1 ? `${number(basis[0])}（本当は ${game.numbers[basis[0]] - 1} か ${game.numbers[basis[0]] + 1}）` : `点線の${basis.length}個の数字（どれも+1か-1ずれている）`;
        return `${name}は、${result}（${read}を、どう読んでも同じです）`;
    }
    if (basis.length === 1) {
        if (mine && game.multi) return `${name}は、${result}（${number(basis[0])} から決まります）`;
        if (mine) return `${name}は、${result}（${number(basis[0])} のまわりの閉じたマスは、全部地雷です）`;
        return `${name}は、${result}（${number(basis[0])} の地雷は、旗の分で足りています）`;
    }
    // 2つの数字の説明は、1マス1個の地雷が前提（複数のときは、下の文）
    if (basis.length === 2 && !game.multi) {
        const nb = neighborsOf(game.cols, game.rows, game.torus, game.hex);
        const closed = (i) => nb[i].filter(j => !game.opened[j]);
        const [small, large] = [...basis].sort((x, y) => closed(x).length - closed(y).length);
        const inside = closed(small).every(j => closed(large).includes(j));
        if (inside && !closed(small).includes(hint.cell)) {
            const rest = game.numbers[large] - game.numbers[small];
            if (rest === 0 && closed(small).length === game.numbers[small]) {
                return `${number(small)} のまわりの閉じたマスは全部地雷で、${number(large)} の地雷はそれで足ります。だから${name}は${result}`;
            }
            return `${number(small)} の地雷は、どれも ${number(large)} のまわりにも入ります。残りのマスの地雷は ${rest}個なので、${name}は${result}`;
        }
        return `${number(basis[0])} と ${number(basis[1])} を合わせると、どう置いても${name}は${result}`;
    }
    if (basis.length === 2) return `${number(basis[0])} と ${number(basis[1])} を合わせると、どう置いても${name}は${result}`;
    return `点線の${basis.length}個の数字を合わせると、どう置いても${name}は${result}`;
}

// ヒントを短い文にする
export function hintText(game, hint, { flip = false } = {}) {
    switch (hint.kind) {
        case 'first': return '最初のマスを開けてみましょう。最初の1手は、地雷を踏みません';
        case 'safe':
        case 'mine': return reasonText(game, hint, flip);
        case 'wrongFlag': return `旗がまちがっています。${reasonText(game, hint, flip)}`;
        case 'luck': return '運に頼る場面です。確実に決まるマスはありません';
        default: return '';
    }
}

// 操作を短い文にする（履歴用。game は、操作を打つ前の局面）
export function commandText(game, command, { flip = false } = {}) {
    const name = cellName(game, command.i, flip);
    if (command.type === 'open') return `${name}を開く`;
    if (command.type === 'chord') return `${name}のまわりを開く`;
    return [`${name}の印を外す`, `${name}に旗を立てる`, `${name}にはてなを付ける`, `${name}の旗を2にする`, `${name}の旗を3にする`][command.mark];
}
