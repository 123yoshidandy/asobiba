/**
 * 端末への保存（localStorage）。使えない・壊れているときは、何も保存されていないものとして動く
 *   animal-stack.stats     記録（stats.js）
 *   animal-stack.settings  設定（遊び方・CPU の強さ）
 *   animal-stack.save      途中のゲーム（始めの設定と、置いた記録）
 *   animal-stack.sound     音の ON/OFF（music.js）
 */

import { createSaveSlot, loadJson, saveJson } from './safe-storage.js';
import { persist, replay } from './game.js';

const PREFIX = 'animal-stack.';

export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);

export const validSave = (saved) => Boolean(saved) && Array.isArray(saved.log) && ['solo', 'cpu', 'two'].includes(saved.mode);

export const slot = createSaveSlot(PREFIX + 'save', {
    validate: validSave,
    replay,
    isOver: (game) => Boolean(game.over),
    persist
});
