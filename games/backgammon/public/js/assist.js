/**
 * 画面の手助け（行き先の選び方・動かせない理由・相手の直前の手）。画面にはよらない。ルールは rules.js
 */

import { nextSteps, playSteps, applyStep, target, isPinned, NARDI, BAR, OFF, RESERVE } from './rules.js';

// 選んだ駒の行き先：1歩と、同じ駒で目を続けて使う行き先。返り値は Map（行き先 → 歩の並び）
// 同じ行き先への道が2つあるときは、歩が少ない・目の合計が小さい・途中で相手の駒を打たない順で選ぶ
// （打つ順にしたいときは、途中の点を押して1歩ずつ動かす）
export function destinations(start, p, dice, steps, from, legal) {
    const sum = (path) => path.reduce((total, [, die]) => total + die, 0);
    const better = (a, b) => a.steps.length - b.steps.length || sum(a.steps) - sum(b.steps) || a.hitsOnWay - b.hitsOnWay;
    const found = new Map();
    let frontier = [{ at: from, steps: [], hits: 0 }];
    while (frontier.length) {
        const next = [];
        for (const node of frontier) {
            const before = playSteps(start, p, dice, [...steps, ...node.steps], !!legal.rule).board;
            for (const x of nextSteps(start, p, dice, [...steps, ...node.steps], legal)) {
                if (x.from !== node.at) continue;
                const path = { steps: [...node.steps, [x.from, x.die]], hitsOnWay: node.hits };
                const prev = found.get(x.to);
                if (!prev || better(path, prev) < 0) found.set(x.to, path);
                if (x.to !== OFF) next.push({ at: x.to, steps: path.steps, hits: node.hits + (applyStep(before, p, x.from, x.die, legal.rule ? NARDI : null).hit ? 1 : 0) });
            }
        }
        frontier = next;
    }
    return new Map([...found].map(([to, path]) => [to, path.steps]));
}

// 自分の駒 from を押したときに出す理由。from に駒がないときと、言うことがないときは null
// 動かせる駒でも、小さい目で動けるのに大きい目しか使えないときは理由を返す
export function stuckReason(start, p, dice, steps, from, legal) {
    const played = playSteps(start, p, dice, steps, !!legal.rule);
    if (!played || !(from >= 1 && from <= RESERVE) || !played.board[p][from]) return null;
    const mine = nextSteps(start, p, dice, steps, legal).filter(x => x.from === from);
    const usable = played.remaining.filter(die => target(played.board, p, from, die, legal.rule) >= 0);
    if (mine.length > 0) {
        // 片方しか使えない番：大きい目を使う決まり
        const bigOnly = legal.max === 1 && dice[0] !== dice[1] && usable.some(die => !mine.some(x => x.die === die));
        return bigOnly ? '大きい目を使います' : null;
    }
    if (legal.max > 0 && steps.length >= legal.max) return '目は使い切りました。「決定」で番を終えます';
    if (usable.length === 0 && isPinned(played.board, p, from)) return 'この駒は押さえられていて動かせません';
    if (usable.length === 0 && legal.rule && from === 24 && played.board[p][24] <= legal.rule.headFloor) return '頭（24）から出せる数を超えています';
    if (usable.length === 0) return played.board[p][BAR] > 0 && from !== BAR ? 'バーの駒を先に入れます' : 'この駒は動かせません';
    return dice[0] === dice[1] ? '目をできるだけ多く使う必要があります' : '両方の目を使う必要があります';
}

// 相手の直前の手 { dice, moves, fresh } を、出来事を1つ受けて更新する。fresh は自分がまだ動かしていない間だけ true（盤の印を出す）
export function foldRivalTurn(turn, event, me) {
    if (event.type === 'newGame' || event.type === 'opening') return null;
    if (event.type !== 'play' && event.type !== 'noMove') return turn;
    if (event.seat === me) return turn && { ...turn, fresh: false };
    return { dice: event.dice, moves: event.moves ?? [], fresh: true };
}

// 記録と同じ書き方（動かした人から見た点の番号）。同じ動きは ×n にまとめる。例：「3・5：13→8、8→5」
export function describeTurn(turn) {
    const point = (p) => (p === RESERVE ? '外' : p === BAR ? 'バー' : p <= OFF ? '上がり' : p);
    const counts = new Map();
    for (const m of turn.moves) {
        const text = `${point(m.from)}→${point(m.to)}${m.hit ? '（ヒット）' : ''}${m.pin ? '（押さえ）' : ''}`;
        counts.set(text, (counts.get(text) ?? 0) + 1);
    }
    const moves = [...counts].map(([text, n]) => (n > 1 ? `${text}×${n}` : text)).join('、');
    return `${turn.dice[0]}・${turn.dice[1]}：${moves || '動けない'}`;
}

// 盤に薄い印を残す点（相手から見た番号）。途中で通っただけの点は除く
export function originsOf(turn) {
    if (!turn?.fresh) return [];
    const arrived = new Set(turn.moves.map(m => m.to));
    return [...new Set(turn.moves.map(m => m.from))].filter(from => from !== RESERVE && !arrived.has(from));
}
