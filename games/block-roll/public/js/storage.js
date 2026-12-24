/**
 * 端末への保存（localStorage）
 *   block-roll.settings  難しさと面
 *   block-roll.save      途中の回（{ options, commands }）
 *   block-roll.stats     記録
 *   block-roll.sound     音の ON/OFF（music.js）
 */

import { loadJson, saveJson, createSaveSlot } from './safe-storage.js';
import Game from './game.js';

const PREFIX = 'block-roll.';
export const load = (name) => loadJson(PREFIX + name, null);
export const save = (name, value) => saveJson(PREFIX + name, value);

const replayOf = (saved) => Game.replay(saved.options, saved.commands);
const slot = createSaveSlot('block-roll.save', {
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
