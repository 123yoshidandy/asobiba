/**
 * プレイヤーから見たビュー（JSON にできる形）
 * 四目並べに隠す情報はない。オンライン対戦では、このビューをそのまま各端末に送る
 * 協力（options.coop）では、players・you・current・winner は側（0 がふたり）で、席の情報は coop に入れる
 */

import { legalColumns, countDiscs } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const hasSeat = seat !== null && seat !== undefined;
    const myTurn = !over && hasSeat && game.turnSeat() === seat;
    const players = game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU }));
    return {
        you: hasSeat ? game.sideOf(seat) : null,
        players: game.coop
            ? [{ id: 0, name: game.sideName(0), isCPU: players[0].isCPU && players[1].isCPU }, { ...players[2], id: 1 }]
            : players,
        // 協力：見ている席（you）、次に打つ席（turn。終わったあと・相手の番は null）、ふたりの名前
        ...(game.coop ? {
            coop: {
                you: hasSeat ? seat : null,
                turn: !over && game.current === 0 ? game.turnSeat() : null,
                names: [players[0].name, players[1].name]
            }
        } : {}),
        ...(game.three ? { three: true } : {}),
        size: game.size ?? '7x6',
        cols: game.cols ?? 7,
        rows: game.rows ?? 6,
        misere: Boolean(game.misere),
        // 下から抜ける：抜ける列、局面ごとの出た回数（全員に見えている情報）、引き分けのわけ
        ...(game.pop ? { pop: true, pops: over ? [] : game.pops(), seen: { ...game.seen }, drawReason: game.drawReason } : {}),
        // 四方から：差し込める所（moves は空）
        ...(game.sides ? { sides: true, pushes: over ? [] : game.pushes(), drawReason: game.drawReason } : {}),
        board: [...game.board],
        current: game.current,
        redSeat: game.redSeat ?? 0,
        phase: game.phase,
        ply: game.ply,
        counts: countDiscs(game.board),
        // 落とせる列。2人で1台を使うときも、手番の人の分として入れる
        moves: over || game.sides ? [] : legalColumns(game.board),
        myTurn,
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        winner: game.winner,
        winLine: game.winLine ? [...game.winLine] : null,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
