/**
 * 選んでいる形と、解いた印。サーバーも読むので、読み込んだだけでは DOM にも保存にも触れない
 * choice[難しさ] は形の番号（画面の js/picker.js が入れて、種類の pickSeed が読む）
 */
import PROBLEMS from './problems.js';

export const choice = {};
const SOLVED_KEY = 'seven-plates.solved';

export function loadSolved() {
    try {
        const data = JSON.parse(localStorage.getItem(SOLVED_KEY));
        return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    } catch {
        return {};
    }
}

// difficulty の、from 番目から先の、まだ解いていない形（全部解いていれば次の形）
export function nextUnsolved(difficulty, from = 0) {
    const list = PROBLEMS[difficulty];
    const solved = loadSolved();
    for (let i = 0; i < list.length; i++) {
        const at = (from + i) % list.length;
        if (!solved[list[at].id]) return at;
    }
    return from % list.length;
}

// 解いた印を付けて、その形を選んでいたら次の形に進める
export function markSolved(id) {
    try {
        localStorage.setItem(SOLVED_KEY, JSON.stringify({ ...loadSolved(), [id]: 1 }));
    } catch { /* 保存できなくても遊べる */ }
    for (const [difficulty, list] of Object.entries(PROBLEMS)) {
        const at = list.findIndex(p => p.id === id);
        if (at >= 0 && choice[difficulty] === at) choice[difficulty] = nextUnsolved(difficulty, at + 1);
    }
}
