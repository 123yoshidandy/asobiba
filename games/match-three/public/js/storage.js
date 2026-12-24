/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   match-three.stats     記録（stats.js）
 *   match-three.settings  設定（モード・ミッションの面）
 *   match-three.resume    途中のゲーム（シード・モード・面・操作の記録。ui.js）
 *   match-three.sound     音の ON/OFF（music.js）
 * 読み書きは packages/storage の写し（safe-storage.js）に任せる
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'match-three.';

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
