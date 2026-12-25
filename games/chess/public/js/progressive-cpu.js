/**
 * プログレッシブチェスの CPU。手番の手（1手・2手・3手…）をまとめて読む
 * 指すのは毎回1手だけで、残りの手数で読み直す（同じ局面なら同じ手）。打ち切りは、幅と試す手の数
 *
 * 1. 自分の手番：良さそうな途中の局面だけを残しながら（幅）、手番の終わりまで並べる。詰みが見つかれば、それを指す
 * 2. つよいは、終わりの局面の候補ごとに、相手の手番（1手多い）も同じように読み、詰まされる形と駒の損を避ける
 */

import { WHITE, moveFlag, FLAG_EP } from './rules.js';
import { positionFrom } from './engine.js';

const VALUE = [0, 100, 320, 330, 500, 900, 0];
const MATED = 1000000;
// width：途中の局面を残す数 / replies：相手の手番を読む候補の数（0 は読まない） / noise：点の迷い
export const PROGRESSIVE_STYLES = {
    easy: { width: 1, nodes: 1500, replies: 0, noise: 400, random: 0.85 },
    normal: { width: 4, nodes: 4000, replies: 0, noise: 60 },
    strong: { width: 24, nodes: 20000, replies: 16, replyWidth: 8, replyNodes: 2500 }
};

const material = (pos, color) => {
    let score = 0;
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) {
            sq += 7;
            continue;
        }
        const p = pos.board[sq];
        if (p) score += (p >> 3) === color ? VALUE[p & 7] : -VALUE[p & 7];
    }
    return score;
};

// color の側から見た、途中の局面の良さ：駒の損得・相手の王の逃げ場の少なさ・駒の近さ・ポーンの進み
function shape(pos, color) {
    const king = pos.kings[color ^ 1];
    const kf = king & 7;
    const kr = king >> 4;
    let score = material(pos, color);
    for (const d of [-17, -16, -15, -1, 0, 1, 15, 16, 17]) {
        const sq = king + d;
        if (sq & 0x88) continue;
        const p = pos.board[sq];
        if ((d && p && (p >> 3) !== color) || pos.attacked(sq, color)) score += 14;
    }
    for (let sq = 0; sq < 128; sq++) {
        if (sq & 0x88) {
            sq += 7;
            continue;
        }
        const p = pos.board[sq];
        if (!p || (p >> 3) !== color) continue;
        const type = p & 7;
        if (type === 1) {
            const advance = color === WHITE ? (sq >> 4) - 1 : 6 - (sq >> 4);
            score += advance * advance * 4;
        } else if (type !== 6) {
            score += (7 - Math.max(Math.abs((sq & 7) - kf), Math.abs((sq >> 4) - kr))) * 4;
        }
    }
    return score;
}

/**
 * 手番の側の、この手番の手の並びを読む。pos は読みの間だけ書き換えて、元に戻す
 * 返り値: { mate（詰ませる並び。なければ null）, ends（終わりの局面 [{ path, score, draw }]）, gain（途中も含めて、いちばん得した駒の点） }
 */
export function readSeries(pos, { width, nodes }) {
    const me = pos.turn;
    let gain = material(pos, me);
    const ends = [];
    let beam = [{ path: [] }];
    let tried = 0;
    while (beam.length) {
        const next = [];
        const seen = new Set();
        for (const state of beam) {
            state.path.forEach(m => pos.makeUnchecked(m));
            for (const m of pos.legalMoves()) {
                // 上限を超えても、深さを進めるために1手は試す
                if (tried >= nodes && next.length) break;
                tried++;
                const captured = pos.board[(m >> 7) & 127] || moveFlag(m) === FLAG_EP;
                pos.makeUnchecked(m);
                const path = [...state.path, m];
                if (captured) gain = Math.max(gain, material(pos, me));
                if (pos.turn !== me) {
                    // 手番が終わった：王手なら、相手が指せなければ詰み
                    const check = pos.inCheck();
                    if (check && !pos.legalMoves().length) {
                        pos.unmake();
                        for (let i = 0; i < state.path.length; i++) pos.unmake();
                        return { mate: path, ends, gain };
                    }
                    ends.push({ path, score: shape(pos, me) + (check ? 30 : 0), draw: false });
                } else {
                    const key = `${pos.hashLo},${pos.hashHi}`;
                    if (!seen.has(key)) {
                        seen.add(key);
                        next.push({ path, score: shape(pos, me) });
                    }
                }
                pos.unmake();
            }
            for (let i = 0; i < state.path.length; i++) pos.unmake();
        }
        next.sort((a, b) => b.score - a.score);
        // 上限を超えたら、いちばん良い並びだけを最後まで伸ばす
        beam = next.slice(0, tried >= nodes ? 1 : width);
        // 指せる手がなくなる並び（手番の途中のステイルメイト）も、終わりの候補にする
        for (const state of beam) {
            state.path.forEach(m => pos.makeUnchecked(m));
            if (!pos.legalMoves().length) ends.push({ path: state.path, score: 0, draw: true });
            for (let i = 0; i < state.path.length; i++) pos.unmake();
        }
    }
    return { mate: null, ends, gain };
}

// 手番の手の並びを選ぶ（今の局面からの指し手の並び）。指せる手がなければ空
export function planSeries(pos, level, random) {
    const style = PROGRESSIVE_STYLES[level] ?? PROGRESSIVE_STYLES.normal;
    const { mate, ends } = readSeries(pos, style);
    if (mate) return mate;
    if (!ends.length) return [];
    const scored = ends.map(end => ({ ...end, value: (end.draw ? 0 : end.score) + (style.noise ? random() * style.noise : 0) }))
        .sort((a, b) => b.value - a.value);
    if (!style.replies) return scored[0].path;
    // 始めの手がばらけるように、候補を選ぶ
    const picked = [];
    const perFirst = new Map();
    for (const end of scored) {
        const count = perFirst.get(end.path[0]) ?? 0;
        if (count >= 3) continue;
        perFirst.set(end.path[0], count + 1);
        picked.push(end);
        if (picked.length >= style.replies) break;
    }
    let best = picked[0];
    let bestValue = -Infinity;
    for (const end of picked) {
        let value = 0;
        if (!end.draw) {
            end.path.forEach(m => pos.makeUnchecked(m));
            const reply = readSeries(pos, { width: style.replyWidth, nodes: style.replyNodes });
            value = reply.mate ? -MATED + end.score : -reply.gain + end.score / 8;
            for (let i = 0; i < end.path.length; i++) pos.unmake();
        }
        if (value > bestValue) {
            bestValue = value;
            best = end;
        }
    }
    return best.path;
}

// ビューの局面で指す1手（指せなければ 0）
export function progressiveMove(view, level, random) {
    const { pos } = positionFrom(view.startFen, view.uci, null, false, true, false, true);
    const legal = pos.legalMoves();
    if (!legal.length) return 0;
    const style = PROGRESSIVE_STYLES[level] ?? PROGRESSIVE_STYLES.normal;
    if (style.random && random() < style.random) return legal[Math.floor(random() * legal.length)];
    return planSeries(pos, level, random)[0] ?? legal[0];
}

// 引き分けの提案：CPU（提案された側）の駒が少ないときだけ受ける
export function progressiveWantsDraw(view, level) {
    const { pos } = positionFrom(view.startFen, view.uci, null, false, true, false, true);
    const mine = material(pos, pos.turn ^ 1);
    return level === 'easy' ? mine < 50 : mine <= -300;
}
