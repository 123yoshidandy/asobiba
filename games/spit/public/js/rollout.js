/**
 * 「つよい」の読みの道具（DOM に依存しない）
 * - 札は数字（0：A 〜 12：K）だけで持つ。マークは出せる・出せないに関係しない
 * - planTurn：この番の出す順番と止めどころを全部読んで、1手を決める（見えない札は読まない）
 * - playOut：伏せた札を仮に決めた局面を、両者が planTurn で打ったとして最後まで進める
 *   planTurn は列の一番上しか見ないので、打ち切りの中でも伏せた札をのぞかない
 */

// 数字が1つ違い（A と K も）。-1 は札がない
export function near(a, b) {
    if (a < 0 || b < 0) return false;
    const d = a > b ? a - b : b - a;
    return d === 1 || d === 12;
}

// 点数の重み（cpu-match で比べて決めた）
export const WEIGHTS = { play: 1, deny: 1.1, next: 0.3, unknown: 0.25, tall: 0.5 };

// 列の一番上 tops（-1 は空か、次の札が見えない列）から、続けて出せる最大の枚数。1列から出せるのは1枚まで
export function chain(tops, a, b, used = 0) {
    let best = 0;
    for (let col = 0; col < tops.length; col++) {
        const card = tops[col];
        if (card < 0 || used & (1 << col)) continue;
        if (near(card, a)) best = Math.max(best, 1 + chain(tops, card, b, used | (1 << col)));
        if (near(card, b)) best = Math.max(best, 1 + chain(tops, a, card, used | (1 << col)));
    }
    return best;
}

// 局面：{ cols: [席][列] の数字の並び（最後が一番上）, draw: [席] の数字の並び, piles: [左, 右], turn, played, passes, winner }
// winner：null（まだ）・0・1・2（引き分け）
export const copyState = (s) => ({
    cols: [s.cols[0].map(c => c.slice()), s.cols[1].map(c => c.slice())],
    draw: [s.draw[0].slice(), s.draw[1].slice()],
    piles: s.piles.slice(), turn: s.turn, played: s.played, passes: s.passes, winner: s.winner
});

// この番の1手 { col, pile }。null なら、ここで止める
// 出し終えたときの点数：出した枚数 − 相手が次の番に続けて出せる枚数 + 自分が次の番に出せる見込み
export function planTurn(s) {
    const mine = s.cols[s.turn];
    const tops = mine.map(c => (c.length ? c[c.length - 1] : -1));
    const counts = mine.map(c => c.length);
    const theirs = s.cols[1 - s.turn].map(c => (c.length ? c[c.length - 1] : -1));
    const canStop = s.played > 0;
    let best = -Infinity;
    let move = null;
    let left = counts.reduce((a, b) => a + b, 0);
    const search = (hidden, a, b, gain, first) => {
        if (canStop || first) {
            const value = gain - WEIGHTS.deny * chain(theirs, a, b) + WEIGHTS.next * (chain(tops, a, b) + hidden * WEIGHTS.unknown);
            if (value > best) {
                best = value;
                move = first;
            }
        }
        for (let col = 0; col < tops.length; col++) {
            const card = tops[col];
            if (card < 0) continue;
            for (let pile = 0; pile < 2; pile++) {
                if (!near(card, pile ? b : a)) continue;
                const count = counts[col];
                tops[col] = -1;
                counts[col]--;
                left--;
                if (left === 0) {
                    // 列を出し切る手
                    if (best < 1e6) {
                        best = 1e6;
                        move = first ?? { col, pile };
                    }
                } else {
                    // 札の多い列から出すと、次の札が表になって選べる手が増える
                    search(hidden + (count > 1 ? 1 : 0), pile ? a : card, pile ? card : b,
                        gain + WEIGHTS.play + WEIGHTS.tall * (2 * count - 1), first ?? { col, pile });
                }
                tops[col] = card;
                counts[col]++;
                left++;
            }
        }
    };
    search(0, s.piles[0], s.piles[1], 0, null);
    return move;
}

const canPlay = (s) => s.cols[s.turn].some(c => c.length && (near(c[c.length - 1], s.piles[0]) || near(c[c.length - 1], s.piles[1])));

const remaining = (s, seat) => s.cols[seat].reduce((n, c) => n + c.length, s.draw[seat].length);

export function endTurn(s) {
    s.played = 0;
    s.turn = 1 - s.turn;
}

export function playCard(s, { col, pile }) {
    s.piles[pile] = s.cols[s.turn][col].pop();
    s.passes = 0;
    s.played++;
    if (s.cols[s.turn].every(c => c.length === 0)) s.winner = s.turn;
    else if (!canPlay(s)) endTurn(s);
}

function pass(s) {
    s.passes++;
    endTurn(s);
    if (s.passes < 2) return;
    s.passes = 0;
    if (s.draw[0].length === 0 && s.draw[1].length === 0) {
        const a = remaining(s, 0);
        const b = remaining(s, 1);
        s.winner = a === b ? 2 : a < b ? 0 : 1;
        return;
    }
    for (let seat = 0; seat < 2; seat++) {
        if (s.draw[seat].length) s.piles[seat] = s.draw[seat].pop();
    }
}

// 最後まで進めて、勝った席（2 は引き分け）を返す。局面は書き換える
export function playOut(s) {
    for (let i = 0; i < 600 && s.winner === null; i++) {
        if (!canPlay(s)) {
            if (s.played > 0) endTurn(s);
            else pass(s);
            continue;
        }
        const move = planTurn(s);
        if (move) playCard(s, move);
        else endTurn(s);
    }
    return s.winner ?? 2;
}
