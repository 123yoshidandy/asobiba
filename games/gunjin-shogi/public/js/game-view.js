/**
 * 見る人ごとの見え方（相手の駒の種類を隠したもの）
 * - 自分の駒は、種類まで見える。相手の駒は、終局まで種類（type）が null。取り除かれた相手の駒も同じ
 * - 駒の ID は配置したマスの番号なので、種類は漏れない。動いたか（moved）と、1回で動いた最長の距離（reach）は、相手の目にも見える
 * - 審判の結果（clashes）は、攻め手から見た勝ち・負け・相打ちだけ。種類は入れない
 * - 配置は、自分の出した並びだけ（layout）。シードと、相手の配置は入れない
 * seat が null なら観戦者（終局まで、どちらの種類も見えない）
 */

import { legalMoves, TYPES, COLS, ROWS } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const me = seat ?? null;
    const myTurn = game.phase === 'play' && me !== null && game.current === me;
    const visible = (p) => over || p.seat === me;
    return {
        you: me,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        phase: game.phase,
        first: game.first,
        current: game.phase === 'play' ? game.current : null,
        ply: game.ply,
        // 配置：出したか、と自分が出した並び
        ready: game.layouts.map(Boolean),
        layout: me !== null && game.layouts[me] ? [...game.layouts[me]] : null,
        pieces: game.pieces.map(p => ({
            id: p.id, seat: p.seat, type: visible(p) ? p.type : null, sq: p.alive ? p.sq : -1, alive: p.alive, moved: p.moved, reach: p.reach
        })),
        board: [...game.board],
        lastMove: game.lastMove ? { ...game.lastMove } : null,
        recent: game.recent.map(m => ({ ...m })),
        clashes: game.clashes.map(c => ({ ...c })),
        moves: myTurn ? legalMoves(game.cells(), me).map(({ from, to }) => ({ from, to })) : [],
        winner: game.winner,
        result: game.result,
        over,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
}

// 元のマスから滑らせる手か。ぶつかって攻め手が残らなかったときは、行き先にいるのは守り手なので滑らせない
export const slidesIn = (move) => move.type !== 'clash' || move.outcome === 'win';

// ぶつかりに出した自分の駒の種類の名前（相手の駒の種類は、ここでは読まない）
const ownName = (view, clash) => {
    const id = clash.seat === view.you ? clash.attackerId : clash.defenderId;
    return TYPES[view.pieces[id]?.type]?.name ?? '';
};

// 審判の知らせ：最後のぶつかりを、自分から見た結果で返す。自分が次の手を指したら消える
export function refereeFrom(view) {
    for (let i = view.events.length - 1; i >= 0; i--) {
        const event = view.events[i];
        if (event.type === 'clash') {
            const outcome = event.seat === view.you ? event.outcome : { win: 'lose', lose: 'win', tie: 'tie' }[event.outcome];
            return { outcome, name: ownName(view, event) };
        }
        if (event.type === 'move' && event.seat === view.you) return null;
    }
    return null;
}

// 記録の行。マスは自分の向き（上の席は180度回す）にして、ぶつかった行には自分の駒の種類を添える
export function logLines(view) {
    const flip = (text) => (view.you === 1
        ? text.replace(/(\d+)列(\d+)段/g, (_, c, r) => `${COLS + 1 - c}列${ROWS + 1 - r}段`)
        : text);
    let left = view.clashes.length;
    const lines = [];
    for (let i = view.logs.length - 1; i >= 0; i--) {
        let text = flip(view.logs[i]);
        if (view.logs[i].includes('にぶつかる。審判：')) {
            const clash = view.clashes[--left];
            const name = clash && view.you !== null ? ownName(view, clash) : '';
            if (name) text += `（あなたの${name}）`;
        }
        lines.push(text);
    }
    return lines.reverse();
}
