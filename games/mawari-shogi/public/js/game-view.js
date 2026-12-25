/**
 * プレイヤーから見るビュー（JSON にできる形）
 * まわり将棋には伏せる情報がないので、だれから見ても同じ中身になる（you だけが違う）
 * シードは入れない（先の出目が分かってしまうため）
 */

import { RULE_IDS } from './course.js';

// 対戦の途中（since が正）に送る出来事の数。1回の操作で起きる出来事（最大12件ほど）より多くする
export const RECENT_EVENTS = 16;

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る
export function createGameView(game, seat, { since = 0 } = {}) {
    const over = game.isOver();
    const events = since > 0 ? game.events.slice(-RECENT_EVENTS) : game.events;
    return {
        you: seat,
        course: game.options.course,
        rules: Object.fromEntries(RULE_IDS.map(id => [id, game.options[id]])),
        ranks: [...game.ranks],
        goal: game.goal,
        players: game.players.map(p => ({
            id: p.id, name: p.name, isCPU: p.isCPU, home: p.home, progress: p.progress,
            pos: game.posOf(p), rank: game.rankOf(p), asleep: p.asleep, turns: p.turns
        })),
        turn: over ? null : game.turn,
        round: game.round,
        maxRounds: game.maxRounds,
        phase: game.phase,
        lastThrow: game.lastThrow ? structuredClone(game.lastThrow) : null,
        winners: [...game.winners],
        capped: game.capped,
        results: over ? game.results() : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: game.logTotal,
        events: events.map(event => structuredClone(event))
    };
}
