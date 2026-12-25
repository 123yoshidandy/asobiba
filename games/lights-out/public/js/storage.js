// packages/puzzle-kit 0.12.3 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * このゲームの localStorage の読み書き。packages/storage（safe-storage.js）の同じ名前の関数に、キーの頭（game.js の STORAGE_PREFIX）を付けて呼ぶ
 * GitHub Pages ではほかのゲームとオリジンを共有するので、頭を付けて重ならないようにする
 */

import { STORAGE_PREFIX } from './game.js';
import * as storage from './safe-storage.js';

export const loadJson = (key, fallback = null) => storage.loadJson(STORAGE_PREFIX + key, fallback);
// 書けたら true
export const saveJson = (key, value) => storage.saveJson(STORAGE_PREFIX + key, value);
export const removeItem = (key) => storage.removeItem(STORAGE_PREFIX + key);

// 「続きから」の保存を書く。書けなければ（容量いっぱいなど）鍵を消してもう一度書き、だめなら消したままにする（古い局面から再開させない）。書けたら true
export function saveResume(key, value) {
    if (saveJson(key, value)) return true;
    removeItem(key);
    return saveJson(key, value);
}

// 「続きから」：保存を読んで start(保存) で始め、保存を返す。保存がなければ null。
// 始められなければ（再生に失敗した・盤面の形が合わない）、消さずに <頭>.<key>.broken へ1世代だけ移して null を返す
export function resumeFrom(key, start) {
    return storage.createSaveSlot(STORAGE_PREFIX + key, { validate: saved => saved !== null, replay: start }).load();
}
