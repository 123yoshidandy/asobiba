/**
 * マンカラ（カラハ方式）のルール：盤は14マスの配列と、そこへ種をまく・取る計算だけ（DOM に依存しない）
 *
 * 盤の番号（反時計回りに進む）
 *   席0：穴 0〜5、ストア 6　　席1：穴 7〜12、ストア 13
 *   画面では、自分の穴を下の段に左から右へ（0〜5）、ストアを右端に置く。相手の穴は上の段に右から左へ（7〜12）、ストアは左端
 *   穴 i の向かいの穴は 12 - i
 *
 * ルールは3つ。'kalah'（カラハ。はじめ）、'congkak'（コンカク。まいた先に石があれば拾って続ける）と 'oware'（オワリ。ストアには蒔かず、相手側で2個か3個になったら取る）。
 * オワリでは、ストアは取った種の置き場にだけ使う
 *
 * 穴の数（4・6・8）と最初の石の数（3・4・5）は選べる。盤の長さは 穴の数×2＋2 なので、穴の数は盤から分かる
 */

export const PITS = 6;
export const SEEDS = 4;
export const TOTAL = PITS * 2 * SEEDS;
export const SIZE = 14;
export const VARIANTS = ['kalah', 'oware', 'congkak'];
export const VARIANT_LABELS = { kalah: 'カラハ', oware: 'オワリ', congkak: 'コンカク' };
export const PIT_CHOICES = [4, 6, 7, 8];
export const SEED_CHOICES = [3, 4, 5, 7];
// コンカク：1手で入れる種がここまで来たら、拾い直さずに手を終える（終わらない手を止める）
export const RELAY_LIMIT = 400;
export const pitsIn = (board) => (board.length - 2) / 2;

export const storeOf = (seat, pits = PITS) => seat * (pits + 1) + pits;
export const pitsOf = (seat, pits = PITS) => Array.from({ length: pits }, (_, k) => seat * (pits + 1) + k);
export const sideOf = (index, pits = PITS) => (index < pits + 1 ? 0 : 1);
export const isStore = (index, pits = PITS) => index === pits || index === pits * 2 + 1;
export const oppositeOf = (index, pits = PITS) => pits * 2 - index;

export const initialBoard = (pits = PITS, seeds = SEEDS) => {
    const board = new Array(pits * 2 + 2).fill(seeds);
    board[pits] = 0;
    board[pits * 2 + 1] = 0;
    return board;
};

// 席が選べる穴（種が入っているもの）
// オワリで相手の側が空のときは、相手に種が渡る手だけ（1つもなければ [] で、そこで終わり）
export const legalMoves = (board, seat, variant = 'kalah') => {
    const pits = pitsIn(board);
    const list = pitsOf(seat, pits).filter(i => board[i] > 0);
    if (variant !== 'oware' || sideSeeds(board, 1 - seat) > 0) return list;
    return list.filter(i => board[i] >= pits - i % (pits + 1));
};

export const sideSeeds = (board, seat) => pitsOf(seat, pitsIn(board)).reduce((sum, i) => sum + board[i], 0);

// 穴の名前（持ち主から見て左から 1〜6）
export const pitName = (index, pits = PITS) => `${index % (pits + 1) + 1}番`;

/**
 * 席 seat が穴 pit から種を取って1つずつ蒔く（variant が 'oware' なら applyOware）
 * - 反時計回りに、次の穴へ1つずつ。相手のストアには入れない。13個以上なら、元の穴にも入れて回り続ける
 * - 最後の1つが自分のストアなら、続けてもう一度（extra）
 * - 最後の1つが自分の空の穴（元の穴を含む）で、向かいの穴に種があれば、向かいの全部と最後の1つを自分のストアへ（captured）
 * - どちらかの側の穴が全部空になったら終わり。残りの種は、その側の持ち主のストアへ入る（swept）
 * 返り値の board は新しい配列。path は種を入れた穴の順
 */
