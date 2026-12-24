/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 */

import type from './puzzles/clock-solitaire/index.js';

export const STORAGE_PREFIX = 'clock-solitaire.';

export default {
    id: 'clock-solitaire',
    title: '時計ソリティア',
    type,
    bgm: 'pendulumWaltz'
};
