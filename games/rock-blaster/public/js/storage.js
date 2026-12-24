/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   rock-blaster.stats     記録（stats.js）
 *   rock-blaster.settings  難しさ
 *   rock-blaster.save      途中の回（game.js の状態をそのまま）
 *   rock-blaster.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'rock-blaster.';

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
