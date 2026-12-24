/**
 * localStorage の読み書き。使えない環境でも落ちない処理は、共通の safe-storage.js（packages/storage の写し）にある
 * GitHub Pages ではほかのゲームとオリジンを共有するので、キーに接頭辞を付ける
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'ierukana.';

export function load(key, fallback = null) {
    return loadJson(PREFIX + key, fallback);
}

export function save(key, value) {
    saveJson(PREFIX + key, value);
}

// 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
export function saveResume(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else if (!saveJson(PREFIX + name, value)) {
        removeItem(PREFIX + name);
        saveJson(PREFIX + name, value);
    }
}

export function remove(key) {
    removeItem(PREFIX + key);
}
