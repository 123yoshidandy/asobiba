/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 局面：終局のあとの見返しのビュー（盤・持ち駒・手番）から作る。衝立将棋も、終局のあとは盤が全部届く
 * 画面を止めないように、呼ぶのは CPU の Web Worker（cpu-worker.js）
 */

import { Position, typeOf, sideOf, makeMove, makeDrop, moveFrom, moveTo, isDrop, OU, FIVE, SIZE } from './rules.js';
import { analyze, MATE } from './engine.js';
import { MiniPosition, miniAnalyze, miniMoveText, CELLS } from './mini.js';
import { moveText, sideMarks } from './notation.js';
import { ToriPosition, toriMoveText } from './tori.js';

export const THRESHOLD = 300;
const OPT = { depth: 2, maxDepth: 3, exact: true, qDepth: 4, nodeLimit: 60000 };
const MINI_OPT = { depth: 5, nodeLimit: 30000 };

// 調べるのに要る項目だけ取り出す（Worker に送る形）。next は指したあとの局面
export function turningInfo(position, next) {
    const { board, hands, current, variant, goal, annan, noHand, upper, ply } = position;
    return { board, hands, current, variant, goal, annan, noHand, upper, ply, lastMove: next.lastMove, prevTo: position.lastMove?.to ?? null };
}

function positionOf(info) {
    const mini = info.board.length === CELLS;
    const tori = info.variant === 'tori';
    const pos = mini ? new MiniPosition() : tori ? new ToriPosition() : new Position();
    pos.board = [...info.board];
    pos.hands = info.hands.map(h => [...h]);
    pos.side = info.current;
    if (mini) {
        pos.kings = [0, 1].map(side => pos.board.findIndex(p => p && sideOf(p) === side && typeOf(p) === OU));
        return pos;
    }
    if (tori) {
        pos.refresh();
        return pos;
    }
    pos.kyoto = info.variant === 'kyoto';
    pos.annan = !!info.annan;
    pos.noHand = !!info.noHand;
    pos.checkWins = info.goal === 'check';
    pos.useSize(info.variant === 'five' || pos.kyoto ? FIVE : SIZE);
    pos.refresh();
    return pos;
}

// 指した手の良し悪し。調べられなければ null。seat は先手後手（0：先手）
export function judgeAt(info) {
    const last = info.lastMove;
    if (!last || last.to === null) return null;
    const pos = positionOf(info);
    const mini = pos instanceof MiniPosition;
    const played = last.drop ? makeDrop(last.drop, last.to) : makeMove(last.from, last.to, !!last.promote);
    const { scored } = mini ? miniAnalyze(pos, MINI_OPT) : analyze(pos, OPT);
    const found = scored.find(s => s.move === played);
    // 読みの局面の数が尽きて、読めなかった手は、点が下限のまま
    if (!found || found.score < -MATE) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    const text = (move) => (mini ? miniMoveText : info.variant === 'tori' ? toriMoveText : moveText)(pos, move, info.prevTo, sideMarks(info.upper)).slice(1);
    return {
        seat: info.current,
        played: text(found.move),
        best: text(best.move),
        from: isDrop(best.move) ? null : moveFrom(best.move),
        to: moveTo(best.move),
        bestScore: best.score,
        score: found.score
    };
}

// side は、手番の呼び名（▲先手 など）
export function describe(mark, position, side) {
    const name = position.players?.[mark.seat]?.name ?? '';
    const label = side(mark.seat);
    return { who: !name || label.endsWith(name) ? label : `${label}（${name}）`, played: mark.played, best: mark.best };
}
