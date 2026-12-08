/**
 * ゲームのルール（DOM に触れない純粋なロジック）
 * 操作の入口は applyCommand だけ。途中経過は「設定＋操作の記録」で持ち、replay で同じ局面を作り直す。
 *
 * 状態：{ mode, gen, startedAt, answers: [{ no, ts, by?, player? }]（答えた順。by はオンラインで答えた人の席、player は旧データから取り込んだ回答者名） }
 *   mode … 'gen'（1つの世代だけ）か 'all'（全世代）
 *   gen  … mode が 'gen' のときの世代（1〜9）
 * 操作：{ type: 'answer', no, ts, by?, player? }
 * 乱数は使わない（問題は図鑑の順）
 */

import { POKEDEX } from './pokedex.js';
import { buildNameIndex, normalizeName } from './normalize.js';

export const MODES = ['gen', 'all'];

const nameIndex = buildNameIndex(POKEDEX);
const byNo = new Map(POKEDEX.map(p => [p.no, p]));

export const pokemonOf = no => byNo.get(no) ?? null;

// 遊ぶ範囲のポケモン（図鑑の順）
export function targetsOf({ mode, gen }) {
    return mode === 'gen' ? POKEDEX.filter(p => p.gen === gen) : POKEDEX;
}

export function createGame({ mode = 'gen', gen = 1, startedAt = Date.now() } = {}) {
    return { mode: mode === 'all' ? 'all' : 'gen', gen: mode === 'all' ? 0 : gen, startedAt, answers: [] };
}

const inRange = (state, p) => state.mode === 'all' || p.gen === state.gen;
export const isAnswered = (state, no) => state.answers.some(a => a.no === no);
export const answeredSet = state => new Set(state.answers.map(a => a.no));

export function progress(state) {
    const total = targetsOf(state).length;
    return { done: state.answers.length, total };
}

export const isComplete = state => state.answers.length >= targetsOf(state).length;

// 入力を判定する。kind：empty（空）・unknown（見つからない）・out（範囲の外）・dup（回答済み）・ok
export function judge(state, raw) {
    if (!normalizeName(raw)) return { kind: 'empty' };
    const no = nameIndex.get(normalizeName(raw));
    if (!no) return { kind: 'unknown' };
    const p = byNo.get(no);
    if (!inRange(state, p)) return { kind: 'out', no, gen: p.gen };
    if (isAnswered(state, no)) return { kind: 'dup', no };
    return { kind: 'ok', no };
}

// 操作を適用する。状態は書き換えず、新しい状態を返す。ok が false のときは状態はそのまま
export function applyCommand(state, command) {
    if (command?.type === 'answer') {
        const p = byNo.get(command.no);
        if (!p || !inRange(state, p) || isAnswered(state, command.no)) return { state, ok: false };
        const entry = { no: command.no, ts: command.ts };
        if (command.by !== undefined) entry.by = command.by;
        if (command.player) entry.player = command.player;
        return { state: { ...state, answers: [...state.answers, entry] }, ok: true };
    }
    return { state, ok: false };
}

// 設定と操作の記録から、同じ局面を作り直す
export function replay(config, commands) {
    let state = createGame(config);
    for (const command of commands) state = applyCommand(state, command).state;
    return state;
}

// 次のおすすめ：まだ答えていない先頭の1匹。頭文字だけを教える
// 操作の形（type・no）も持つので、そのまま answer の操作として送れる（オンラインの試験が、席の次の一手に使う。席は見ない）
export function suggest(state) {
    const done = answeredSet(state);
    const p = targetsOf(state).find(item => !done.has(item.no));
    if (!p) return null;
    return { type: 'answer', no: p.no, initial: [...p.name][0], length: [...p.name].length, gen: p.gen };
}

// 世代ごとの進み具合（全世代モードの見出しに出す）
export function genProgress(state) {
    const done = answeredSet(state);
    const result = new Map();
    for (const p of targetsOf(state)) {
        const entry = result.get(p.gen) ?? { done: 0, total: 0 };
        entry.total += 1;
        if (done.has(p.no)) entry.done += 1;
        result.set(p.gen, entry);
    }
    return result;
}

// 履歴：新しい順
export function historyOf(state, limit = Infinity) {
    return [...state.answers].reverse().slice(0, limit);
}

// 旧データ（old-data.js の parseOldData の answers）を、今の図鑑に合流させる。先着勝ち：すでに答えた番号は無視する
// 範囲の外（世代ごとのゲームで、ほかの世代）も無視する。操作の記録（commands）も返す（保存・再現のため）
export function mergeAnswers(state, answers) {
    let next = state;
    const commands = [];
    let outOfRange = 0;
    let already = 0;
    for (const answer of answers) {
        const p = byNo.get(answer.no);
        if (!p || !inRange(next, p)) {
            outOfRange += 1;
            continue;
        }
        const command = { type: 'answer', no: answer.no, ts: answer.ts };
        if (answer.player) command.player = answer.player;
        const applied = applyCommand(next, command);
        if (!applied.ok) {
            already += 1;
            continue;
        }
        next = applied.state;
        commands.push(command);
    }
    return { state: next, commands, added: commands.length, outOfRange, already };
}
