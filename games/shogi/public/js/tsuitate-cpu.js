/**
 * 衝立将棋の CPU（DOM に依存しない）
 * 自分の席のビュー（自分の駒と持ち駒・王手の知らせ・駒を取られた升・この手番の反則）だけで考える。相手の駒は知らない
 * - 駒を取られた升には相手の駒がいるので、取り返しを狙う
 * - 王手のときは、玉を動かす手を先に試す
 * - この手番で反則になった手から分かること（打てない升は空いていない・遠くへの手は途中が塞がっている）は使う
 * - 遠くまで進む手と打つ手は、反則になりやすいので控える（反則が増えるほど強く控える）
 * やさしいはほとんど無作為、ふつうは迷いが大きく、つよいは点の高い手を選ぶ。ふつうとつよいは、この手番の反則から学ぶ
 */

import { OU, FU, SIZE, typeOf, rowOf, colOf } from './rules.js';
import { createRandom } from './random.js';

// noise：迷いの大きさ。caution：反則になりやすい手を避ける強さ。learn：この手番の反則から学ぶか
const STYLES = {
    easy: { noise: 2000, caution: 1, learn: false },
    normal: { noise: 200, caution: 1, learn: true },
    strong: { noise: 25, caution: 2, learn: true }
};

// ビューの中身から作る乱数のもと
function seedOf(view) {
    let h = 0x811c9dc5;
    const text = `${view.board.join()}|${view.hands.join()}|${view.ply}|${view.fouls.join()}`;
    for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193);
    return h >>> 0;
}

// 1升ずつの向き（桂は向きなし）
function step(m) {
    const dr = rowOf(m.to) - rowOf(m.from);
    const dc = colOf(m.to) - colOf(m.from);
    if (dr && dc && Math.abs(dr) !== Math.abs(dc)) return null;
    return { key: `${Math.sign(dr)},${Math.sign(dc)}`, length: Math.max(Math.abs(dr), Math.abs(dc)) };
}

// この手番の反則から、通らないと分かる手か
function known(view, m) {
    return view.fouled.some(f => {
        if (m.drop) return f.drop !== null && f.to === m.to;   // 打てなかった升には、何かある
        if (f.drop !== null || f.from !== m.from) return false;
        const a = step(f);
        const b = step(m);
        return !view.check && !!a && !!b && a.key === b.key && b.length >= a.length;
    });
}

function score(view, m, style) {
    const side = view.current;
    const forward = (sq) => (side === 0 ? SIZE - 1 - rowOf(sq) : rowOf(sq));   // 自陣の奥が 0
    const type = m.drop ?? typeOf(view.board[m.from]);
    const king = type === OU;
    const caution = style.caution * (1 + view.fouls[side] / 3);
    let value = 0;
    let risk = style.learn && known(view, m) ? 1000 : 0;
    if (view.lost && m.to === view.lost.sq) value += king ? 120 : 600;
    if (m.drop) {
        risk += 70 + forward(m.to) * 20;
        value += 10;
    } else {
        const distance = Math.max(Math.abs(rowOf(m.to) - rowOf(m.from)), Math.abs(colOf(m.to) - colOf(m.from)));
        if (distance > 1) risk += (view.lost && m.to === view.lost.sq ? 25 : 70) * (distance - 1);
        const advance = forward(m.to) - forward(m.from);
        if (king) value -= 60;
        else value += advance * (type === FU ? 45 : 25);
        if (m.promote) value += 150;
        else if (!king && forward(m.to) >= 6) value += 15;
    }
    if (view.check) {
        if (king) value += 400;
        else if (!view.lost || m.to !== view.lost.sq) risk += 150;
    }
    return value - risk * caution;
}

// view は自分の手番のビュー。指す手（view.moves の1つ）を返す
export function chooseTsuitateMove(view, level = 'normal') {
    const random = createRandom(seedOf(view));
    const style = STYLES[level] ?? STYLES.normal;
    let best = null;
    let bestScore = -Infinity;
    for (const m of view.moves) {
        const value = score(view, m, style) + random() * style.noise;
        if (value > bestScore) {
            bestScore = value;
            best = m;
        }
    }
    return best;
}
