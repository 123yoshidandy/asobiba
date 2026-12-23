/**
 * プレイヤーから見るビュー（JSON にできる形）
 * シャット・ザ・ボックスには伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * サイコロを振ったあとは、伏せられる札の組み合わせ（combos）を入れる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る（シードは入れない）
 */

import { TILES, canRollOne } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    const over = game.isOver();
    const picking = !over && game.phase === 'pick';
    return {
        you: seat,
        players: game.players.map(p => ({
            id: p.id,
            name: p.name,
            isCPU: p.isCPU,
            scores: [...p.scores],
            total: p.scores.reduce((s, n) => s + n, 0)
        })),
        turn: over ? null : game.turn,
        round: game.round,
        rounds: game.rounds,
        tiles: TILES,
        open: [...game.open],         // 手番の人の、起きている札
        dice: [...game.dice],         // 最後に振った目（振る前は空）
        total: game.total(),
        canRollOne: !over && game.phase === 'roll' && canRollOne(game.open),
        combos: picking ? game.combos() : [],
        lastTurn: game.lastTurn ? structuredClone(game.lastTurn) : null,
        phase: game.phase,
        winners: [...game.winners],
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? game.events.map(event => structuredClone(event)) : []
    };
}
