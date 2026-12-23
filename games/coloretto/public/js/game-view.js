/**
 * プレイヤーから見てよい情報だけを集めたビュー（JSON にできる形）
 * - 山札の並びは入れず、枚数だけ（最後のラウンドのカードがどこにあるかも見せない）
 * - 集めたカード・列・引いたカードは表向きなので全部見せる。各自の得点の見込みも入れる
 * 画面はビューだけを見て描く。オンライン対戦では、このビューをそのまま各端末に送る
 */

import { SCORE_TABLES, ROW_LIMIT } from './game.js';

// seat：見る人の席（null なら観戦者）。since：このログの数より後だけを送る。events：演出用のイベントを入れるか
export function createGameView(game, seat, { since = 0, events = true } = {}) {
    return {
        you: seat,
        colors: [...game.colors],
        table: game.options.table,
        players: game.players.map(p => {
            const best = game.scoreOf(p);
            return {
                id: p.id,
                name: p.name,
                isCPU: p.isCPU,
                counts: { ...p.counts },
                jokers: p.jokers,
                plus2: p.plus2,
                took: p.took,
                score: best.score,
                positive: best.positive,
                jokerAssignment: best.jokerAssignment
            };
        }),
        rows: game.rows.map(row => ({ cards: [...row.cards], taken: row.taken })),
        deckCount: game.deck.length,
        pending: game.pending,
        round: game.round,
        lastRound: game.lastRound,
        current: game.current,
        phase: game.phase,
        winners: [...game.winners],
        results: game.results ? structuredClone(game.results) : null,
        logs: game.logs.slice(Math.max(0, since - (game.logDropped || 0))),
        logCount: (game.logDropped || 0) + game.logs.length,
        events: events ? structuredClone(game.events) : []
    };
}

// 出来事から、今のラウンドと直前のラウンドの列を組み立てる（by は列を取った席）。画面の表示にだけ使う
export function roundRows(events, count) {
    const empty = () => Array.from({ length: count }, () => ({ cards: [], taken: false, by: null }));
    let current = empty();
    let previous = null;
    events.forEach(event => {
        if (event.type === 'roundEnd') {
            previous = current;
            current = empty();
        } else if (event.type === 'place') {
            current[event.row]?.cards.push(event.card);
        } else if (event.type === 'take' && current[event.row]) {
            Object.assign(current[event.row], { taken: true, by: event.seat, cards: [...event.cards] });
        }
    });
    return { current, previous };
}

// 列を押したのに何もできない理由（できるなら null）。phase は自分の手番の 'play'（取る）か 'place'（置く）
export function rowBlock(row, phase) {
    if (row.taken) return 'この列はもう取られています';
    if (phase === 'place') return row.cards.length >= ROW_LIMIT ? `${ROW_LIMIT}枚の列には置けません` : null;
    return row.cards.length === 0 ? '札のない列は取れません' : null;
}

// 終局の内訳：色ごとの点（プラスの3色はそのまま、ほかはマイナス）。counts はジョーカーを数えたあとの枚数
export function scoreParts({ counts, positive }, table) {
    const points = SCORE_TABLES[table] ?? SCORE_TABLES.brown;
    return Object.entries(counts ?? {}).filter(([, n]) => n > 0)
        .map(([color, n]) => ({ color, points: points[Math.min(n, 6)] * (positive.includes(color) ? 1 : -1) }))
        .sort((a, b) => b.points - a.points);
}
