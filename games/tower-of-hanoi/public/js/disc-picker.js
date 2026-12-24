/**
 * タイトル画面の「枚数」の欄：円盤の数を選んで遊ぶ（このゲームだけの追加。puzzle-kit の写しは直さない）
 * 枚数は問題のシードで決まる（logic.js の generate）ので、選んだ枚数のシードを、種類の pickSeed で main.js に渡す
 * （解きかけの確かめは main.js のまま）。「おまかせ」のときは null（これまでどおりランダム）
 * オンラインの問題はサーバーが作るので、枚数は選べない（おまかせ）
 */

import { PLAN, generate, optimalMoves } from './puzzles/tower-of-hanoi/logic.js';
import towerOfHanoi from './puzzles/tower-of-hanoi/index.js';
import * as store from './storage.js';

const KEY = 'discs'; // 難しさごとの、選んだ枚数 { easy: 4 }。おまかせは項目なし

export const discChoices = (difficulty) => {
    const { min, max } = PLAN[difficulty];
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
};

// 選んだ枚数（その難しさにない値・壊れた保存は、おまかせ＝null）
export const chosenDiscs = (saved, difficulty) => (PLAN[difficulty] && discChoices(difficulty).includes(saved?.[difficulty]) ? saved[difficulty] : null);

// 保存した枚数の問題のシード（おまかせは null）
export function seedFor(saved, difficulty) {
    const discs = chosenDiscs(saved, difficulty);
    return discs === null ? null : discs - PLAN[difficulty].min;
}

function mount() {
    const $ = (id) => document.getElementById(id);
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.modes = 'free';
    row.innerHTML = '<label class="row-label" for="discs">枚数</label><select id="discs" class="discs-select"></select>';
    const note = document.createElement('p');
    note.id = 'discs-note';
    note.className = 'mode-note';
    $('difficulty').closest('[data-modes]').after(row);
    $('mode-note').after(note);
    const select = $('discs');

    const currentDifficulty = () => $('difficulty').querySelector('[aria-checked="true"]')?.dataset.difficulty;

    const render = () => {
        const difficulty = currentDifficulty();
        if (!PLAN[difficulty]) return;
        const discs = chosenDiscs(store.loadJson(KEY, null), difficulty);
        select.replaceChildren(new Option('おまかせ', ''), ...discChoices(difficulty).map(n => new Option(`${n}枚`, n)));
        select.value = discs ?? '';
        if (discs === null) {
            note.textContent = '';
            return;
        }
        const puzzle = generate(discs - PLAN[difficulty].min, difficulty);
        const best = store.loadJson('bestMoves', null)?.[`${puzzle.pegs}:${puzzle.discs}`];
        note.textContent = `${discs}枚：最少 ${optimalMoves(puzzle)}手${Number.isInteger(best) ? `・自己ベスト ${best}手` : ''}`;
    };

    select.addEventListener('change', () => {
        const saved = { ...store.loadJson(KEY, null) };
        const difficulty = currentDifficulty();
        if (select.value) saved[difficulty] = Number(select.value);
        else delete saved[difficulty];
        store.saveJson(KEY, saved);
        render();
    });
    // 難しさを変える・タイトルに戻るたびに、main.js が難しさのボタンを作り直す
    new MutationObserver(render).observe($('difficulty'), { childList: true });
    render();

    // 「はじめる」と結果の「もう1問」は、枚数を選んでいれば、その枚数の問題になる
    towerOfHanoi.pickSeed = (difficulty) => seedFor(store.loadJson(KEY, null), difficulty);
}

if (typeof document !== 'undefined') mount();
