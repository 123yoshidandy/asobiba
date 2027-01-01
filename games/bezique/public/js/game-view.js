/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札（場に出していない札）は本人だけ（相手は枚数）。山札の中身は見せない（表向きの切り札だけ見える）
 * - 出された札・場に宣言したメルドの札・点・取ったブリスクの数は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは4件まで）
const RECENT_EVENTS = 16;

// 配りの結果に添える、勝ちの条件の文。2人とも目標以上の同点なら、続く理由を出す
export function dealGoalText(scores, target) {
    const tied = scores[0] === scores[1] && scores[0] >= target;
    return tied ? '同点なので、次の配りへ進みます' : `先に ${target} 点に着いた人の勝ちです`;
}

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        meld: mine ? game.meldFor(seat) : [],
        winners: [...game.winners],
        lastDeal: game.lastDeal ? structuredClone(game.lastDeal) : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// イベントに付いている全員の手札は、本人の分だけにする
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}

// CPU の読み用の軽いビュー（ログ・イベントなし）
export function cpuView(game, seat) {
    return {
        you: seat,
        ...game.publicState(),
        hand: [...game.players[seat].hand],
        legal: game.legalFor(seat),
        meld: game.meldFor(seat)
    };
}
