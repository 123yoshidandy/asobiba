/**
 * バックギャモンのルールの中身（盤・動かし方・ベアオフ・勝ちの種類）。DOM に依存しない
 *
 * 盤は2人それぞれの向きで持つ。board[p][i] は、プレイヤー p から見たポイント i にある p の駒の数
 * - i = 1〜24：ポイント（p は 24 から 1 へ向かって進む。1〜6 がインナーボード）
 * - i = 25：バー
 * - i = 0：ベアオフした駒
 * p のポイント i は、相手から見るとポイント 25 - i になる
 *
 * ナルディ（nardi が true）：2人とも同じ向きに回る。p のポイント i は、相手から見ると半周ずれた番号（mirror）になる
 * - 全部の駒を頭（24）に積んで始める。相手の駒が1個でもあるポイントには入れない（打たないので、バーは使わない）
 * - 頭から出せるのは、1回の番で1個。その人の最初の番が 3・3、4・4、6・6 なら2個
 * - 相手の駒が1個も先にいないまま、6つ以上続けて塞ぐことはできない（1歩ごとに確かめる）
 *
 * エイシー・ドゥーシー（acey）：全部の駒を盤の外に持って始める。board[p][26] が、まだ入れていない駒の数（盤の長さが27）
 * - バーの駒と同じ入り方（相手のインナーボードへ）。ただし、バーと違って、残っていても盤の駒を動かせる
 * - 打たれた駒はバーへ。バーの駒は、ふつうと同じで先に入れる
 *
 * プラコト（盤に3つ目の配列 board[2] がある）：全部の駒を自分の 24（相手から見た 1）に積んで始め、向き合って進む。打たない
 * - 相手の駒が1個だけのポイントに入ると、その駒を押さえる。押さえられた駒は、上の駒がいなくなるまで動けない
 * - board[2][k]（k はプレイヤー0から見たポイント）：0 なら押さえなし、1 ならプレイヤー0の駒が、2 ならプレイヤー1の駒が押さえられている
 * - 自分の 24 に残った最後の駒（元の駒）を押さえられると、相手の 24 に駒がなければ2点の負け。両方が押さえられたら引き分け
 *
 * 1歩は [from, die]（どの駒を、どの目で動かすか）。ベアオフで目より大きく動かすときも、使った目で書く
 */

export const CHECKERS = 15;
export const BAR = 25;
export const RESERVE = 26;
export const OFF = 0;

// 最初の並べ方（自分から見て）：24 に2個、13 に5個、8 に3個、6 に5個
export const START = { 24: 2, 13: 5, 8: 3, 6: 5 };

// 短い対局：駒を8個に減らし、同じ4か所に2個ずつ並べる（両者とも同じ並び）
export const SHORT_CHECKERS = 8;
export const SHORT_START = { 24: 2, 13: 2, 8: 2, 6: 2 };

export const checkersOf = (short) => (short ? SHORT_CHECKERS : CHECKERS);
// single：1か所に全部を積んで始める（ナルディとプラコト）
export const startOf = (short, single = false) => (single ? { 24: checkersOf(short) } : short ? SHORT_START : START);

// p のポイント i（1〜24）が、相手から見て何番か
export const mirror = (i, nardi = false) => (nardi ? (i + 11) % 24 + 1 : 25 - i);

// プレイヤー p のポイント i の、board[2] の添え字
export const pinKey = (p, i) => (p === 0 ? i : 25 - i);
// p の駒がポイント i で押さえられているか
export const isPinned = (board, p, i) => board.length > 2 && i >= 1 && i <= 24 && board[2][pinKey(p, i)] === p + 1;
// p の元の駒（24 に残った最後の駒）が押さえられているか
export const motherPinned = (board, p) => isPinned(board, p, 24);

// プラコトの元の駒による決着：勝った席・'draw'（両方）・null（まだ）
export function motherResult(board) {
    if (board.length <= 2) return null;
    const pinned = [motherPinned(board, 0), motherPinned(board, 1)];
    if (pinned[0] && pinned[1]) return 'draw';
    // 相手の 24 に駒が残っている間は、相手の元の駒もまだ危ないので続ける
    for (const p of [0, 1]) if (pinned[p] && board[1 - p][24] === 0) return 1 - p;
    return null;
}

