/**
 * 時計ソリティアのロジック（DOM に触れない）
 *   札    0〜51 の数。suit = floor(札 / 13)、rank = 札 % 13（0 が A）
 *   山    13 個。0〜11 が 1時〜12時（A〜Q の場所）、12 が真ん中（K の場所）
 *   問題  { piles: [[札, …] × 13] }
 *   状態  { moves: '…' } めくった札。1文字が1手で、今の山の何番目の札か
 *   入力  { pick: 番号 } か { back: true }
 * 真ん中の山から1枚選ぶ。次は、選んだ札の番号の場所の山から1枚選ぶ。全部の札を選べたらクリア
 */

export const CENTER = 12;
export const rankOf = (card) => card % 13;
export const suitOf = (card) => Math.floor(card / 13);

export function validPuzzle(puzzle) {
    const piles = puzzle?.piles;
    if (!Array.isArray(piles) || piles.length !== 13 || !piles.every(p => Array.isArray(p) && p.length <= 4)) return false;
    const cards = piles.flat();
    return cards.length > 0 && cards.every(c => Number.isInteger(c) && c >= 0 && c < 52) && new Set(cards).size === cards.length;
}

// { used: 山ごとの、選んだ番号のビット, at: 今の山, count }。おかしい状態は null
export function playedState(puzzle, state) {
    if (!validPuzzle(puzzle)) return null;
    const moves = state?.moves;
    if (typeof moves !== 'string' || moves.length > 52) return null;
    const used = new Array(13).fill(0);
    let at = CENTER;
    for (const ch of moves) {
        const i = '0123'.indexOf(ch);
        if (i < 0 || i >= puzzle.piles[at].length || used[at] & (1 << i)) return null;
        used[at] |= 1 << i;
        at = rankOf(puzzle.piles[at][i]);
    }
    return { used, at, count: moves.length };
}

export const remainingOf = (puzzle, now, pile) => puzzle.piles[pile].map((card, i) => ({ card, i })).filter(({ i }) => !(now.used[pile] & (1 << i)));

export const total = (puzzle) => puzzle.piles.reduce((sum, p) => sum + p.length, 0);

/**
 * ここから全部選びきれるか。札を「山 → 番号の場所」の矢印と見ると、
 * 残りの矢印がある山すべてから真ん中へ、残りの矢印でたどれて、今の山に札が残っていれば、選びきれる順がある
 */
export function canFinish(puzzle, now) {
    const rest = puzzle.piles.map((_, p) => remainingOf(puzzle, now, p).map(({ card }) => rankOf(card)));
    if (rest.every(r => !r.length)) return true;
    if (!rest[now.at].length) return false;
    const reaches = new Array(13).fill(false);
    reaches[CENTER] = true;
    for (let changed = true; changed;) {
        changed = false;
        for (let p = 0; p < 13; p++) {
            if (!reaches[p] && rest[p].some(to => reaches[to])) reaches[p] = changed = true;
        }
    }
    return rest.every((r, p) => !r.length || reaches[p]);
}

export function applyMove(puzzle, state, input) {
    const now = playedState(puzzle, state);
    if (!now || !input || typeof input !== 'object') return state;
    if (input.back === true) return state.moves ? { moves: state.moves.slice(0, -1) } : state;
    const { pick } = input;
    if (!Number.isInteger(pick) || pick < 0 || pick >= puzzle.piles[now.at].length || now.used[now.at] & (1 << pick)) return state;
    return { moves: state.moves + pick };
}
