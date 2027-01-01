/**
 * 詰碁の、解けた問題と選んでいる難しさの保存。対局の保存とは別の名前にする
 */

import { loadJson, saveJson } from './safe-storage.js';

const KEY = 'go.tsume';

export function loadProgress() {
    const saved = loadJson(KEY, {});
    return {
        solved: new Set(Array.isArray(saved?.solved) ? saved.solved.filter(id => typeof id === 'string') : []),
        level: ['easy', 'normal', 'hard'].includes(saved?.level) ? saved.level : 'easy'
    };
}

export function saveProgress({ solved, level }) {
    // ほかのタブで解いた印を消さないように、書く直前に読み直して足す
    loadProgress().solved.forEach(id => solved.add(id));
    saveJson(KEY, { solved: [...solved], level });
}
