/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   loop-land.stats     記録（stats.js）
 *   loop-land.settings  CPU の強さ・遊び方
 *   loop-land.save      途中の回（game.js の状態をそのまま）
 *   loop-land.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'loop-land.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
