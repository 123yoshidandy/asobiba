/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   blast-maze.stats     記録（stats.js）
 *   blast-maze.settings  CPU の強さ・相手の数・爆風の印
 *   blast-maze.save      途中の試合（game.js の状態をそのまま）
 *   blast-maze.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, removeItem } from './safe-storage.js';

const PREFIX = 'blast-maze.';

export const load = (name) => loadJson(PREFIX + name, null);

export function save(name, value) {
    if (value === null || value === undefined) removeItem(PREFIX + name);
    else saveJson(PREFIX + name, value);
}
