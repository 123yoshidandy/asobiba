/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手札は本人だけ（ほかの人は枚数）。山札は枚数と、一番下の切り札の1枚だけ
 * - 5人の相棒は、呼んだ札が出るまで、その札を持つ本人（と終わったあと）にしか見せない
 * - 場の札・出し終わった札・取った点は全員に見せる
 * 画面と CPU はこのビューだけを見る。オンライン対戦では、このビューをそのまま各端末に送る
 */

// seat：見る人の席（null なら観戦者）
// 見る人が知っている宣言の様子。partner は、分かる人にだけ入れる
function callView(game, seat) {
    const { bid, bidder, passed, history, card, partner, revealed } = game.call;
    const known = revealed || game.phase === 'end' || (partner !== null && seat === partner);
    return { bid, bidder, passed: [...passed], history: history.map(h => ({ ...h })), card, partner: known ? partner : null, revealed };
}

export function createGameView(game, seat, { since = 0 } = {}) {
    const mine = seat !== null && seat !== undefined;
    return {
        ...(game.call && { call: callView(game, mine ? seat : null) }),
        you: mine ? seat : null,
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU, count: p.hand.length, points: p.points, tricks: p.tricks })),
        phase: game.phase,
        turn: game.turn,
        first: game.first,
        ply: game.commands.length,
        trump: game.trump,
        trumpCard: game.trumpCard,
        trumpInDeck: game.deck.length > 0,
        deckCount: game.deck.length,
        trick: structuredClone(game.trick),
        lastTrick: structuredClone(game.lastTrick),
        trickNo: game.trickNo,
        gone: [...game.gone],
        teamPoints: game.teamPoints(),
        hand: mine ? [...game.players[seat].hand] : [],
        legal: mine ? game.legalFor(seat) : [],
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length
    };
}
