/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 手牌は本人だけ。ほかの人は枚数だけ（和了やテンパイで見せる手は、局の結果に入る）
 * - 牌山の並びと王牌は見せない。見えているドラ表示牌だけ（裏ドラは、立直で和了した局の結果に入る）
 * - 透ける牌の遊び方では、ほかの人の手牌と山のうち、透ける牌だけを足す。透けない牌は枚数と山の中の位置（null）だけが分かる（王牌は見せない）
 * 画面と CPU は、このビューだけを見て決める
 */

import { toCounts, kindOf, isClear, SANMA_ABSENT } from './tiles.js';
import { waitsOf } from './shanten.js';
import { evaluateWin } from './scoring.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    if (game.seventeen) return game.viewFor(seat ?? null, { since, events });
    const h = game.h;
    const me = seat ?? null;
    const view = {
        you: me,
        ...(game.sanma ? { sanma: true } : {}),
        // clearWall は、次にツモる牌から順
        ...(game.clear ? { clear: true, clearWall: [...h.wall].reverse().map(id => (isClear(id) ? id : null)) } : {}),
        phase: game.phase,
        length: game.options.length,
        round: { ...game.round },
        dealer: game.dealer,
        roundWind: game.roundWind,
        handNo: game.handNo,
        wallCount: h.wall.length,
        doraIndicators: game.doraIndicators(),
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            score: p.score,
            seatWind: game.seatWind(p.id),
            riichi: h.riichi[p.id],
            riichiPending: h.riichiPending?.seat === p.id,
            handCount: h.hands[p.id].length,
            hand: p.id === me ? [...h.hands[p.id]].sort((a, b) => a - b) : null,
            drawn: p.id === me ? h.drawn : null,
            ...(game.clear && p.id !== me ? { clearHand: h.hands[p.id].filter(isClear).sort((a, b) => a - b) } : {}),
            melds: structuredClone(h.melds[p.id]),
            discards: structuredClone(h.discards[p.id]),
            ...(game.sanma ? { nuki: [...h.nuki[p.id]] } : {})
        })),
        turn: game.phase === 'turn' || game.phase === 'call' ? h.turn : null,
        // 自分の番で、ツモった牌があるか（鳴いたあとは false）
        drew: h.drawn !== null,
        call: game.phase === 'call' ? { tile: h.call.tile, from: h.call.from, kind: h.call.kind } : null,
        pendingKakan: h.pendingKakan ? { ...h.pendingKakan } : null,
        lastDiscard: h.lastDiscard ? { ...h.lastDiscard } : null,
        options: me !== null ? game.optionsFor(me) : null,
        // 鳴き・ロンを選んでいる席は、本人の options だけで伝える
        waiting: game.phase === 'call' ? [] : game.actors().filter(s => s !== me),
        me: me !== null ? waitInfo(game, me) : null,
        result: game.result ? structuredClone(game.result) : null,
        final: game.final ? structuredClone(game.final) : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => ({ ...event })) : []
    };
    view.seen = seenCounts(view);
    return view;
}

// 本人の待ち。noYaku は、ロンしようとしても役がない待ち
function waitInfo(game, seat) {
    if (game.h.hands[seat].length % 3 !== 1) return { waits: [], noYaku: [], furiten: false };
    const waits = game.waits(seat);
    return {
        waits,
        noYaku: waits.filter(kind => !evaluateWin(game.winContext(seat, kind * 4))),
        furiten: game.isFuriten(seat)
    };
}

// tile を切ったあとの待ち。left は見えていない枚数（本人に見えている牌だけで数える）
export function previewDiscard(view, tile) {
    const me = view.players[view.you];
    const rest = me.hand.filter(id => id !== tile);
    const held = toCounts([...rest, ...me.melds.flatMap(m => m.tiles), ...(me.nuki ?? [])]);
    const waits = waitsOf(toCounts(rest), me.melds.length, held);
    const discarded = new Set([...me.discards.map(d => kindOf(d.tile)), kindOf(tile)]);
    return {
        waits: waits.map(kind => ({ kind, left: Math.max(0, 4 - view.seen[kind]) })),
        furiten: waits.some(kind => discarded.has(kind))
    };
}

// 見えている牌の枚数（自分の手・全員の捨て牌と鳴き・ドラ表示牌）。CPU の安全度と受け入れの数に使う
function seenCounts(view) {
    const ids = [...view.doraIndicators];
    view.players.forEach(p => {
        if (p.hand) ids.push(...p.hand);
        ids.push(...(p.clearHand ?? []));
        p.discards.forEach(d => { if (!d.called) ids.push(d.tile); });
        p.melds.forEach(m => ids.push(...m.tiles));
        ids.push(...(p.nuki ?? []));
    });
    const counts = toCounts(ids);
    // 3人打ちで使わない牌は、残っていないものとして数える
    if (view.sanma) SANMA_ABSENT.forEach(kind => { counts[kind] = 4; });
    return counts;
}
