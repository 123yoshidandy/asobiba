/**
 * 指揮で勝ち抜きの相手に勝った印。手伝いなしで勝ったときだけ残す（星・しばりの保存とは別）
 */

import { STAGES, BASE_COUNT } from './stages.js';
import { normalizeTactic } from './rules.js';
import { loadJson, saveJson } from './safe-storage.js';

export const COMMAND_MARK_KEY = 'thirdforce.command';

// 印の付いたステージの id の列。壊れた値・いない id は、ないものとして読む
export function loadMarks() {
    const done = loadJson(COMMAND_MARK_KEY, null)?.done;
    return Array.isArray(done) ? STAGES.filter((s) => done.includes(s.id)).map((s) => s.id) : [];
}

// 対戦の相手がどのステージかは、戦術の中身で決める（「続きから」でも分かる。組み込みの相手なら null）
export function stageOfFoe(tactic) {
    const target = JSON.stringify(normalizeTactic(tactic));
    return STAGES.find((s) => JSON.stringify(normalizeTactic(s.tactic)) === target)?.id ?? null;
}

// 対戦が終わったときに呼ぶ。指揮で勝ったら印を残し、結果に添える文を返す（再生は mode が replay なので何もしない）
export function markResult(mode, record, won) {
    const id = mode === 'command' && won && record.manual ? stageOfFoe(record.tactics[1]) : null;
    if (!id) return '';
    const done = loadMarks();
    if (record.manual.help) return done.includes(id) ? '' : '手伝いなしで勝つと、この相手に指揮の印が付きます';
    if (!done.includes(id)) saveJson(COMMAND_MARK_KEY, { v: 1, done: [...done, id] });
    return 'この相手に、指揮の印が付きました';
}

// 一覧に出す数。分母はしばりと同じ。1人も突破も指揮で勝ってもいなければ null
export function markTally(done, progress, upper) {
    const list = upper ? STAGES : STAGES.slice(0, BASE_COUNT);
    const count = list.filter((s) => done.includes(s.id)).length;
    if (!count && !list.some((s) => progress[s.id])) return null;
    return { done: count, total: list.length };
}
