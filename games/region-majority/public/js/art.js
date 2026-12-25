/** 絵（すべて自作の SVG） */
import { mapSvg } from './board.js';
import { REGION_COUNT } from './rules.js';

const sample = (list) => Array.from({ length: REGION_COUNT }, (_, r) => list[r] ?? []);

export const titleArt = () => mapSvg({ counts: sample({ 0: [3], 2: [0, 2], 3: [4, 2], 4: [1, 3, 2], 6: [0, 0, 0, 2], 7: [2, 1] }) }, { label: '駒が置かれた8つの郷の地図' });

export const helpPicture = () => mapSvg({ counts: sample({ 3: [3, 1], 4: [2, 2] }), flags: [3, null], marks: { 3: 'picked' } }, { label: '決算の例の地図' });
