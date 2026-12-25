/**
 * ニムの計算（DOM に依存しない）：ニム和・合法手・勝てる手
 *
 * - 山の数（石の数の列）を piles、規則を { misere, limit, odd, parity } で渡す。limit は1回に取れる数の上限（0 は上限なし）
 * - 奇数で勝ち（odd）：全部なくなったとき、取った数の合計が奇数の人の勝ち（石の総数は奇数）。parity は手番の人が取った数の偶奇
 *   局面（山と parity）を全部数えて決める。相手の偶奇は、取られた数（総数 − 残り）から分かる
 * - ふつうのニム（最後の石を取った人が勝ち）：山ごとの値（上限なしなら石の数、上限 L なら n mod (L+1)）の XOR＝ニム和が 0 でない局面が、手番の人の勝ち
 * - ミゼア（最後の石を取った人が負け）：全部の山が1以下になる前後で変わるので、局面を全部数えて決める
 *   （山は最大5つ・各9個までなので、並びを問わない局面は 2002 通りしかない）
 * - 石が1つもない局面は、直前の人が最後の石を取ったあと。ふつうは手番の人の負け、ミゼアは手番の人の勝ち
 */

// 山 n の値（上限があるときは、上限つきニムの値 n mod (L+1)）
export const nimValue = (n, limit = 0) => (limit > 0 ? n % (limit + 1) : n);

// ニム和（山ごとの値の XOR）
export const nimSum = (piles, limit = 0) => piles.reduce((x, n) => x ^ nimValue(n, limit), 0);

export const totalStones = (piles) => piles.reduce((s, n) => s + n, 0);

// 取れる数の上限（その山の石の数と、1回に取れる数の上限の小さいほう）
export const maxTake = (n, limit = 0) => (limit > 0 ? Math.min(n, limit) : n);

// 合法手：{ pile, count } の全部。both（ワイソフ）は、2つの山から同じ数を取る手（pile が BOTH）も
export function legalMoves(piles, limit = 0, both = false) {
    const moves = [];
    piles.forEach((n, pile) => {
        for (let count = 1; count <= maxTake(n, limit); count++) moves.push({ pile, count });
    });
    if (both) {
        for (let count = 1; count <= Math.min(...piles); count++) moves.push({ pile: BOTH, count });
    }
    return moves;
}

// 手を打ったあとの山
export const applyMove = (piles, { pile, count }) => piles.map((n, i) => (i === pile || pile === BOTH ? n - count : n));

// ---- ワイソフのゲーム（2山）----

export const BOTH = -1;

// n の平方根の整数部分（整数だけで求める）
export function isqrt(n) {
    let x = n;
    let y = Math.floor((x + 1) / 2);
    while (y < x) {
        x = y;
        y = Math.floor((x + Math.floor(n / x)) / 2);
    }
    return x;
}

// 差が k の負けの形 [a, a + k]。a = floor(kφ) = floor((k + √5k²) / 2)
export function coldPair(k) {
    const a = Math.floor((k + isqrt(5 * k * k)) / 2);
    return [a, a + k];
}

// 手番の人が、相手の最善には勝てない形
export function isCold(piles) {
    const [small, large] = [...piles].sort((a, b) => a - b);
    return coldPair(large - small)[0] === small;
}

// ---- 全部数える（ミゼアと、テストでのふつうのニムの照らし合わせ）----

const memo = new Map();

