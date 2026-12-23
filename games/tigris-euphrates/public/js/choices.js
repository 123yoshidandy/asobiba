/**
 * 画面の「どれを選んだか」を決める小さな関数（DOM に依存しない）
 */

import { squareCells, rowOf, colOf } from './board.js';
import { COLORS, COLOR_INFO } from './data.js';

// 盤を押して、記念碑を建てる正方形を選ぶ。押したマスを含むものが2つ以上あれば、押すたびに順に替わる
export function pickSquare(squares, current, cell) {
    const hits = squares.filter(top => squareCells(top).includes(cell));
    if (!hits.length) return current;
    return hits[(hits.indexOf(current) + 1) % hits.length];
}

// 選んでいる正方形（候補になければ、1つ目）
export const chosenSquare = (squares, current) => (squares.includes(current) ? current : squares[0]);

// 盤を押したときの下書きと確定。point は押した位置（マス単位の小数）
// 置けないマスは、近い置けるマスに吸い付けて下書きにする。確定するのは、下書きのマスそのものを押したときだけ
export function tapCell({ legal, cell, point, target, snap }) {
    if (legal.has(cell)) return { pick: cell, confirm: cell === target };
    let pick = null;
    let best = Infinity;
    legal.forEach(c => {
        const d = Math.hypot((colOf(c) + 0.5) - point.x, (rowOf(c) + 0.5) - point.y);
        if (d < best) {
            best = d;
            pick = c;
        }
    });
    return { pick: best > snap ? null : pick, confirm: false };
}

// 宝物を足す色（いちばん低い色に1つずつ。game.js の finalValues と同じ数になる）
export function treasureShare(scores, treasures) {
    const added = Object.fromEntries(COLORS.map(c => [c, 0]));
    for (let i = 0; i < treasures; i++) {
        const low = COLORS.reduce((a, b) => (scores[b] + added[b] < scores[a] + added[a] ? b : a));
        added[low] += 1;
    }
    return added;
}

// 1位と次の人の差が付いた位置（低い順の何番目か。0から）。全員が同じなら -1
// ranked：順位の順に並べた finalValues、winners：1位の人数
export function decidingPlace(ranked, winners) {
    const next = ranked[winners];
    return next ? ranked[0].findIndex((v, i) => v !== next[i]) : -1;
}

// 争いで、seat が勝ったときの点と、負けたときに相手に入る点（盤の上の公開の情報だけで決まる）
export function stakes(sim, conflict, seat) {
    const mine = conflict.attacker.seat === seat ? conflict.attacker : conflict.defender;
    const other = mine === conflict.attacker ? conflict.defender : conflict.attacker;
    const points = (loser) => 1 + (conflict.kind === 'war' ? sim.loserTiles(loser.cell, conflict.leaderColor).length : 0);
    return { win: points(other), lose: points(mine) };
}

// 外乱の1つの色の、攻める側と守る側の人と強さ（game.js の startWar と同じ順）
export function warSides(sim, fight, current) {
    const n = sim.players.length;
    const order = (seat) => (seat - current + n) % n;
    return fight.cells
        .map(cell => ({ seat: sim.board[cell].seat, strength: sim.warStrength(cell, fight.color) }))
        .sort((a, b) => order(a.seat) - order(b.seat));
}

// 1回の更新で知らせること（盤と指導者の公開の出来事だけ）。自分の手は、盤で分かるので省く
export function announceLines(events, you, nameOf) {
    return events.map(e => {
        const who = e.seat === undefined ? '' : nameOf(e.seat);
        if (e.type === 'resolve') {
            const kind = e.kind === 'revolt' ? '内乱' : '外乱';
            return `${kind}（${COLOR_INFO[e.color].leader}）：${nameOf(e.winner)}の勝ち ${e.strength[0]}対${e.strength[1]}・${COLOR_INFO[e.scoreColor].name}+${e.points}点`;
        }
        if (e.type === 'treasure') return `${who}が宝物を${e.cells.length}つ取りました`;
        if (e.type === 'withdraw' && e.forced) return `${who}の${COLOR_INFO[e.color].leader}は、神殿を失って手元に戻りました`;
        if (e.seat === you) return null;
        if (e.type === 'withdraw') return `${who}が${COLOR_INFO[e.color].leader}を手元に戻しました`;
        if (e.type === 'catastrophe') return `${who}が大災害を置きました`;
        if (e.type === 'monument') return `${who}が記念碑を建てました`;
        return null;
    }).filter(Boolean);
}
