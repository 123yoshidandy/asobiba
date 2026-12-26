/**
 * 勝ち抜きの本番の3戦に全勝した戦術の、いちばん少ない行数の記録（相手ごと）
 * 行数は、切ってある行を除いて数える（一度も動かない行は数える）。同じ行数なら、前のものを残す
 */

import { STAGES } from './stages.js';
import { encodeTactic, decodeTactic } from './codec.js';
import { loadJson, saveJson } from './safe-storage.js';

export const MIN_KEY = 'thirdforce.minlines';

export const activeLines = (tactic) => tactic.rules.filter((l) => l.on !== false).length;

// { ステージの id: { n, code, tactic } }。壊れた値・いない id は、ないものとして読む
export function loadMinLines() {
    const best = loadJson(MIN_KEY, null)?.best;
    const out = {};
    if (!best || typeof best !== 'object') return out;
    for (const { id } of STAGES) {
        try {
            const { n, code } = best[id];
            const tactic = decodeTactic(code);
            if (n > 0 && activeLines(tactic) === n) out[id] = { n, code, tactic };
        } catch { /* 読めない記録は捨てる */ }
    }
    return out;
}

// 全勝したときに呼ぶ。少なくなった（または初めての）ときだけ残して { n, before } を返す。before は前の行数（なければ null）
export function recordMinLines(id, tactic) {
    const best = loadMinLines();
    const n = activeLines(tactic);
    if (!n || (best[id] && best[id].n <= n)) return null;
    const before = best[id]?.n ?? null;
    best[id] = { n, code: encodeTactic(tactic) };
    saveJson(MIN_KEY, { v: 1, best: Object.fromEntries(Object.entries(best).map(([key, v]) => [key, { n: v.n, code: v.code }])) });
    return { n, before };
}