export function applyMove(board, seat, pit, variant = 'kalah') {
    if (variant === 'oware') return applyOware(board, seat, pit);
    const relay = variant === 'congkak';
    const next = [...board];
    const pits = pitsIn(board);
    const mine = storeOf(seat, pits);
    const theirs = storeOf(1 - seat, pits);
    let hand = next[pit];
    next[pit] = 0;
    const path = [];
    const picks = [];        // コンカク：拾い直した所 { after（それまでに入れた数）, pit, count }
    const seen = new Set();  // 拾う直前の盤と穴。同じなら、ずっと繰り返す
    let at = pit;
    for (;;) {
        while (hand > 0) {
            at = (at + 1) % board.length;
            if (at === theirs) continue;
            next[at]++;
            path.push(at);
            hand--;
        }
        if (!relay || at === mine || next[at] < 2 || path.length >= RELAY_LIMIT) break;
        const key = `${next.join()}:${at}`;
        if (seen.has(key)) break;
        seen.add(key);
        hand = next[at];
        next[at] = 0;
        picks.push({ after: path.length, pit: at, count: hand });
    }
    let captured = null;
    if (sideOf(at, pits) === seat && !isStore(at, pits) && next[at] === 1 && next[oppositeOf(at, pits)] > 0) {
        const from = oppositeOf(at, pits);
        const count = next[from];
        next[mine] += count + 1;
        next[from] = 0;
        next[at] = 0;
        captured = { pit: at, from, count: count + 1 };
    }
    const lastIsStore = at === mine;
    let swept = null;
    const empty = [0, 1].filter(s => sideSeeds(next, s) === 0);
    const over = empty.length > 0;
    if (over) {
        const rest = [0, 1].map(s => sideSeeds(next, s));
        [0, 1].forEach(s => {
            if (rest[s] > 0) {
                next[storeOf(s, pits)] += rest[s];
                pitsOf(s, pits).forEach(i => { next[i] = 0; });
                swept = { seat: s, count: rest[s] };
            }
        });
    }
    return { board: next, path, captured, extra: lastIsStore && !over, over, swept, ...(relay ? { picks } : {}) };
}

/**
 * オワリ
 * - ストアと、元の穴（12個以上で1周したとき）は飛ばして蒔く
 * - 最後の1つで相手の穴が2個か3個になったら取り、手前の相手の穴も2個か3個なら続けて取る
 * - 相手の種をすべて取ってしまう手は、蒔くだけで何も取らない
 * - 取った種が半分を超えたら終わり。次の人に指せる手がなければ、残りの種をそれぞれの側の持ち主が取って終わり
 * swept は { seat, count }（両側に残っていたら more にもう1人分）
 */
function applyOware(board, seat, pit) {
    const next = [...board];
    const pits = pitsIn(board);
    let hand = next[pit];
    next[pit] = 0;
    const path = [];
    let at = pit;
    while (hand > 0) {
        at = (at + 1) % board.length;
        if (isStore(at, pits) || at === pit) continue;
        next[at]++;
        path.push(at);
        hand--;
    }
    let captured = null;
    if (sideOf(at, pits) !== seat) {
        const holes = [];
        for (let i = at; i >= (1 - seat) * (pits + 1) && (next[i] === 2 || next[i] === 3); i--) holes.push(i);
        const count = holes.reduce((sum, i) => sum + next[i], 0);
        if (count && count < sideSeeds(next, 1 - seat)) {
            holes.forEach(i => { next[i] = 0; });
            next[storeOf(seat, pits)] += count;
            captured = { pit: at, from: holes.at(-1), holes, count };
        }
    }
    const total = board.reduce((sum, n) => sum + n, 0);
    const won = next[storeOf(seat, pits)] > total / 2;
    const stuck = !won && !legalMoves(next, 1 - seat, 'oware').length;
    const swept = stuck ? sweep(next) : null;
    return { board: next, path, captured, extra: false, over: won || stuck, swept };
}

// 残りの種を、それぞれの側の持ち主のストアへ入れる（board を書き換える）
export function sweep(board) {
    const pits = pitsIn(board);
    const list = [];
    [0, 1].forEach(seat => {
        const count = sideSeeds(board, seat);
        if (!count) return;
        board[storeOf(seat, pits)] += count;
        pitsOf(seat, pits).forEach(i => { board[i] = 0; });
        list.push({ seat, count });
    });
    if (!list.length) return null;
    return list[1] ? { ...list[0], more: list[1] } : list[0];
}

export const scoresOf = (board) => [board[pitsIn(board)], board[board.length - 1]];
