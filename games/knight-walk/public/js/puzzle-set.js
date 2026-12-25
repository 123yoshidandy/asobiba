// packages/puzzle-kit 0.12.4 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * 問題の組：何問を、どの難しさで出すか（シードから決める）
 * 1人用は端末で、オンラインはサーバーで同じ関数を使う。オンラインでは問題そのものだけを配り、シードは配らない
 */

import { PUZZLE_TYPE, getType, DIFFICULTY_IDS } from './puzzles/registry.js';
import { createRandom, hashSeed } from './random.js';
import { jstDateKey } from './daily.js';

export const SET_SIZES = [3, 5];

// 協力（オンラインで同じ盤を全員で解く）の欄を出す種類か（registry.js の coop）
export const COOP = Boolean(PUZZLE_TYPE.coop);

// 盤の種類（registry.js の variants）。先頭が既定。なければ null
export const VARIANTS = PUZZLE_TYPE.variants ?? null;
const isVariant = (id) => Boolean(VARIANTS?.options.some(option => option.id === id));
export const normalizeVariant = (id) => (!VARIANTS ? null : isVariant(id) ? id : VARIANTS.options[0].id);
// 問題のシードから、盤の種類を引く
export const variantOfSeed = (seed) => (VARIANTS ? normalizeVariant(VARIANTS.of(seed)) : null);
// 記録を分ける鍵の後ろ（既定の種類は付けないので、前からの記録はそのまま読める）
export const variantSuffix = (id) => (!VARIANTS || normalizeVariant(id) === VARIANTS.options[0].id ? '' : `@${id}`);

const SAME_TRIES = 40; // 同じ問題を避けて選び直す回数の上限

// [{ type, difficulty, seed }]
// 決まった面から選ぶ種類（problemKey がある種類）は、組の中と、直前に遊んだ組（avoid）と同じ問題を避けて選び直す
export function planSet({ seed, difficulty = 'normal', count = 1, avoid = [], variant = null }) {
    const random = createRandom(seed);
    const chosen = normalizeVariant(variant);
    const next = () => {
        const base = Math.floor(random() * 2 ** 31);
        return { type: PUZZLE_TYPE.id, difficulty, seed: variantSuffix(chosen) ? VARIANTS.seed(chosen, base) : base };
    };
    if (!PUZZLE_TYPE.problemKey) return Array.from({ length: count }, next);
    const keyOf = (item) => `${item.difficulty}:${PUZZLE_TYPE.problemKey(item.seed, item.difficulty)}`;
    const used = new Set(avoid.filter(item => item?.type === PUZZLE_TYPE.id).map(keyOf));
    return Array.from({ length: count }, () => {
        let item = next();
        for (let i = 0; i < SAME_TRIES && used.has(keyOf(item)); i++) item = next();
        used.add(keyOf(item));
        return item;
    });
}

// 問題を作る（{ type, difficulty, puzzle }。シードは残さない）
export function buildPuzzle({ type, difficulty, seed }) {
    const puzzleType = getType(type);
    if (!puzzleType) throw new Error(`知らないパズルの種類です: ${type}`);
    return { type, difficulty, puzzle: puzzleType.generate(seed, difficulty) };
}

// 今日のパズル：日付（日本時間の YYYY-MM-DD）で決まる、やさしい・ふつう・むずかしいの3問。世界のどこで誰が開いても同じ問題になる
export function dailyKey(now = Date.now()) {
    return jstDateKey(now);
}

export function dailyPlan(key) {
    const random = createRandom(hashSeed(`daily:${PUZZLE_TYPE.id}:${key}`));
    return DIFFICULTY_IDS.map(difficulty => ({ type: PUZZLE_TYPE.id, difficulty, seed: Math.floor(random() * 2 ** 31) }));
}

export const isDifficulty = (value) => DIFFICULTY_IDS.includes(value);
