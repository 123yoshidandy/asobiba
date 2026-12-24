/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   line-claim.stats     記録（stats.js）
 *   line-claim.settings  難しさ
 *   line-claim.save      途中の回（game.js の状態をそのまま）
 *   line-claim.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'line-claim.';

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
