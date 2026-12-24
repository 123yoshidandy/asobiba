import '../public/js/sound/engine.mjs';
import '../public/js/sound/bgm.js';
import { buildChart } from '../public/js/game.js';

export const Sound = globalThis.Sound;
export const songs = Sound.library('beat-tap').songs;
export const compiledOf = (id) => Sound.compileSong(songs[id]);
export const chartOf = (id, level) => buildChart(compiledOf(id), level);
