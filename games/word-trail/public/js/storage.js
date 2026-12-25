/**
 * 保存：設定・遊びかけ（盤の種と記録と使った時間）・最多の語数
 */

import { replay, normalizeSize, normalizeMode } from './game.js';
import { loadJson, saveJson, createSaveSlot } from './safe-storage.js';

const SETTINGS_KEY = 'word-trail.settings';
const BEST_KEY = 'word-trail.best';
const SAVE_KEY = 'word-trail.save';

export const toSession = (saved) => ({
    game: replay(saved),
    mode: normalizeMode(saved.mode),
    elapsed: Math.max(0, Number(saved.elapsed) || 0),
    startedAt: Number(saved.startedAt) || 0
});

// 遊びかけ：書くのは { game, mode, elapsed, startedAt }。読むと種と記録の形なので、toSession で戻す
export const saveSlot = createSaveSlot(SAVE_KEY, {
    validate: (saved) => Number.isInteger(saved?.seed) && Array.isArray(saved.log),
    replay: (saved) => replay(saved),
    isOver: (session) => session.game.done,
    persist: ({ game, mode, elapsed, startedAt }) => ({ seed: game.seed, size: game.size, log: game.log, mode, elapsed, startedAt })
});

export function loadSettings() {
    const saved = loadJson(SETTINGS_KEY, {}) ?? {};
    return { size: normalizeSize(saved.size), mode: normalizeMode(saved.mode) };
}

export const saveSettings = (settings) => saveJson(SETTINGS_KEY, settings);

export const bestOf = (mode, size) => (loadJson(BEST_KEY, {}) ?? {})[`${mode}:${size}`] ?? 0;

export function updateBest(mode, size, count) {
    if (count <= bestOf(mode, size)) return false;
    saveJson(BEST_KEY, { ...(loadJson(BEST_KEY, {}) ?? {}), [`${mode}:${size}`]: count });
    return true;
}
