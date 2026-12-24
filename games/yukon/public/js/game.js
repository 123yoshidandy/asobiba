/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/yukon/index.js';

export const STORAGE_PREFIX = 'yukon.';

export default {
    id: 'yukon',
    title: 'ユーコン',
    type,
    bgm: 'northCabin'
};
