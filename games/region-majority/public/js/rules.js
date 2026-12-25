/**
 * 地図・行動札・1手の適用・決算（DOM にも乱数にも触れない。画面の下書きと CPU も同じ関数を使う）
 * 盤 board：{ counts: [郷][席], reserve: [席], scores: [席], flags: [席ごとの旗の郷か null], fairs: [郷ごとの市の数] }
 */
export const REGIONS = [
    { name: '霧峠', values: [5, 3, 1], near: [1, 3], at: [66, 58], shape: '4,4 128,4 128,110 4,118' },
    { name: '梅が原', values: [4, 2, 1], near: [0, 2, 3, 4], at: [182, 56], shape: '128,4 236,4 236,112 182,124 128,110' },
    { name: '鷹見台', values: [6, 3, 2], near: [1, 4], at: [296, 58], shape: '236,4 356,4 356,122 236,112' },
    { name: '大川郷', values: [7, 4, 2], near: [0, 1, 4, 5, 6], at: [92, 178], shape: '4,118 128,110 182,124 182,232 118,246 4,238' },
    { name: '中津野', values: [6, 4, 2], near: [1, 2, 3, 6, 7], at: [270, 178], shape: '182,124 236,112 356,122 356,236 232,244 182,232' },
    { name: '汐浜', values: [5, 2, 1], near: [3, 6], at: [62, 298], shape: '4,238 118,246 124,356 4,356' },
    { name: '稲穂里', values: [4, 3, 1], near: [3, 4, 5, 7], at: [178, 298], shape: '118,246 182,232 232,244 234,356 124,356' },
    { name: '楡の森', values: [7, 3, 1], near: [4, 6], at: [296, 298], shape: '232,244 356,236 356,356 234,356' }
];
export const REGION_COUNT = REGIONS.length;
export const RESERVE = 30;
export const START_PIECES = 2;
export const FLAG_BONUS = 2;
export const FAIR_BONUS = [3, 1, 0];

export const CARDS = {
    army: { name: '大軍', send: 4, text: '送るだけ', copies: 2 },
    march: { name: '出陣', send: 3, text: '送るだけ', copies: 3 },
    horse: { name: '早馬', send: 2, effect: 'move', times: 2, text: '自分の駒を2回、となりへ', copies: 3 },
    drive: { name: '追い立て', send: 2, effect: 'push', times: 2, text: '相手の駒を2回、となりへ', copies: 3 },
    recall: { name: '呼び戻し', send: 2, effect: 'recall', text: '相手の駒1つを手元へ返す', copies: 2 },
    flag: { name: 'のぼり旗', send: 2, effect: 'flag', text: '旗の郷は次の決算で＋2人', copies: 2 },
    fair: { name: '市を開く', send: 1, effect: 'fair', text: '郷の次の決算の点を増やす', copies: 2 },
    tax: { name: '年貢', send: 1, effect: 'tax', text: '単独首位の郷の2位の点を今もらう', copies: 1 },
    exodus: { name: '国替え', send: 1, effect: 'move', times: 4, text: '自分の駒を4回、となりへ', copies: 2 }
};

export const cloneBoard = (b) => ({
    counts: b.counts.map(c => [...c]), reserve: [...b.reserve], scores: [...b.scores], flags: [...b.flags], fairs: [...b.fairs]
});

export const isRegion = (r) => Number.isInteger(r) && r >= 0 && r < REGION_COUNT;
export const adjacent = (a, b) => isRegion(a) && isRegion(b) && REGIONS[a].near.includes(b);

// 1回の手で送る先は、ある郷とそのとなりの中だけ
export const centersOf = (place) => REGIONS.map((_, c) => c).filter(c => place.every(r => r === c || REGIONS[c].near.includes(r)));

/** 郷の決算の点（席ごと）。同じ人数の人は、占める順位のうち下の点をもらう */
export function regionPoints(board, r) {
    const size = board.counts[r].map((n, seat) => (n > 0 ? n + (board.flags[seat] === r ? FLAG_BONUS : 0) : 0));
    const values = REGIONS[r].values.map((v, i) => v + board.fairs[r] * FAIR_BONUS[i]);
    return size.map(n => {
        if (!n) return 0;
        const last = size.filter(m => m >= n).length - 1;
        return values[last] ?? 0;
    });
}

export const soleLeader = (board, r, seat) => {
    const own = board.counts[r][seat];
    return own > 0 && board.counts[r].every((n, s) => s === seat || n < own);
};

// 効果の1回分。できなければ理由を返す
export function applyMove(board, seat, move, push) {
    if (!Array.isArray(move)) return '移し方が正しくありません';
    const [from, to, who] = move;
    const owner = push ? who : seat;
    if (!adjacent(from, to)) return 'となりの郷へだけ移せます';
    if (push && (!Number.isInteger(owner) || owner === seat || !(owner >= 0 && owner < board.reserve.length))) return '相手の駒を選んでください';
    if (push && board.counts[from][seat] <= 0) return '自分の駒がある郷からだけ追い立てられます';
    if (board.counts[from][owner] <= 0) return 'そこに駒がありません';
    board.counts[from][owner]--;
    board.counts[to][owner]++;
    return null;
}

/**
 * 札1枚の手を盤に当てる。断るときは理由を返す（盤は途中まで変わるので、呼ぶ側は写しを渡す）
 * 返り値が null なら done に、記録する place と effect が入る
 */
export function playCard(board, seat, id, place, effect, done = {}) {
    const card = CARDS[id];
    if (!Array.isArray(place) || place.length > card.send || !place.every(isRegion)) return '送り方が正しくありません';
    if (place.length > board.reserve[seat]) return '手元の駒が足りません';
    if (place.length && !centersOf(place).length) return '送り先は、1つの郷とそのとなりの中にしてください';
    for (const r of place) {
        board.counts[r][seat]++;
        board.reserve[seat]--;
    }
    done.place = [...place];
    done.effect = {};
    const e = effect ?? {};
    if (typeof e !== 'object') return '効果が正しくありません';

    if (card.effect === 'move' || card.effect === 'push') {
        const moves = e.moves ?? [];
        if (!Array.isArray(moves) || moves.length > card.times) return '移す回数が多すぎます';
        const push = card.effect === 'push';
        for (const move of moves) {
            const error = applyMove(board, seat, move, push);
            if (error) return error;
        }
        done.effect = { moves: moves.map(m => (push ? [m[0], m[1], m[2]] : [m[0], m[1]])) };
        return null;
    }
    // ここから下の効果は、郷を選ばなければ使わない
    if (!card.effect || e.region === undefined || e.region === null) return null;
    const r = e.region;
    if (!isRegion(r)) return '郷が正しくありません';
    done.effect = { region: r };
    if (card.effect === 'recall') {
        const who = e.seat;
        if (board.counts[r][seat] <= 0) return '自分の駒がある郷を選んでください';
        if (!Number.isInteger(who) || who === seat || !(board.counts[r][who] > 0)) return '返す相手の駒を選んでください';
        board.counts[r][who]--;
        board.reserve[who]++;
        done.effect.seat = who;
    } else if (card.effect === 'flag') {
        board.flags[seat] = r;
    } else if (card.effect === 'fair') {
        board.fairs[r]++;
    } else if (card.effect === 'tax') {
        if (!soleLeader(board, r, seat)) return '単独で首位の郷を選んでください';
        board.scores[seat] += REGIONS[r].values[1];
    }
    return null;
}
