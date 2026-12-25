/**
 * 分かれ目の調べ方（DOM に依存しない）。CPU と同じ読みで、決まった数の局面まで読んで点にする
 * 終局のビュー（開始の局面と指した手）から、手ごとの局面を作る。霧の対局も、終局のあとは全部の手が届く
 * 画面を止めないように、呼ぶのは CPU の Web Worker（cpu-worker.js）
 */

import { Position, WHITE, findMove, moveToUci, toSan, sqName, moveFrom, moveTo, isDrop, sqOf } from './rules.js';
import { search, positionFrom, MATE } from './engine.js';
import { antiSearch } from './anti-cpu.js';
import { analyzeDuck } from './duck-cpu.js';

export const THRESHOLD = 150;
const OPT = { maxDepth: 5, nodeLimit: 80000, scoreAll: true };
const CHILD_OPT = { maxDepth: 3, nodeLimit: 1500 };
const DUCK_OPT = { maxDepth: 3, rootDucks: 4, nodeLimit: 30000 };
const DECIDED = 100000;   // turning-points.js は、5万を超える点を勝ち負けが決まった手と見る

// 調べるのに要る項目だけ取り出す（Worker に送る形）
export const turningInfo = (view) => ({ startFen: view.startFen, uci: view.uci, goal: view.goal, fog: view.fog, drops: view.drops, double: view.double, variant: view.variant, progressive: view.progressive });

const spread = (score) => (score > MATE - 200 ? DECIDED + score : score < -MATE + 200 ? -DECIDED + score : score);

// 霧：王を取る手があれば勝ち。王を取られる手は負け。ほかは、指したあとの局面を相手の側から読む（読みは霧の決まりを扱えないため）
function fogScores(info, ply) {
    const pos = new Position(info.startFen, { fog: true });
    for (const uci of info.uci.slice(0, ply)) pos.makeUnchecked(findMove(pos.legalMoves(), uci.slice(0, 2), uci.slice(2, 4), uci.slice(4)));
    pos.sp = 0;
    const legal = pos.legalMoves();
    const scored = legal.map((move) => {
        if ((pos.board[moveTo(move)] & 7) === 6) return { move, score: MATE };
        pos.makeUnchecked(move);
        const fen = pos.fen();
        pos.unmake();
        const child = new Position(fen);
        const replies = new Position(fen, { fog: true });
        // 相手が、指した側の王を取れる
        const king = replies.legalMoves().some(reply => (replies.board[moveTo(reply)] & 7) === 6);
        if (king) return { move, score: -MATE };
        // 相手は、どう指しても王を取られる（ふつうの決まりの詰み・手詰まり）
        if (!child.legalMoves().length) return { move, score: MATE - 2 };
        return { move, score: -search(child, CHILD_OPT).score };
    });
    return { pos, legal, scored };
}

function scores(info, ply) {
    if (info.fog) return fogScores(info, ply);
    const { pos, keys } = positionFrom(info.startFen, info.uci.slice(0, ply), info.goal, info.drops, info.double, info.variant === 'racing', info.progressive);
    const legal = pos.legalMoves();
    const result = (info.goal === 'anti' ? antiSearch : search)(pos, OPT, keys);
    return { pos, legal, scored: result.scored };
}

// ダックチェスの指し手は「e2e4@e5」（@ のあとがアヒルの升）。指した手（指し手とアヒルの組）も同じ深さで点を出す
function judgeDuck(info, ply) {
    const pos = new Position(info.startFen, { goal: info.goal === 'standard' ? null : info.goal, ducks: true });
    const parse = (uci) => {
        const [text, duck] = uci.split('@');
        const move = findMove(pos.legalMoves(), text.slice(0, 2), text.slice(2, 4), text.slice(4));
        return { move, duck: duck ? sqOf(duck) : -1 };
    };
    for (const uci of info.uci.slice(0, ply)) {
        const { move, duck } = parse(uci);
        pos.makeUnchecked(move);
        pos.duck = duck;
    }
    pos.sp = 0;
    const legal = pos.legalMoves();
    const mine = parse(info.uci[ply]);
    if (mine.move === null) return null;
    const { scored, played } = analyzeDuck(pos, DUCK_OPT, mine);
    if (!played || !scored.length) return null;
    const best = played.score > scored[0].score ? played : scored[0];
    const text = ({ move, duck }) => toSan(pos, move, legal) + (duck >= 0 ? `@${sqName(duck)}` : '');
    return {
        seat: pos.turn === WHITE ? 0 : 1,
        played: text(mine),
        best: text(best),
        from: sqName(moveFrom(best.move)),
        to: sqName(moveTo(best.move)),
        duck: best.duck >= 0 ? sqName(best.duck) : null,
        bestScore: spread(best.score),
        score: spread(played.score)
    };
}

// ply 手目（0 から数える）の良し悪し。調べられなければ null。seat は色（0：白）
export function judgeAt(info, ply) {
    const uci = info.uci[ply];
    if (!uci) return null;
    if (info.variant === 'duck') return judgeDuck(info, ply);
    const { pos, legal, scored } = scores(info, ply);
    const found = scored?.find(s => moveToUci(s.move) === uci);
    if (!found) return null;
    const best = scored.reduce((a, b) => (b.score > a.score ? b : a));
    return {
        seat: pos.turn === WHITE ? 0 : 1,
        played: toSan(pos, found.move, legal),
        best: toSan(pos, best.move, legal),
        from: isDrop(best.move) ? null : sqName(moveFrom(best.move)),
        to: sqName(moveTo(best.move)),
        bestScore: spread(best.score),
        score: spread(found.score)
    };
}

export function describe(mark, position, color) {
    const name = position.players?.[mark.seat]?.name ?? '';
    const label = color[mark.seat];
    return { who: !name || name === label ? label : `${label}（${name}）`, played: mark.played, best: mark.best };
}
