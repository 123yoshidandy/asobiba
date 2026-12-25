/**
 * その席から見てよい情報だけのビュー（JSON にできる形）
 * - 動物の札、せりの値、お金の札の枚数は全員に見せる
 * - お金の内訳と合計は本人だけ。山札の並びは出さない（枚数だけ）
 * - 持ちかけの伏せた札の中身は、比べるまで出した本人だけ、比べたあとも当事者2人だけ
 * seat が null なら観戦者
 */

import { scoreOf, total, STEP } from './game.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const actor = seat !== null && game.actors().includes(seat);
    const trade = game.trade && {
        from: game.trade.from, to: game.trade.to, animal: game.trade.animal, cards: game.trade.offer.length,
        ...(seat === game.trade.from ? { offer: [...game.trade.offer] } : {})
    };
    let lastTrade = null;
    if (game.lastTrade) {
        const { offer, counter, ...open } = game.lastTrade;
        const party = seat !== null && (seat === open.from || seat === open.to);
        lastTrade = {
            ...open, offerCards: offer.length, counterCards: counter ? counter.length : null,
            ...(party ? { offer: [...offer], counter: counter && [...counter] } : {})
        };
    }
    let options = null;
    if (actor && game.phase === 'turn') options = { auction: game.deck.length > 0, trades: game.tradeOptions(seat) };
    if (actor && game.phase === 'bid') {
        const min = game.lot.high + STEP;
        const max = total(game.players[seat].money);
        options = { range: max >= min ? { min, max: max - (max % STEP) } : null };
    }
    if (actor && game.phase === 'decide') options = { keep: total(game.players[seat].money) >= game.lot.high };
    return {
        you: seat,
        phase: game.phase,
        turn: game.turn,
        actor: game.actors()[0] ?? null,
        deckLeft: game.deck.length,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, animals: [...p.animals], moneyCards: p.money.length, score: scoreOf(p.animals),
            ...(p.id === seat ? { money: [...p.money] } : {})
        })),
        lot: game.lot && { animal: game.lot.animal, high: game.lot.high, leader: game.lot.leader, active: [...game.lot.active] },
        trade,
        lastSale: game.lastSale && { ...game.lastSale },
        lastTrade,
        options,
        winners: [...game.winners],
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
