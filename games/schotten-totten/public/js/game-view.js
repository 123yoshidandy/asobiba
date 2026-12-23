/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 相手の手札は枚数だけ。戦術カードは裏の絵柄が違うので、そのうち何枚が戦術カードかは見せる
 * - 山札は枚数だけ。新兵募集で引いたカードと、引いたカードは本人にだけ見せる
 * - claimable：見る人が今主張できる石（場に出ているカードだけで判定するので、隠れた情報は漏れない）
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { isTactic, stoneSize } from './game.js';
import { bestFormation } from './formation.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    return {
        you: seat,
        tactics: game.options.tactics,
        handSize: game.handSize,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            handCount: p.hand.length,
            tacticsInHand: p.hand.filter(isTactic).length,
            hand: p.id === seat ? [...p.hand] : null,
            tacticsPlayed: p.tacticsPlayed,
            jokerPlayed: p.jokerPlayed,
            stones: game.stones.filter(s => s.owner === p.id).length
        })),
        stones: game.stones.map(stone => ({
            sides: stone.sides.map(side => side.map(x => ({ ...x }))),
            modes: [...stone.modes],
            completed: [...stone.completed],
            owner: stone.owner,
            size: stoneSize(stone),
            strengths: stone.sides.map(side => (side.length >= stoneSize(stone) ? bestFormation(side, stoneSize(stone), undefined, stone.modes.includes('blind')) : -1))
        })),
        claimable: seat === null ? [] : game.stones.map((_, i) => i).filter(i => game.claimCheck(seat, i) === true),
        canPlaceClan: seat === null ? false : game.canPlaceClan(seat),
        // 自分の側がそろったのに主張できない石の理由（場に出ているカードだけの判定）
        claimReasons: seat === null ? {} : Object.fromEntries(game.stones.flatMap((stone, i) => {
            if (stone.owner !== null || stone.sides[seat].length < stoneSize(stone)) return [];
            const check = game.claimCheck(seat, i);
            return check === true ? [] : [[i, check]];
        })),
        discards: [...game.discards],
        deckCount: game.deck.length,
        tacticDeckCount: game.tacticDeck.length,
        current: game.current,
        actor: game.actor(),
        phase: game.phase,
        turn: game.turn,
        winner: game.winner,
        winReason: game.winReason,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => hideEvent(event, seat)) : []
    };
}

function hideEvent(event, seat) {
    if (event.seat === seat) return structuredClone(event);
    if (event.type === 'draw') return { ...event, card: event.from === 'tactic' ? 'tactic' : null };
    if (event.type === 'recruit') return { ...event, drawn: event.drawn.map(card => (isTactic(card) ? 'tactic' : null)) };
    if (event.type === 'return') return { ...event, cards: event.cards.map(card => (isTactic(card) ? 'tactic' : null)) };
    return structuredClone(event);
}

// 自分が最後に何かしたあとの、相手の手（出す・動かす・捨てさせる・取る。どれも全員に見える出来事だけ）
const SHOWN_MOVES = ['play', 'mode', 'strategist', 'banshee', 'traitor', 'recruit', 'pass', 'claim'];

export function rivalMoves(view) {
    const events = view.events;
    const mine = events.findLastIndex(e => e.seat === view.you);
    return events.slice(mine + 1).filter(e => e.seat !== view.you && SHOWN_MOVES.includes(e.type));
}

// 隣り合う3つを取って勝ったときの、その石の番号（1始まり）。なければ空
export function adjacentStones(view) {
    const owned = view.stones.map(s => s.owner === view.winner);
    const start = owned.findIndex((_, i) => i + 2 < owned.length && owned[i] && owned[i + 1] && owned[i + 2]);
    return start < 0 ? [] : [start + 1, start + 2, start + 3];
}
