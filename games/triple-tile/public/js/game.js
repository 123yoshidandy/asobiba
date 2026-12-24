/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/triple-tile/index.js';

export const STORAGE_PREFIX = 'triple-tile.';

export default {
    id: 'triple-tile',
    title: '三枚そろえ',
    type,
    bgm: 'tileSteps'
};
