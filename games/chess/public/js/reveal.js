/**
 * 霧の対局が終わったあとの見返し：終局のビュー（開始の局面と指した手）から、隠れていた局面を作り直す
 * オンラインでは対局中の盤が隠れたまま届くので、画面の側で作る
 */

import { Position, findMove, moveFlag, moveTo, FLAG_EP, FLAG_CASTLE, LETTER, typeOf, sqName } from './rules.js';

// 手数ごとの { ply, board, lastMove, check, captured, checks, visible }。captured は取った側の色ごと
export function revealedFrames(view) {
    const pos = new Position(view.startFen, { fog: true });
    const captured = [[], []];
    const frame = (ply, lastMove) => ({
        over: true, ply, lastMove, check: null, visible: null, checks: [0, 0],
        board: pos.toArray(), captured: captured.map(list => [...list])
    });
    const frames = [frame(0, null)];
    view.uci.forEach((uci, i) => {
        const m = findMove(pos.legalMoves(), uci.slice(0, 2), uci.slice(2, 4), uci.slice(4));
        if (m === null) throw new Error(`再現できない手です: ${uci}`);
        const flag = moveFlag(m);
        const to = flag === FLAG_CASTLE ? pos.castleSquares(m).kingTo : moveTo(m);
        const victim = flag === FLAG_CASTLE ? 0 : flag === FLAG_EP ? 1 : typeOf(pos.board[moveTo(m)]);
        if (victim) captured[pos.turn].push(LETTER[victim]);
        pos.makeUnchecked(m);
        frames.push(frame(i + 1, { from: uci.slice(0, 2), to: sqName(to) }));
    });
    return frames;
}
