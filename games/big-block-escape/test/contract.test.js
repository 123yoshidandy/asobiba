// パズルの種類の共通の決まり（puzzle-kit の registry.js の先頭のコメント）を確かめる
import { testPuzzleType } from 'puzzle-kit/testing.js';
import game from '../public/js/game.js';

// 行き来できる盤を全部調べて作るので、ほかのパズルより時間がかかる（手元で最大0.2秒ほど）。
// CI は手元の4倍ほど遅いことがあるので、「ふつう」の上限を「むずかしい」とそろえる
testPuzzleType(game.type, {
    plan: {
        easy: { seeds: 8, budgetMs: 400 },
        normal: { seeds: 8, budgetMs: 1600 },
        hard: { seeds: 4, budgetMs: 1600 }
    }
});