// ナルディの決まり。headFloor は、この番に頭へ残さないといけない駒の数（通った歩をなぞるだけなら -1）
export const NARDI = { headFloor: -1 };
export function turnRule(start, p, dice) {
    const head = start[p][24];
    const all = head === start[p].reduce((sum, n) => sum + n, 0);
    const two = all && dice[0] === dice[1] && [3, 4, 6].includes(dice[0]);
    return { headFloor: head - (two ? 2 : 1) };
}

// from の駒が to へ進むと、相手の駒が先にいないまま6つ以上続くか
function traps(board, p, from, to) {
    const me = board[p];
    if (me[to] > 0) return false;
    const has = (i) => i === to || me[i] - (i === from ? 1 : 0) > 0;
    let low = to;
    let high = to;
    while (low > 1 && has(low - 1)) low--;
    while (high < 24 && has(high + 1)) high++;
    if (high - low + 1 < 6) return false;
    let first = 25;
    for (let i = low; i <= high; i++) first = Math.min(first, mirror(i, true));
    // 相手は数の小さい方へ進む。塞いだ所より先（ベアオフを含む）に1個でもいればよい
    for (let j = 0; j < first; j++) if (board[1 - p][j] > 0) return false;
    return true;
}

export function createBoard(layout = START, pins = false) {
    const side = () => {
        const a = new Array(layout[RESERVE] ? RESERVE + 1 : BAR + 1).fill(0);
        for (const [point, n] of Object.entries(layout)) a[Number(point)] = n;
        return a;
    };
    return pins ? [side(), side(), new Array(BAR + 1).fill(0)] : [side(), side()];
}

// エイシー・ドゥーシーの始め（全部が盤の外）
export const aceyStart = (short) => ({ [RESERVE]: checkersOf(short) });

export const cloneBoard = (board) => board.map(part => part.slice());
export const boardKey = (board) => board.map(part => part.join(',')).join('|');

// 全部の駒がインナーボード（1〜6）かベアオフ済み
export function allHome(side) {
    for (let i = 7; i < side.length; i++) if (side[i] > 0) return false;
    return true;
}

// p の駒を from から die の目で動かした先（ベアオフは 0）。動かせなければ -1
// rule：ナルディの決まり（NARDI か turnRule）。バックギャモンは null
export function target(board, p, from, die, rule = null) {
    const me = board[p];
    const opp = board[1 - p];
    if (!(from >= 1 && from < me.length) || !(die >= 1 && die <= 6) || me[from] === 0) return -1;
    // バーに駒があれば、先に入れる
    if (me[BAR] > 0 && from !== BAR) return -1;
    if (isPinned(board, p, from)) return -1;
    // まだ入れていない駒は、バーと同じ所から入る
    const to = (from === RESERVE ? BAR : from) - die;
    if (rule && from === 24 && me[24] <= rule.headFloor) return -1;
    if (to >= 1) {
        if (!rule && board.length > 2) {
            // プラコト：空き・自分がすでに押さえている所・押さえのない1個の所に入れる
            const other = opp[25 - to];
            const pin = board[2][pinKey(p, to)];
            return !other || pin === 2 - p || (!pin && other === 1) ? to : -1;
        }
        if (!rule) return opp[25 - to] >= 2 ? -1 : to;
        return opp[mirror(to, true)] > 0 || traps(board, p, from, to) ? -1 : to;
    }
    if (!allHome(me)) return -1;
    if (to === 0) return OFF;
    // 目より大きく動かしてベアオフできるのは、それより高いポイントに駒がないとき
    for (let i = from + 1; i <= 6; i++) if (me[i] > 0) return -1;
    return OFF;
}

// 1歩を動かした新しい盤。hit は相手のブロットを打ったか
export function applyStep(board, p, from, die, rule = null) {
    const to = target(board, p, from, die, rule);
    if (to < 0) throw new Error('動かせない駒です');
    const next = cloneBoard(board);
    const me = next[p];
    const opp = next[1 - p];
    me[from]--;
    let hit = false;
    let pin = false;
    const pins = next[2];
    // 上の駒がいなくなったら、押さえた相手の駒は動けるようになる
    if (pins && me[from] === 0 && pins[pinKey(p, from)] === 2 - p) pins[pinKey(p, from)] = 0;
    if (to === OFF) {
        me[OFF]++;
    } else if (pins) {
        if (opp[25 - to] === 1 && !pins[pinKey(p, to)]) {
            pins[pinKey(p, to)] = 2 - p;
            pin = true;
        }
        me[to]++;
    } else {
        if (!rule && opp[25 - to] === 1) {
            opp[25 - to] = 0;
            opp[BAR]++;
            hit = true;
        }
        me[to]++;
    }
    return { board: next, to, hit, ...(pin ? { pin } : {}) };
}

