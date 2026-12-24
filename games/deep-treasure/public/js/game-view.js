/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 山札（仲間・人物）の並びとシードは入れない。手持ちや招いた人物は、全員に見える情報
 */

import { scoreOf, payment } from './game.js';
import { lordById } from './lords.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const me = game.players[seat];
    return {
        you: seat ?? null,
        phase: game.phase,
        turn: game.turn,
        actors: game.actors(),
        goal: game.goal,
        closing: game.closing,
        deckCount: game.deck.length,
        lordLeft: game.lordDeck.length,
        market: game.market.map(id => ({ id, pay: me ? payment(me, lordById(id)) : null })),
        council: game.council.map(pile => pile.map(c => c.v)),
        dive: game.dive ? { count: game.dive.count, card: { ...game.dive.card }, price: game.dive.bought.length + 1 } : null,
        winners: [...game.winners],
        last: game.last ? { ...game.last } : null,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, total: p.total, pearls: p.pearls,
            hand: p.hand.map(c => ({ ...c })), lords: [...p.lords], score: scoreOf(p)
        })),
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal
    };
}
