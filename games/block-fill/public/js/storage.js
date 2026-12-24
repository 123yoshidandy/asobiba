/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   block-fill.stats       記録（stats.js）
 *   block-fill.save        途中のゲーム（game.js の game をそのまま）
 *   block-fill.difficulty  選んだ難しさ
 *   block-fill.sound       音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'block-fill.';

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
