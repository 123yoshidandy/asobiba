/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   beat-tap.stats     記録（stats.js）
 *   beat-tap.settings  設定（曲・難しさ・ずれの調整）
 *   beat-tap.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson } from './safe-storage.js';

const PREFIX = 'beat-tap.';

export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);
