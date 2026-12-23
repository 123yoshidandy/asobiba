/**
 * このゲームの設定（puzzle-kit の画面とロジックが読む）。DOM に触れない（サーバーとテストも読む）
 *   id       ゲームの名前（games/ の下のフォルダ名。音のライブラリの名前にも使う）
 *   title    画面に出す名前
 *   type     パズルの種類（js/puzzles/<id>/index.js）
 *   bgm      BGM の曲の名前（js/sound/bgm.js で登録したもの）
 * STORAGE_PREFIX は保存（localStorage）の名前の頭。ほかのゲームと重ならない名前にする
 */

import aquarium from './puzzles/aquarium/index.js';
import { LEGACY_SEED } from './puzzles/aquarium/logic.js';
import { loadJson, saveJson } from './safe-storage.js';

export const STORAGE_PREFIX = 'aquarium.';

// 問題の作り方を変える前に保存した「続きから」は、同じシードだと別の問題になる。一度だけ、前の作り方で作るシードに直す
function keepSavedPuzzles() {
    const flag = `${STORAGE_PREFIX}puzzles`;
    if (loadJson(flag) === 2) return;
    for (const name of ['save', 'daily']) {
        const data = loadJson(STORAGE_PREFIX + name);
        const plan = data?.setup?.plan;
        if (!Array.isArray(plan)) continue;
        for (const entry of plan) if (Number.isInteger(entry?.seed) && entry.seed < LEGACY_SEED) entry.seed += LEGACY_SEED;
        if (!saveJson(STORAGE_PREFIX + name, data)) return;
    }
    saveJson(flag, 2);
}
keepSavedPuzzles();

export default {
    id: 'aquarium',
    title: 'アクアリウム',
    type: aquarium,
    bgm: 'tidePool'
};
