/**
 * プレイヤーに送るビュー（JSON にできる形）
 * 隠すのは、シードと乱数、編成の段階での相手の手持ち、相手の戦術ルール
 * sides と map は game と同じ形なので、rules.js の判定にそのまま渡せる
 */

import { MAX_ROUNDS } from './data.js';
import { attackOptions, key } from './rules.js';

const unitView = (u, own) => ({
    ...u,
    types: [...u.types],
    stats: { ...u.stats },
    moves: [...u.moves],
    rules: own ? u.rules.map(r => ({ ...r })) : null
});

export function createGameView(game, seat, { since = 0 } = {}) {
    return {
        you: seat,
        phase: game.phase,
        current: game.current,
        first: game.first,
        round: game.round,
        maxRounds: MAX_ROUNDS,
        actors: game.actors(),
        map: { id: game.map.id, name: game.map.name, blocks: game.map.blocks.map(b => [...b]) },
        players: game.players.map((p, i) => ({ name: p.name, isCPU: p.isCPU, ready: !!game.teams[i] })),
        sides: game.sides ? game.sides.map((side, s) => ({ units: side.units.map(u => unitView(u, s === seat)) })) : null,
        result: game.result ? { ...game.result, scores: [...game.result.scores], left: [...game.result.left] } : null,
        logs: game.logs.filter(l => l.n > since).map(l => ({ ...l })),
        logTotal: game.logTotal,
        events: game.events.map(e => ({ ...e, ...(e.from ? { from: { ...e.from }, to: { ...e.to } } : {}) }))
    };
}

// 自分が最後に何かしたあとの、相手の攻撃の行（古いビューの行には unit・target がないので出ない）
// 相手のルールの番号は出さない
export function rivalAttacks(view) {
    const lines = [];
    for (let i = view.logs.length - 1; i >= 0; i--) {
        const log = view.logs[i];
        if (log.text.startsWith('ターン ') || log.seat === null) continue;
        if (log.seat === view.you) break;
        if (log.target !== undefined) lines.push({ unit: log.unit, target: log.target, text: log.text.replace(/（(ルール\d+|おまかせ)）/, '') });
    }
    return lines.reverse();
}

// 押した相手への攻撃の下書き { target, to, move, exp }。今の行き先から届けばそこから、届かなければ届くマスへ動く。届かなければ null
export function planAttack(view, seat, sel, target) {
    const moves = sel.move === null ? [0, 1] : [sel.move];
    const usable = (o) => o.target === target && moves.includes(o.move);
    const here = attackOptions(view, seat, sel.unit, new Map([[key(sel.to), { ...sel.to, steps: 0 }]])).filter(usable);
    const pick = here.sort((a, b) => b.exp - a.exp)[0]
        ?? attackOptions(view, seat, sel.unit).filter(usable).sort((a, b) => b.exp - a.exp || a.steps - b.steps)[0];
    return pick ? { target, to: pick.to, move: pick.move, exp: pick.exp } : null;
}
