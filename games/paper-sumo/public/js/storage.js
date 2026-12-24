/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   paper-sumo.stats     記録（stats.js）
 *   paper-sumo.settings  難しさと相手
 *   paper-sumo.save      途中の回（game.js の状態をそのまま）
 *   paper-sumo.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'paper-sumo.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
