/**
 * プレイヤーから見るビュー（JSON にできる形）
 * ヤッツィーには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * 手番の人が振ったあとは、記入できる欄と、そこに書いたときの点数（先読み）を入れる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { ROLLS, pointsFor, totalsOf, isJoker, sheetsOf } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    const current = over ? null : game.players[game.turn];
    const rolled = !over && game.hasRolled();
    // 列ごとの、記入できる欄と点数
    const columnOptions = Array.from({ length: game.columns }, (_, i) => (rolled
        ? Object.fromEntries(game.legal(i).map(c => [c, pointsFor(sheetsOf(current)[i], game.dice, c)]))
        : {}));
    const jokers = Array.from({ length: game.columns }, (_, i) => rolled && !game.options.inOrder && isJoker(sheetsOf(current)[i], game.dice));
    return {
        you: seat,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            scores: { ...p.scores },
            ...(p.sheets && { sheets: p.sheets.map(s => ({ ...s })) }),
            yahtzeeBonus: p.yahtzeeBonus,
            ...(game.options.handoff && { handoffUsed: p.handoffUsed }),
            ...(game.options.maxi && { saved: p.saved }),
            totals: totalsOf(p)
        })),
        turn: over ? null : game.turn,
        round: game.round,
        rounds: game.rounds,
        columns: game.columns,
        ...(game.options.inOrder && { inOrder: true }),
        ...(game.options.maxi && { maxi: true }),
        ...(game.options.handoff && { handoff: true, take: game.canTake() ? [...game.lastDice] : null }), // take：手番の人がもらえる出目
        dice: [...game.dice],
        kept: [...game.kept],
        rollsLeft: game.rollsLeft,
        rolls: over ? ROLLS : game.turnRolls(),
        rolled,
        options: columnOptions[0],   // { 欄: { points, bonus } }（1列目）。振る前と終わったあとは空
        joker: jokers[0],
        ...(game.columns > 1 && { columnOptions, jokers }),
        phase: game.phase,
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
