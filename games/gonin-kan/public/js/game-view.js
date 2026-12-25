/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）
 * - 関係（切り札のエースとジョーカーの持ち主）は、わかった人（ジョーカーか切り札のエースを出した人）と、ラウンドの終わりに全員が見える
 *   関係の本人には、相方がだれかも見える（partner）。無関係の人は、自分が無関係だとだけわかる
 * - 出されたトリック・取った点札の数・点は全員に見せる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// 出来事は1件ごとに盤面の写しを持ち、全部だと大きくなる。画面はまだ見ていない分しか使わないので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは6件まで）
// 結果の窓が読む roundEnd は終局の直前の出来事なので、この範囲に必ず入る
const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null;
    const kankei = mine && game.isKankei(seat);
    return {
        you: seat,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        played: [...game.played],
        history: game.history.map(h => ({ ...h, plays: h.plays.map(p => ({ ...p })) })),
        // 関係の本人だけが知っているもの：自分が関係であることと、相方
        youKankei: kankei,
        partner: kankei ? game.partnerOf(seat) : null,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札と、関係（本人と、その相方だけ）は、見てよい人の分だけを見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, kankei, ...rest } = event;
        const mine = seat !== null && kankei.includes(seat);
        return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]], youKankei: mine, partner: mine ? kankei.find(s => s !== seat) : null };
    }
    return structuredClone(event);
}
