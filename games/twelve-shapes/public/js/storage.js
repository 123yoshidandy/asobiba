/**
 * 端末への保存（localStorage）
 *   twelve-shapes.settings  難しさと面
 *   twelve-shapes.save      途中の回（{ options, commands }）
 *   twelve-shapes.stats     記録
 *   twelve-shapes.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, createSaveSlot } from './safe-storage.js';
import Game from './game.js';

const PREFIX = 'twelve-shapes.';
export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);

const replayOf = (saved) => Game.replay(saved.options, saved.commands);
const slot = createSaveSlot('twelve-shapes.save', {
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