// 振った目から、使う目の並び（ゾロ目は4回）
export const diceList = (dice) => dice[0] === dice[1] ? [dice[0], dice[0], dice[0], dice[0]] : [dice[0], dice[1]];

// 残りの目のうち、同じ目は1回だけ試す
const distinct = (list) => [...new Set(list)];

const without = (list, die) => {
    const i = list.indexOf(die);
    return list.slice(0, i).concat(list.slice(i + 1));
};

// その目の並びで行ける手を、最後まで調べる（ゾロ目は動かす元を高い順に限って、同じ並びの重複を減らす）
// seen（ナルディ）：歩の順で通る・通らないが変わるので順は絞らず、調べた盤は飛ばす
function explore(board, p, remaining, steps, maxFrom, out, rule, seen) {
    let moved = false;
    const acey = board[p].length > RESERVE; // バーより後ろの駒があるので、順は絞らず、調べた盤を飛ばす
    const doubles = !rule && !acey && board.length === 2 && remaining.length > 1 && remaining.every(d => d === remaining[0]);
    for (const die of distinct(remaining)) {
        const rest = without(remaining, die);
        for (let from = Math.min(board[p].length - 1, maxFrom); from >= 1; from--) {
            if (target(board, p, from, die, rule) < 0) continue;
            moved = true;
            const { board: next } = applyStep(board, p, from, die, rule);
            if (seen) {
                const key = `${boardKey(next)}:${rest.join('')}`;
                if (seen.has(key)) continue;
                seen.add(key);
            }
            explore(next, p, rest, [...steps, [from, die]], doubles ? from : RESERVE, out, rule, seen);
        }
    }
    if (!moved) out.push({ steps, board });
}

/**
 * 通る手（その番に動かす全部の歩）の一覧。行き着く盤が同じ手は1つにまとめる
 * - 使える目はできるだけ多く使う（両方使えるなら両方、ゾロ目は4回まで）
 * - 片方しか使えず、どちらでも使えるときは、大きい目を使う
 * 返り値：{ max（使う目の数）, plays: [{ steps, board, key }], keys: 行き着く盤の Set }
 */
export function legalPlays(board, p, dice, nardi = false) {
    const list = diceList(dice);
    const out = [];
    const rule = nardi ? turnRule(board, p, dice) : null;
    // ゾロ目でなければ、目を使う順で結果が変わるので、explore が両方の順を調べる
    explore(board, p, list, [], RESERVE, out, rule, rule || board[p].length > RESERVE || board.length > 2 ? new Set() : null);
    const max = out.reduce((best, x) => Math.max(best, x.steps.length), 0);
    let plays = out.filter(x => x.steps.length === max);
    if (max === 1 && dice[0] !== dice[1]) {
        const high = Math.max(dice[0], dice[1]);
        if (plays.some(x => x.steps[0][1] === high)) plays = plays.filter(x => x.steps[0][1] === high);
    }
    const seen = new Map();
    for (const x of plays) {
        const key = boardKey(x.board);
        if (!seen.has(key)) seen.set(key, { steps: x.steps, board: x.board, key });
    }
    const unique = max === 0 ? [] : [...seen.values()];
    return { max, plays: unique, keys: new Set(unique.map(x => x.key)), rule };
}

// 途中まで動かした盤から、まだ通る手に行き着けるか（needed 歩を残りの目で動かして、keys のどれかになる）
function canFinish(board, p, remaining, needed, keys, rule) {
    if (needed === 0) return keys.has(boardKey(board));
    for (const die of distinct(remaining)) {
        const rest = without(remaining, die);
        for (let from = board[p].length - 1; from >= 1; from--) {
            if (target(board, p, from, die, rule) < 0) continue;
            if (canFinish(applyStep(board, p, from, die, rule).board, p, rest, needed - 1, keys, rule)) return true;
        }
    }
    return false;
}

