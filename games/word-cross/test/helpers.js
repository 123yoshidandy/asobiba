import { applyCommand } from '../public/js/game.js';

// 答えをすべて入れる（自動で解く）
export function solve(state) {
    if (state.mode === 'search') {
        for (const { from, to } of state.puzzle.words) applyCommand(state, { type: 'find', from, to });
    } else {
        state.puzzle.cells.forEach((ch, cell) => { if (ch) applyCommand(state, { type: 'put', cell, ch }); });
    }
    return state;
}

// 盤の、縦と横の2文字以上の並び
export function runs({ size, cells }) {
    const found = [];
    for (const dir of ['a', 'd']) {
        for (let i = 0; i < size; i++) {
            let text = '';
            let start = 0;
            for (let j = 0; j <= size; j++) {
                const at = dir === 'a' ? i * size + j : j * size + i;
                const ch = j < size ? cells[at] : '';
                if (ch) {
                    if (!text) start = at;
                    text += ch;
                } else {
                    if (text.length > 1) found.push(`${dir}:${start}:${text}`);
                    text = '';
                }
            }
        }
    }
    return found.sort();
}

export function connected({ size, cells }) {
    const open = new Set(cells.map((c, i) => (c ? i : -1)).filter((i) => i >= 0));
    const queue = [[...open][0]];
    const seen = new Set(queue);
    while (queue.length) {
        const at = queue.pop();
        const next = [at - size, at + size, at % size ? at - 1 : -1, at % size < size - 1 ? at + 1 : -1];
        for (const n of next) {
            if (open.has(n) && !seen.has(n)) { seen.add(n); queue.push(n); }
        }
    }
    return seen.size === open.size;
}
