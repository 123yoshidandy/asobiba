/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   acorn-maze.stats     記録（stats.js）
 *   acorn-maze.settings  難しさ
 *   acorn-maze.save      途中の回（game.js の状態をそのまま）
 *   acorn-maze.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'acorn-maze.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
