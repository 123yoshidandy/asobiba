/**
 * プレイヤーから見たビュー（JSON にできる形）
 * ナインメンズモリスに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { MAX_QUIET } from './game.js';

const DRAW_WARN_LEFT = 10; // 手数の上限まで残りこれだけになったら知らせる

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const myTurn = !over && seat !== null && seat !== undefined && game.current === seat;
    const legal = game.legal(game.current);
    const counts = [0, 1].map(s => game.countsOf(s));
    return {
        you: seat ?? null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        board: [...game.board],
        hands: [...game.hand],
        on: counts.map(c => c.on),
        totals: counts.map(c => c.total),
        current: game.current,
        firstSeat: game.firstSeat ?? 0,
        phase: game.phase,
        step: game.step(),      // place（置く）・move（動かす）・remove（取る）。終わったら null
        ply: game.ply,
        flying: [0, 1].map(s => game.flying(s)),
        // 手番の人の合法手（画面で光らせる）。2人で1台を使うときは、どちらの席のビューでも手番の人の分を入れる
        legal: { place: legal.place, moves: legal.moves.map(m => ({ ...m })), remove: [...legal.remove] },
        // そろっているミルと、ミルの中の駒（取れない駒）
        mills: game.mills(),
        inMill: game.board.map((s, pt) => (s ? game.inMill(pt) : false)),
        // 9 以外の遊び方だけ
        ...(game.men !== 9 ? { men: game.men } : {}),
        myTurn,
        // 引き分けの予告に使う。今の局面が出た回数と、引き分けまでの残りの手の数（取る駒を選ぶ途中は、番が終わっていないので数えない）
        repeat: game.mustRemove ? 0 : game.seen.get(game.positionKey()) ?? 0,
        drawLeft: (game.phase === 'move' || game.morris.early) && !game.mustRemove ? MAX_QUIET - game.quiet : null,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 引き分けが近いことの知らせ（なければ空。repeat などのないビューでは出さない）
export function drawNotice(view) {
    if (view.over) return '';
    const again = view.repeat >= 2;
    const left = view.drawLeft <= DRAW_WARN_LEFT ? view.drawLeft : null; // null・undefined は出さない
    if (typeof left !== 'number') return again ? '同じ局面が2回目（もう1回で引き分け）' : '';
    return again ? `同じ局面2回目・取らずあと${left}手で引き分け` : `取りがなければ、あと${left}手で引き分け`;
}
