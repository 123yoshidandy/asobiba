/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/car-escape/index.js';

export const STORAGE_PREFIX = 'car-escape.';

export default {
    id: 'car-escape',
    title: '車の出口あけ',
    type,
    bgm: 'parkingSwing'
};
