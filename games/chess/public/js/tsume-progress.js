/**
 * 詰め問題の、解けた問題と選んでいる手数の保存。対局の保存（chess.save・chess.settings）とは別の名前にする
 */

import { loadJson, saveJson } from './safe-storage.js';

const KEY = 'chess.tsume';

export function loadProgress() {
    const saved = loadJson(KEY, {});
    return {
        solved: new Set(Array.isArray(saved?.solved) ? saved.solved.filter(id => typeof id === 'string') : []),
        length: Number(saved?.length) || 1
    };
}

export function saveProgress({ solved, length }) {
    saveJson(KEY, { solved: [...solved], length });
}
