/**
 * タイトル画面の「盤」の欄：ふつう・対角線・ジグソーを選ぶ（このゲームだけの追加。puzzle-kit の写しは直さない）
 * 盤の種類は問題のシードで決まる（logic.js の variantSeed）ので、選んだ種類のシードを、種類の pickSeed で main.js に渡す
 * オンラインは、ロビーの設定に「盤」を足す（部屋の問題は server/src/game-definition.js が作る）
 * 端末の最短の記録は難しさごとの1つなので、対角線・ジグソーの問題は、解いた数にだけ入れる
 */

import { VARIANTS, variantSeed } from './puzzles/sudoku/logic.js';
import sudoku from './puzzles/sudoku/index.js';
import { createSeed } from './random.js';
import * as store from './storage.js';

const KEY = 'variant';
export const VARIANT_LABELS = { standard: 'ふつう', diagonal: '対角線', jigsaw: 'ジグソー' };
export const chosenVariant = (saved) => (VARIANTS.includes(saved) ? saved : 'standard');

// 解けた直後に main.js が付ける記録で、ふつうの盤の最短を書き替えないようにする：
// いったん最短を 0 にしておき（どの時間も更新にならない）、記録が済んだら戻す
let holding = false;
function keepBest() {
    if (holding) return;
    holding = true;
    const before = store.loadJson('stats', null);
    const zero = structuredClone(before ?? {});
    zero.free ??= {};
    for (const id of ['easy', 'normal', 'hard']) zero.free[id] = { solved: 0, ...zero.free[id], best: 0 };
    store.saveJson('stats', zero);
    queueMicrotask(() => {
        holding = false;
        const after = store.loadJson('stats', null);
        if (!after?.free) return;
        for (const [id, row] of Object.entries(after.free)) {
            row.best = before?.free?.[id]?.best ?? null;
            if (!row.solved && !before?.free?.[id]) delete after.free[id];
        }
        store.saveJson('stats', after);
    });
}

function mount() {
    const $ = (id) => document.getElementById(id);
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.modes = 'free';
    row.innerHTML = '<span class="row-label">盤</span><div id="variant" class="segmented" role="radiogroup" aria-label="盤の種類"></div>';
    $('difficulty').closest('[data-modes]').after(row);

    const render = () => {
        const chosen = chosenVariant(store.loadJson(KEY, null));
        $('variant').replaceChildren(...VARIANTS.map(value => {
            const button = document.createElement('button');
            button.type = 'button';
            button.setAttribute('role', 'radio');
            button.setAttribute('aria-checked', String(value === chosen));
            button.dataset.variant = value;
            button.textContent = VARIANT_LABELS[value];
            button.addEventListener('click', () => {
                store.saveJson(KEY, value);
                render();
            });
            return button;
        }));
    };
    render();

    // 「はじめる」と結果の「もう1問」は、選んだ種類の盤になる
    sudoku.pickSeed = () => {
        const variant = chosenVariant(store.loadJson(KEY, null));
        return variant === 'standard' ? null : variantSeed(variant, createSeed());
    };
    const check = sudoku.check;
    sudoku.check = (puzzle, state) => {
        const result = check(puzzle, state);
        if (result.solved && puzzle.variant) keepBest();
        return result;
    };

    // ロビーの設定の欄（main.js が作った一覧に足す）
    window.__app?.online.settings.push({ key: 'variant', label: '盤', options: VARIANTS.map(value => ({ value, label: VARIANT_LABELS[value] })) });
}

if (typeof document !== 'undefined') mount();
