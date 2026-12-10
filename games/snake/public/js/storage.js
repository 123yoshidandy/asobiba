/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   snake.stats     記録（stats.js）
 *   snake.settings  設定（モード・速さ・スマホの操作の方式）
 *   snake.sound     音の ON/OFF（music.js）
 * 読み書きは packages/storage の写し（safe-storage.js）に任せる
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'snake.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
