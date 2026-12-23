/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 相手の手札は枚数だけ。山札は枚数だけ。除いた1枚は見せない
 * - 相手の秘密と放棄は、使ったかどうかだけ。自分の分は中身も見せる
 * - ラウンドの終わりのイベント（roundEnd）で、両者の秘密のカードを公開する
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    return {
        you: seat,
        players: game.players.map(p => {
            const mine = p.id === seat;
            return {
                id: p.id,
                name: p.name,
                isCPU: p.isCPU,
                handCount: p.hand.length,
                hand: mine ? [...p.hand] : null,
                secretUsed: p.used.includes('secret'),
                secret: mine ? p.secret : null,
                discardUsed: p.used.includes('discard'),
                discards: mine ? [...p.discards] : null,
                placed: [...p.placed],
                used: [...p.used],
                points: p.points,
                geishas: p.geishas
            };
        }),
        favor: [...game.favor],
        deckCount: game.deck.length,
        pending: game.pending ? structuredClone(game.pending) : null,
        round: game.round,
        current: game.current,
        actor: game.actor(),
        phase: game.phase,
        winner: game.winner,
        history: structuredClone(game.history),
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

// 配った手札・引いたカード・秘密・放棄は、本人の分だけ見せる
function hideEvent(event, seat) {
    if (event.type === 'deal') {
        const { hands, ...rest } = event;
        return { ...structuredClone(rest), hand: seat === null ? null : [...hands[seat]] };
    }
    if (event.seat !== seat) {
        if (event.type === 'draw' || event.type === 'secret') return { ...event, card: null };
        if (event.type === 'discard') return { ...event, cards: null };
    }
    return structuredClone(event);
}

// 自分の贈り物・競争から相手が取ったあと、自分が次に行動するまでの { picker, taken, received }（差し出した札は公開の情報）
export function lastPick(view) {
    const events = view.events;
    const at = events.findLastIndex(e => e.type === 'pick' && e.from === view.you);
    if (at < 0 || events.slice(at + 1).some(e => e.type === 'deal' || (e.seat === view.you && ['secret', 'discard', 'offer', 'pick'].includes(e.type)))) return null;
    const pick = events[at];
    return { picker: pick.seat, taken: pick.mine, received: pick.theirs };
}

// ラウンドの結果で、芸者ごとの印の動き（'kept'：同じ枚数で前のまま、'moved'：移った、''）
export function favorNote(result, g) {
    if (result.favorBefore && result.favorBefore[g] !== result.favor[g]) return 'moved';
    return result.favor[g] !== null && result.counts[0][g] === result.counts[1][g] ? 'kept' : '';
}