/**
 * 番の途中で、次に動かせる1歩の一覧（画面で、駒を押したときに光らせる先）
 * start: 番の初めの盤、dice: 振った目、steps: ここまでに動かした歩
 * 返り値：[{ from, die, to }]。通る手に行き着けない歩は入れない
 */
export function nextSteps(start, p, dice, steps, legal = legalPlays(start, p, dice)) {
    const rule = legal.rule ?? null;
    const played = playSteps(start, p, dice, steps, !!rule);
    if (!played) return [];
    const needed = legal.max - steps.length;
    if (needed <= 0) return [];
    const result = [];
    for (const die of distinct(played.remaining)) {
        const rest = without(played.remaining, die);
        for (let from = played.board[p].length - 1; from >= 1; from--) {
            const to = target(played.board, p, from, die, rule);
            if (to < 0) continue;
            if (canFinish(applyStep(played.board, p, from, die, rule).board, p, rest, needed - 1, legal.keys, rule)) result.push({ from, die, to });
        }
    }
    return result;
}

// 歩を順に動かす。通らない歩があれば null。返り値：{ board, remaining（残りの目）, moves: [{ from, to, die, hit }] }
export function playSteps(start, p, dice, steps, nardi = false) {
    const rule = nardi ? turnRule(start, p, dice) : null;
    let board = start;
    let remaining = diceList(dice);
    const moves = [];
    for (const step of steps) {
        if (!Array.isArray(step) || step.length !== 2) return null;
        const [from, die] = step;
        if (!Number.isInteger(from) || !Number.isInteger(die) || !remaining.includes(die)) return null;
        if (target(board, p, from, die, rule) < 0) return null;
        const r = applyStep(board, p, from, die, rule);
        moves.push({ from, to: r.to, die, hit: r.hit, ...(r.pin ? { pin: true } : {}) });
        board = r.board;
        remaining = without(remaining, die);
    }
    return { board, remaining, moves };
}

// その歩の並びが、ルールどおりの1番分の手か（目を使い切る数と、行き着く盤で確かめる）
export function checkPlay(start, p, dice, steps, legal = legalPlays(start, p, dice)) {
    if (!Array.isArray(steps) || steps.length !== legal.max || legal.max === 0) return null;
    const played = playSteps(start, p, dice, steps, !!legal.rule);
    if (!played || !legal.keys.has(boardKey(played.board))) return null;
    return played;
}

// ピップ数（全部をベアオフするのに要る目の合計。バーは 25）
export function pipCount(side) {
    let sum = 0;
    for (let i = 1; i < side.length; i++) sum += Math.min(i, BAR) * side[i];
    return sum;
}

// 勝ちの種類：1 シングル、2 ギャモン（負けた側が1個もベアオフしていない）、3 バックギャモン（さらに、バーか勝った側のインナーボードに駒がある）
export function winKind(board, winner, nardi = false) {
    const loser = board[1 - winner];
    if (loser[OFF] > 0) return 1;
    if (nardi || board.length > 2) return 2;   // ナルディとプラコトは2点まで
    if (loser[BAR] > 0) return 3;
    for (let i = 19; i <= 24; i++) if (loser[i] > 0) return 3;
    return 2;
}

// 互いの駒がまだすれ違うか（すれ違わなければ、ただの競走）
export function hasContact(board, nardi = false) {
    // ナルディ：どちらかの駒の先に、相手の駒がまだいれば、塞がれうる
    if (nardi) {
        return [0, 1].some(p => {
            let rear = 24;
            while (rear > 0 && !board[p][rear]) rear--;
            return board[1 - p].some((n, j) => n > 0 && j >= 1 && j <= 24 && mirror(j, true) < rear);
        });
    }
    if (board.length > 2 && board[2].some(Boolean)) return true;
    const back = (side) => {
        for (let i = side.length - 1; i >= 1; i--) if (side[i] > 0) return Math.min(i, BAR);
        return 0;
    };
    return back(board[0]) + back(board[1]) > 25;
}

export const KIND_NAMES = { 1: 'シングル', 2: 'ギャモン', 3: 'バックギャモン', mother: '元の駒を押さえた', draw: '引き分け' };
