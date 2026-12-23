/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ちんちろりんには伏せる情報がない（サイコロも賭け点も全員に見える）ので、だれから見ても同じ中身になる（you だけが違う）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { betLimit, betChoices, MAX_ROLLS } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    const mine = seat === null ? null : game.players[seat];
    return {
        you: seat,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, points: p.points, out: p.out })),
        round: game.round,
        rounds: game.options.rounds,
        parent: game.parent,
        order: [...game.order],
        phase: game.phase,                 // bet・double・roll・choice・settled・end
        bets: { ...game.bets },            // 席 → 賭け点（倍賭けしたら2倍の額）
        doubled: { ...game.doubled },      // 席 → 倍賭けするか
        hands: structuredClone(game.hands), // 席 → 決まった役
        roller: game.roller,               // 今振る人（なければ null）
        rolls: game.rolls,                 // 今振っている人が振った回数
        maxRolls: MAX_ROLLS,
        current: game.current ? { ...game.current } : null, // choice のときの、いまの出目
        last: game.last ? structuredClone(game.last) : null, // 最後の1振り
        summary: game.summary ? structuredClone(game.summary) : null, // 回の精算
        actors: game.actors(),             // いま操作が必要な人
        canDouble: seat === null ? false : game.canDouble(seat),
        myLimit: mine ? betLimit(mine.points) : 0,
        myChoices: mine ? betChoices(mine.points) : [],
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
