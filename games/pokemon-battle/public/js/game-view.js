/**
 * プレイヤーに送るビュー（JSON にできる形）
 * 隠すのは、シードと乱数、編成の段階での相手の手持ち、相手の戦術ルール
 * sides と map は game と同じ形なので、rules.js の判定にそのまま渡せる
 */

import { MAX_ROUNDS } from './data.js';
import { attackOptions, key, isAttack } from './rules.js';

const RULE_TAG = /（(ルール\d+|おまかせ)）/;
// フェイズの始めに出る行（自分が動かした行ではない）
const PHASE_START = /(のこおりがとけた|はこおって動けない|は体がしびれて動けない)$/;

const unitView = (u, own) => ({
    ...u,
    types: [...u.types],
    stats: { ...u.stats },
    moves: [...u.moves],
    ...(u.stages ? { stages: { ...u.stages } } : {}),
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
        ...(game.ver >= 2 ? { ver: game.ver } : {}),
        map: structuredClone(game.map),
        players: game.players.map((p, i) => ({ name: p.name, isCPU: p.isCPU, ready: !!game.teams[i] })),
        sides: game.sides ? game.sides.map((side, s) => ({ units: side.units.map(u => unitView(u, s === seat)) })) : null,
        result: game.result ? { ...game.result, scores: [...game.result.scores], left: [...game.result.left] } : null,
        // 相手（観戦者には両方）の戦術ルールの番号は出さない
        logs: game.logs.filter(l => l.n > since).map(l => (l.seat === null || l.seat === seat ? { ...l } : { ...l, text: l.text.replace(RULE_TAG, '') })),
        logTotal: game.logTotal,
        events: game.events.map(e => ({ ...e, ...(e.from ? { from: { ...e.from }, to: { ...e.to } } : {}) }))
    };
}

// フェイズの終わりに能力が戻った行
const FADED = /の能力が戻った$/;

// 自分が最後に何かしたあとの、相手の技の行（古いビューの行には unit・target がないので出ない）
// 相手のルールの番号は出さない
export function rivalAttacks(view) {
    const lines = [];
    for (let i = view.logs.length - 1; i >= 0; i--) {
        const log = view.logs[i];
        if (log.text.startsWith('ターン ') || log.seat === null) continue;
        if (log.target === undefined && (PHASE_START.test(log.text) || FADED.test(log.text))) continue;
        if (log.seat === view.you) break;
        // 自分に使った技（まもる・回復・能力を上げる）の行は、unit だけを持つ
        if (log.unit !== undefined) lines.push({ unit: log.unit, target: log.target, text: log.text.replace(RULE_TAG, '') });
    }
    return lines.reverse();
}

// 押した相手への攻撃の下書き { target, to, move, exp }。今の行き先から届けばそこから、届かなければ届くマスへ動く。届かなければ null
export function planAttack(view, seat, sel, target) {
    // 技を選んでいなければ、ダメージを与える技のうち、いちばん効くもの
    const own = view.sides[seat].units[sel.unit].moves;
    const moves = sel.move === null ? own.map((id, m) => m).filter(m => isAttack(own[m])) : [sel.move];
    const usable = (o) => o.target === target && moves.includes(o.move);
    const here = attackOptions(view, seat, sel.unit, new Map([[key(sel.to), { ...sel.to, steps: 0 }]])).filter(usable);
    const near = here.sort((a, b) => b.exp - a.exp)[0];
    const far = near?.exp > 0 ? null : attackOptions(view, seat, sel.unit).filter(usable).sort((a, b) => b.exp - a.exp || a.steps - b.steps)[0];
    const pick = far && (!near || far.exp > 0) ? far : near;
    return pick ? { target, to: pick.to, move: pick.move, exp: pick.exp } : null;
}
