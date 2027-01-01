/**
 * 自分で作る面：短い文字への変換・解けるかの確かめ・端末への保存。DOM に触れない
 * 面は、rows（logic.js の問題と同じ文字）で持つ。公式の面の記録とは別に、面ごとの最少を保存に持つ
 */

import { validPuzzle, boardInfo, boxesDone, solveFrom } from './puzzles/sokoban/logic.js';
import { loadJson, saveJson } from './safe-storage.js';

export const MIN_SIZE = 5;
export const MAX_SIZE = 10;
export const MAX_BOXES = 6;
export const MAX_STAGES = 20; // 保存できる面の数
const CHECK_NODES = 60000;    // 解けるかを調べる局面の数の上限（ヒントと同じ。いちばん重くて1秒ほど）
const STORE_KEY = 'sokoban.custom';

const CELLS = ['#', ' ', '.', '$', '*', '@', '+']; // この並びの番号を文字にするので、変えない
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// 「SK.幅x高さ.本体」。本体は、1マス3ビットを6ビットずつ1文字にする
export function encodeStage(rows) {
    let bits = '';
    for (const row of rows) for (const ch of row) bits += CELLS.indexOf(ch).toString(2).padStart(3, '0');
    let body = '';
    for (let i = 0; i < bits.length; i += 6) body += DIGITS[parseInt(bits.slice(i, i + 6).padEnd(6, '0'), 2)];
    return `SK.${rows[0].length}x${rows.length}.${body}`;
}

// 文字から rows へ。形が違えば null
export function decodeStage(code) {
    const found = /^SK\.(\d{1,2})x(\d{1,2})\.([A-Za-z0-9_-]+)$/.exec(String(code ?? '').trim());
    if (!found) return null;
    const [width, height] = [Number(found[1]), Number(found[2])];
    if ([width, height].some(n => n < MIN_SIZE || n > MAX_SIZE) || found[3].length !== Math.ceil(width * height * 3 / 6)) return null;
    const bits = [...found[3]].map(ch => DIGITS.indexOf(ch).toString(2).padStart(6, '0')).join('');
    const rows = [];
    for (let r = 0; r < height; r++) {
        let row = '';
        for (let c = 0; c < width; c++) {
            const at = (r * width + c) * 3;
            const ch = CELLS[parseInt(bits.slice(at, at + 3), 2)];
            if (ch === undefined) return null;
            row += ch;
        }
        rows.push(row);
    }
    return rows;
}

// 遊べる面か。遊べれば { ok: true }、だめなら { ok: false, message }
export function checkStage(rows) {
    const text = rows.join('');
    const count = (chars) => [...text].filter(ch => chars.includes(ch)).length;
    const bad = (message) => ({ ok: false, message });
    if (count('@+') !== 1) return bad('自分を1つ置いてください');
    const boxes = count('$*');
    if (!boxes) return bad('荷物を置いてください');
    if (boxes > MAX_BOXES) return bad(`荷物は${MAX_BOXES}個までです`);
    if (boxes !== count('.*+')) return bad(`荷物（${boxes}）と置き場（${count('.*+')}）の数をそろえてください`);
    const puzzle = { rows };
    if (!validPuzzle(puzzle)) return bad('面の形がおかしいです');
    const info = boardInfo(puzzle);
    if (boxesDone(info, info.boxes)) return bad('はじめから全部の荷物が置き場に乗っています');
    const result = solveFrom(puzzle, info.boxes, info.player, { weight: 3, nodeLimit: CHECK_NODES });
    if (result.status === 'dead') return bad('この面は解けません');
    if (result.status !== 'solved') return bad('解けるか確かめきれません。小さくするか、荷物を減らしてください');
    return { ok: true };
}

// ---------- 保存 ----------

// [{ code, best: [手数, 押した数] | null }]。壊れた項目は捨てる
export function loadStages() {
    const list = loadJson(STORE_KEY, []);
    if (!Array.isArray(list)) return [];
    return list.filter(item => decodeStage(item?.code)).slice(0, MAX_STAGES)
        .map(item => ({ code: item.code, best: Array.isArray(item.best) && item.best.length === 2 && item.best.every(Number.isInteger) ? item.best : null }));
}
export const saveStages = (list) => saveJson(STORE_KEY, list.slice(0, MAX_STAGES));

// 面を足す（target を渡せば、その面を置き換える）。同じ面があれば足さない。{ ok, list, message }
// target は、直す前の面の文字（番号だと、直している間に別のタブで面が消えたとき、ほかの面を上書きする）。消えていれば足す
export function putStage(list, code, target = null) {
    const found = typeof target === 'string' ? list.findIndex(item => item.code === target) : target;
    const index = found === -1 ? null : found;
    const same = list.findIndex(item => item.code === code);
    if (same >= 0 && same !== index) return { ok: false, list, message: `同じ面が、面${same + 1}にあります` };
    if (index === null && list.length >= MAX_STAGES) return { ok: false, list, message: `保存できるのは${MAX_STAGES}面までです。どれかを消してください` };
    const next = list.slice();
    if (index === null) next.push({ code, best: null });
    else if (next[index].code !== code) next[index] = { code, best: null };
    return { ok: true, list: next, message: '' };
}
