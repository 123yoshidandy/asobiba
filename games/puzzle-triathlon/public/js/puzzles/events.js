/**
 * 種目になるパズルの一覧（並べた順が、遊び方の図とヘルプの順）
 * 中身は元のゲームからの写し（scripts/sync-events.mjs。scripts/events.mjs の一覧と同じにする）
 */

import sudoku from './sudoku/index.js';
import shikaku from './shikaku/index.js';
import numberlink from './numberlink/index.js';
import nonogram from './nonogram/index.js';
import lightup from './lightup/index.js';
import nurikabe from './nurikabe/index.js';
import tents from './tents/index.js';
import futoshiki from './futoshiki/index.js';

export const EVENTS = [sudoku, shikaku, numberlink, nonogram, lightup, nurikabe, tents, futoshiki];
export const EVENT_IDS = EVENTS.map(event => event.id);
export const getEvent = (id) => EVENTS.find(event => event.id === id) ?? null;
