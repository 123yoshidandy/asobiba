/**
 * 見る人ごとの見え方
 * ハイブには隠す情報がない。見る人の手番なら、通る手の一覧も付ける（画面で、置ける場所・動かせる先を出すため）
 * seat が null なら観戦者
 */

import { queenSurround, positionKey } from './rules.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const s = game.state;
    const mine = seat !== null && game.current === seat;
    return {
        seat,
        current: game.current,
        first: game.first,
        ply: game.commands.filter(c => c.command.type !== 'timeout').length,   // 何手目の局面か（終局のあとの見返し）
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, color: p.color,
            hand: { ...s.hands[p.color] },
            turns: s.turns[p.color],
            surround: queenSurround(s.board, p.color)
        })),
        board: Object.fromEntries(Object.entries(s.board).map(([k, stack]) => [k, stack.map(p => ({ ...p }))])),
        // 今の局面が出た回数（引き分けの予告に使う）
        repeat: s.history[positionKey(s)] ?? 0,
        lastMoved: s.lastMoved,
        frozen: s.frozen,
        options: { ...game.options },
        actions: mine ? game.legalActions().map(a => ({ ...a })) : [],
        over: game.isOver(),
        winner: game.winner,
        result: s.result ? { ...s.result } : null,
        logs: [...game.logs],
        events: game.events.filter(e => e.seq > since).map(e => ({ ...e })),
        eventSeq: game.eventSeq,
        lastError: game.lastError
    };
}

// 引き分けが近いことの知らせ（なければ空。repeat のないビューでは出さない）
export function drawNotice(view) {
    return !view.over && view.repeat >= 2 ? '同じ局面が2回目（もう1回で引き分け）' : '';
}
