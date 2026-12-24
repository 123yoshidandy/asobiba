/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   rail-switch.stats     記録（stats.js）
 *   rail-switch.settings  タイトルで選んだ設定
 *   rail-switch.save      途中の回（game.js の状態をそのまま）
 *   rail-switch.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'rail-switch.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