// 手番の人が勝てるか（全部数える）。misere：最後の石を取った人が負け
export function solveExact(piles, { misere = false, limit = 0 } = {}) {
    const sorted = [...piles].sort((a, b) => b - a);
    const key = `${misere ? 'm' : 'n'}${limit}:${sorted.join(',')}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let win;
    if (totalStones(sorted) === 0) {
        win = misere; // 直前の人が最後の石を取った
    } else {
        win = false;
        for (const move of legalMoves(sorted, limit)) {
            if (!solveExact(applyMove(sorted, move), { misere, limit })) {
                win = true;
                break;
            }
        }
    }
    memo.set(key, win);
    return win;
}

// 奇数で勝ちの、相手の番の偶奇。piles は手を打つ前の山。石の総数は奇数なので、取られた数の偶奇は 1 − 残り
export const otherParity = (piles, parity) => (((1 - totalStones(piles) - parity) % 2) + 2) % 2;

// 奇数で勝ち：手番の人が勝てるか
export function solveOdd(piles, parity, limit = 0) {
    const sorted = [...piles].sort((a, b) => b - a);
    const key = `o${limit}:${parity}:${sorted.join(',')}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    let win = false;
    if (totalStones(sorted) === 0) {
        win = parity === 1;
    } else {
        const next = otherParity(sorted, parity);
        win = legalMoves(sorted, limit).some(move => !solveOdd(applyMove(sorted, move), next, limit));
    }
    memo.set(key, win);
    return win;
}

// 手番の人が、最善に打てば勝てる局面か
export function isWinning(piles, rules = {}) {
    const { misere = false, limit = 0 } = rules;
    if (rules.kayles) return kaylesSum(piles) !== 0;
    if (rules.wythoff) return !isCold(piles);
    if (rules.odd) return solveOdd(piles, rules.parity ?? 0, limit);
    return misere ? solveExact(piles, { misere, limit }) : nimSum(piles, limit) !== 0;
}

// 勝てる手（打ったあと、相手が負けの局面になる手）の全部
export function winningMoves(piles, rules = {}) {
    // 奇数で勝ちは、打ったあとの局面を相手の偶奇で見る
    const after = rules.odd ? { ...rules, parity: otherParity(piles, rules.parity ?? 0) } : rules;
    if (rules.kayles) return kaylesMoves(piles).filter(move => !isWinning(kaylesApply(piles, move), rules));
    return legalMoves(piles, rules.limit ?? 0, rules.wythoff).filter(move => !isWinning(applyMove(piles, move), after));
}

// 負け局面で打つ手：相手が間違えやすいように、いちばん大きい山から1つだけ取る
export function stallingMove(piles) {
    let pile = 0;
    piles.forEach((n, i) => { if (n > piles[pile]) pile = i; });
    return { pile, count: 1 };
}

// ---- ケイレス（1列のピン）----
// pins は左から順の 1（立っている）と 0（倒れた）。手は { pile: 左はしの位置, count: 1 か 2（隣り合う本数） }

export function kaylesMoves(pins) {
    const moves = [];
    for (let count = 1; count <= 2; count++) {
        for (let pile = 0; pile + count <= pins.length; pile++) {
            if (pins.slice(pile, pile + count).every(Boolean)) moves.push({ pile, count });
        }
    }
    return moves;
}

export const kaylesApply = (pins, { pile, count }) => pins.map((v, i) => (i >= pile && i < pile + count ? 0 : v));

// 続いて立っているピンの本数の列（左から）
export function segmentsOf(pins) {
    const list = [];
    let run = 0;
    for (const v of [...pins, 0]) {
        if (v) run++;
        else if (run > 0) { list.push(run); run = 0; }
    }
    return list;
}

const grundy = [0];

// n 本続きのグランディ数（1本か2本を抜くと、左右の2つの並びに分かれる）
export function kaylesValue(n) {
    for (let m = grundy.length; m <= n; m++) {
        const seen = new Set();
        for (let k = 1; k <= 2 && k <= m; k++) {
            for (let a = 0; a <= m - k; a++) seen.add(grundy[a] ^ grundy[m - k - a]);
        }
        let g = 0;
        while (seen.has(g)) g++;
        grundy.push(g);
    }
    return grundy[n];
}

export const kaylesSum = (pins) => segmentsOf(pins).reduce((x, n) => x ^ kaylesValue(n), 0);

// 負けの形で打つ手：いちばん長い並びの左はしを1本だけ倒す
export function kaylesStalling(pins) {
    let best = null;
    let run = 0;
    pins.forEach((v, i) => {
        run = v ? run + 1 : 0;
        if (v && (!best || run > best.run)) best = { run, pile: i - run + 1 };
    });
    return { pile: best.pile, count: 1 };
}
