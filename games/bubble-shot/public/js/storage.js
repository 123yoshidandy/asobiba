/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   bubble-shot.stats     記録（stats.js）
 *   bubble-shot.settings  設定（遊び方・面）
 *   bubble-shot.save      途中のゲーム（始めの設定と、撃った記録）
 *   bubble-shot.sound     音の ON/OFF（music.js）
 */

import { createSaveSlot, loadJson, saveJson } from './safe-storage.js';
import { persist, replay } from './game.js';

const PREFIX = 'bubble-shot.';

export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);

export const validSave = (saved) => Boolean(saved) && Array.isArray(saved.log) && Number.isInteger(saved.level) && (saved.mode === 'level' || saved.mode === 'endless');

export const slot = createSaveSlot(PREFIX + 'save', {
    validate: validSave,
    replay,
    isOver: (game) => Boolean(game.over),
    persist
});
