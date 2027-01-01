/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * 相手の手札・両方の山札とセットカードは枚数だけ。山札の上を見ている間の札は、見ている人にだけ出す。シードは入れない
 * 画面と CPU はビューだけを見る。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { canPlayEvent, skillCards } from './match.js';

export function createGameView(game, seat, { since = 0 } = {}) {
    const m = game.match;
    const mine = seat === null || seat === undefined ? null : seat;
    const acting = mine !== null && m.turn === mine && !m.over;   // 選ぶ中身は、選ぶ人にだけ渡す
    return structuredClone({
        you: mine,
        phase: game.phase,
        wait: m.wait,
        turn: m.turn,
        first: m.first,
        actors: game.actors(),
        set: m.set,
        turns: m.turns,
        op: m.op,
        mods: m.mods,
        now: m.now,
        shut: m.shut,
        queue: m.queue,
        choice: acting ? m.choice : null,
        skillCards: acting && m.wait === 'skill' ? skillCards(m, m.queue[0]) : null,
        playable: acting && m.wait === 'free' ? [...new Set(m.sides[mine].hand.filter(code => canPlayEvent(m, code)))] : [],
        shown: m.shown,
        sealed: m.sealed,
        debt: m.debt,
        judge: m.judge,
        look: mine !== null && m.wait === 'look' && m.turn === mine ? m.sides[mine].deck.slice(0, m.look) : [],
        hand: mine === null ? [] : m.sides[mine].hand,
        winners: game.winners,
        // 自分で組んだデッキの中身は、持ち主だけに渡す
        myDeck: mine === null ? null : game.lists[mine],
        deckPending: game.pending,
        players: game.players.map(p => {
            const side = m.sides[p.id];
            return {
                id: p.id, name: p.name, isCPU: p.isCPU, deckKey: game.decks[p.id], deckLabel: game.deckLabel(p.id),
                handCount: side.hand.length, deckCount: side.deck.length, setCount: side.sets.length,
                court: side.court, wing: side.wing, drop: side.drop, events: side.events, next: side.next
            };
        }),
        plays: game.plays,
        logs: game.logs.slice(Math.max(0, since - game.logDropped)),
        logCount: game.logTotal,
        steps: game.commands.length
    });
}
