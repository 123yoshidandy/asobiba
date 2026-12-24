/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/water-sort/index.js';

export const STORAGE_PREFIX = 'water-sort.';

export default {
    id: 'water-sort',
    title: '色水そろえ',
    type,
    bgm: 'colorDrops'
};
