/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - ほかの席のベットは、玉が回るまで入れない。シード・CPU の強さは入れない
 * - lastBets は、見る人自身の前回の賭け（「前回と同じ」に使う）。myBets は、見る人自身の今回の賭け（ベットの段階でも見える）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

const NO_LEGAL = { bet: null, next: false, quit: false };

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        legal: mine ? game.legalFor(seat) : { ...NO_LEGAL },
        lastBets: mine ? game.players[seat].lastBets.map(b => ({ ...b })) : [],
        myBets: mine ? game.players[seat].bets.map(b => ({ ...b })) : [],
        ranking: game.isOver() ? game.ranking() : [],
        winners: [...game.winners],
        moves: game.commands.length,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? structuredClone(since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events) : []
    };
}
