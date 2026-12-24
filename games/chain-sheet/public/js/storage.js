/**
 * 端末への保存（localStorage）
 *   chain-sheet.save      途中の対局（game-controller.js）
 *   chain-sheet.settings  相手の人数と強さ
 *   chain-sheet.best      1人遊びの最高点
 *   chain-sheet.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson } from './safe-storage.js';

const PREFIX = 'chain-sheet.';
export const load = (name, fallback = null) => loadJson(PREFIX + name, fallback);
export const save = (name, value) => saveJson(PREFIX + name, value);
