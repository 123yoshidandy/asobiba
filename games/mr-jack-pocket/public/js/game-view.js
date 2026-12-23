/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * オンライン対戦では、このビューをそのまま各端末に送る（隠す役目もここで持つ）
 * - ジャックの正体と、ジャック側が引いたアリバイカードは、ジャック側にだけ入れる（刑事側には枚数だけ）
 * - アリバイの山は枚数だけ（並びは入れない）
 * - 盤・刑事・行動タイル・刑事側が引いたアリバイ・目撃で得た砂時計は全員に見せる
 * - 終わったら、ジャックの正体と全部のカードを見せる
 * - シードと CPU の迷いに使う値（cpuSalt）は入れない
 * ビューの席の番号（you・answering・players・winner・出来事の seat と winner）は役の順（0：ジャック側、1：刑事側）。画面と CPU は役だけを考えればよい
 */

import { SUSPECTS } from './data.js';

const HOURS = Object.fromEntries(SUSPECTS.map(s => [s.key, s.hourglasses]));

// ジャック側が席1の対局は、席の順で作ったビューを役の順に直す（0と1を入れ替える）
function inRoleOrder(view) {
    const other = (seat) => (seat === 0 || seat === 1 ? 1 - seat : seat);
    return {
        ...view,
        you: other(view.you),
        answering: view.answering.map(other),
        players: [view.players[1], view.players[0]].map((p, id) => ({ ...p, id })),
        winner: other(view.winner),
        events: view.events.map(e => ({
            ...e,
            ...('seat' in e ? { seat: other(e.seat) } : {}),
            ...('winner' in e ? { winner: other(e.winner) } : {})
        }))
    };
}

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const jackSide = over || seat === game.jackSeat;
    const view = {
        you: seat,
        round: game.round,
        pick: game.pick,
        phase: game.phase,
        answering: game.actors(),
        players: game.players.map(p => ({ id: p.id, name: p.name, isCPU: p.isCPU })),
        tiles: game.tiles.map(t => ({ ...t })),
        detectives: { ...game.detectives },
        tokens: game.tokens.map(t => ({ ...t })),
        rotated: [...game.rotated],
        deckCount: game.deck.length,
        detectiveCards: [...game.detectiveCards],
        jackCardCount: game.jackCards.length,
        jackCards: jackSide ? [...game.jackCards] : null,
        hourglasses: game.hourglasses,
        totalHourglasses: jackSide ? game.hourglasses + game.jackCards.reduce((s, k) => s + HOURS[k], 0) : null,
        jack: jackSide ? game.jack : null,
        lastWitness: game.lastWitness ? structuredClone(game.lastWitness) : null,
        standoff: game.standoff,
        winner: game.winner,
        endReason: game.endReason,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: game.events.map(e => structuredClone(e))
    };
    return game.jackSeat ? inRoleOrder(view) : view;
}
