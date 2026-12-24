/**
 * 見る人ごとの見え方（相手の駒の正体を隠したもの）
 * - 盤の上の相手の駒は、終局まで正体（type）が null。自分の駒は見える
 * - 取られた駒の正体は、2人とも分かる（取った側は取って知り、持ち主はもともと知っている）
 * - 駒の id は初めの場所の番号なので、正体は漏れない。指した手（history）は盤で見えるものだけ
 * - 自分の並べ方（setup）だけを入れる。シードと、相手の並べ方は入れない
 * seat が null なら観戦者（盤の上の駒は、どちらも正体が見えない）
 */

import { legalMoves, GOOD } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const me = seat ?? null;
    const myTurn = game.phase === 'play' && me !== null && game.current === me;
    const visible = (p) => over || p.seat === me || (!p.alive && !p.escaped) || p.escaped;
    return {
        you: me,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        phase: game.phase,
        first: game.first,
        current: game.phase === 'play' ? game.current : null,
        ply: game.ply,
        ready: game.setups.map(Boolean),
        setup: me !== null && game.setups[me] ? [...game.setups[me]] : null,
        pieces: game.pieces.map(p => ({ id: p.id, seat: p.seat, type: visible(p) ? p.type : null, sq: p.sq, alive: p.alive, escaped: p.escaped })),
        board: [...game.board],
        history: game.history.map(m => ({ ...m })),
        lost: [0, 1].map(s => game.pieces.length ? game.lost(s) : { good: 0, bad: 0 }),
        moves: myTurn ? legalMoves(game.board, game.pieces, me, (id) => game.pieces[id].type === GOOD) : [],
        myTurn,
        canSetup: game.phase === 'setup' && me !== null && !game.setups[me],
        winner: game.winner,
        reason: game.reason,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}
