/**
 * プレイヤーから見てよい情報だけのビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。伏せた6枚は、切り札を除いて本人だけ
 * - ガルド・サンとガルド・コントルの場の6枚は、配りが終わるまでだれにも見せない
 * - 種と操作の記録は入れない
 */

// 出来事は1件ごとに盤面の写しを持つので、対戦の途中（since が正）は新しい側だけを送る（1手で起きるのは6件まで）
const RECENT_EVENTS = 16;

export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const mine = seat !== null && seat !== undefined && Boolean(game.players[seat]);
    const taker = mine && game.contract?.seat === seat;
    return {
        you: mine ? seat : null,
        ...game.publicState(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        canPoignee: mine ? game.canPoignee(seat) : false,
        discards: taker ? [...game.discards] : [],
        tricksDone: game.tricksDone.map(t => ({ plays: t.plays.map(p => ({ ...p })), winner: t.winner, led: t.led })),
        lastHand: structuredClone(game.lastHand),
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? (since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events).map(event => hideEvent(event, mine ? seat : null)) : []
    };
}

// 出来事の全員の手札は、本人の分だけにする（場の6枚を取る added は、全員に見せる決まり）
function hideEvent(event, seat) {
    const { hands, ...rest } = event;
    return { ...structuredClone(rest), hand: seat === null ? [] : [...hands[seat]] };
}
