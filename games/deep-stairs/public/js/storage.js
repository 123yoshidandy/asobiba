/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   deep-stairs.stats  記録（stats.js）
 *   deep-stairs.save   途中の冒険（game.js の状態をそのまま。1手ごとに保存し、倒れたら消す）
 *   deep-stairs.sound  音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'deep-stairs.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}

// 途中の保存（続きから）：書けないときは消してから書き直し、だめなら消したままにする（古い局面から再開させない）
export function saveResume(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else if (!saveJson(PREFIX + name, value)) {
        removeItem(PREFIX + name);
        saveJson(PREFIX + name, value);
    }
}
