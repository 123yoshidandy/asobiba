/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/big-block-escape/index.js';

export const STORAGE_PREFIX = 'big-block-escape.';

export default {
    id: 'big-block-escape',
    title: '大駒の脱出',
    type,
    bgm: 'gardenGate'
};
