/**
 * 端末への保存（localStorage）
 *   color-cube.settings  大きさと難しさ
 *   color-cube.save      途中の回（{ options, commands }）
 *   color-cube.stats     記録
 *   color-cube.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, createSaveSlot } from './safe-storage.js';
import Game from './game.js';

const PREFIX = 'color-cube.';
export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);

const replayOf = (saved) => Game.replay(saved.options, saved.commands);
const slot = createSaveSlot('color-cube.save', {
    validate: (saved) => Boolean(saved?.options) && Array.isArray(saved.commands),
    replay: replayOf,
    isOver: (game) => game.solved,
    persist: (game) => ({ options: game.options, commands: game.commands })
});

export const peekSaved = () => slot.peek();
export const loadSaved = () => {
    const saved = slot.load();
    return saved ? replayOf(saved) : null;
};
export const keep = (game) => slot.save(game);
