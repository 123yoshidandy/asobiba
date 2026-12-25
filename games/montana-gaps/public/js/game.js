/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/montana-gaps/index.js';

export const STORAGE_PREFIX = 'montana-gaps.';

export default {
    id: 'montana-gaps',
    title: 'すきま送り',
    type,
    bgm: 'windyPlateau'
};
