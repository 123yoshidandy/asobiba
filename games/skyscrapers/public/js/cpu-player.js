// packages/puzzle-kit 0.12.1 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * CPU：早解きの相手（タイムアタックのライバルと、オンラインの CPU）と、ヒント（suggest）
 *
 * CPU は実際にヒントを当て続けて問題を解き、その手数から解き終わるまでの時間を決める
 *   時間 = (考え始めの秒数 + 手数 × 種類ごとの1手の秒数) × 強さの倍率 × ばらつき（シード付きの乱数で 0.8〜1.2 倍）
 * 時間はゲームの乱数を使わず、渡された乱数（オンラインはサーバーの乱数、タイムアタックは問題のシードから作った乱数）で決める
 */

import { createNormalizeLevel } from './cpu-levels.js';
import { getType } from './puzzles/registry.js';

// 画面とオンラインの設定に出す強さの表（id は packages/cpu-level の CPU_LEVELS）
export const LEVEL_OPTIONS = [
    { id: 'easy', label: 'やさしい', factor: 3.5 },
    { id: 'normal', label: 'ふつう', factor: 1 },
    { id: 'strong', label: 'つよい', factor: 0.55 }
];

// 保存・部屋の設定から読んだ強さの名前を、今の3つに直す（昔の hard・expert は strong。知らない名前は normal）
export const normalizeLevel = createNormalizeLevel({ aliases: { hard: 'strong', expert: 'strong' } });

const THINK_SECONDS = 4;
const MAX_STEPS = 3000;

// ヒント：今の状態からの次の一手（種類の hint と同じ。{ input, cells, message } か null）
export function suggest(typeId, puzzle, state) {
    return getType(typeId).hint(puzzle, state);
}

// 何も書いていない状態から、ヒントを当て続けて解けるまでの手数
export function hintSteps(typeId, puzzle) {
    const type = getType(typeId);
    let state = type.initialState(puzzle);
    for (let step = 0; step < MAX_STEPS; step++) {
        if (type.check(puzzle, state).solved) return step;
        const hint = type.hint(puzzle, state);
        if (!hint) return step;
        state = type.applyInput(puzzle, state, hint.input);
    }
    return MAX_STEPS;
}

// 問題ごとの手数は、問題だけで決まる（席・強さ・乱数によらない）ので、問題のエントリごとに1回だけ求めて使い回す
// （CPU が何席いても、1人用のライバルでも、解き直さない。重い種類は1回に1秒近くかかる）
const stepsCache = new WeakMap();
function stepsOf(entry) {
    if (!stepsCache.has(entry)) stepsCache.set(entry, hintSteps(entry.type, entry.puzzle));
    return stepsCache.get(entry);
}

// 問題ごとに、CPU が解くのにかかる時間（ミリ秒）。entries は [{ type, puzzle }]
// 席ごとの違いは、強さの倍率と乱数のばらつきだけ
export function cpuDurations(entries, levelId, random) {
    const level = LEVEL_OPTIONS.find(l => l.id === normalizeLevel(levelId));
    return entries.map((entry) => {
        const seconds = THINK_SECONDS + stepsOf(entry) * getType(entry.type).cpuSecondsPerStep;
        return Math.round(seconds * 1000 * level.factor * (0.8 + random() * 0.4));
    });
}

// 解き終わる時刻（始めてからのミリ秒の累計）
export function cumulative(durations, start = 0) {
    let at = start;
    return durations.map(ms => (at += ms));
}
