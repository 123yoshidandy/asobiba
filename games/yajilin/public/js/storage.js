// packages/puzzle-kit 0.5.2 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * localStorage の読み書き（使えない環境でも遊べるよう、必ず try/catch で包む）
 * GitHub Pages ではほかのゲームとオリジンを共有するので、キーにゲームの頭（game.js の STORAGE_PREFIX）を付ける
 */

import { STORAGE_PREFIX } from './game.js';
import { createSaveSlot } from './safe-storage.js';

export function load(key, fallback = null) {
    try {
        const raw = localStorage.getItem(STORAGE_PREFIX + key);
        return raw === null ? fallback : JSON.parse(raw);
    } catch {
        return fallback;
    }
}

export function save(key, value) {
    try {
        localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    } catch {
        // 保存できなくても遊べる
    }
}

// 「続きから」の保存を書く。書けなければ（容量いっぱいなど）鍵を消してもう一度書き、だめなら消したままにする（古い局面から再開させない）
export function saveResume(key, value) {
    try {
        const text = JSON.stringify(value);
        try {
            localStorage.setItem(STORAGE_PREFIX + key, text);
        } catch {
            localStorage.removeItem(STORAGE_PREFIX + key);
            localStorage.setItem(STORAGE_PREFIX + key, text);
        }
    } catch {
        // 保存できなくても遊べる
    }
}

// 「続きから」：保存を読んで start(保存) で始め、保存を返す。保存がなければ null。
// 始められなければ（再生に失敗した・盤面の形が合わない）、消さずに <頭>.<key>.broken へ1世代だけ移して null を返す
export function resumeFrom(key, start) {
    return createSaveSlot(STORAGE_PREFIX + key, { validate: saved => saved !== null, replay: start }).load();
}

export function remove(key) {
    try {
        localStorage.removeItem(STORAGE_PREFIX + key);
    } catch {
        // 何もしない
    }
}
