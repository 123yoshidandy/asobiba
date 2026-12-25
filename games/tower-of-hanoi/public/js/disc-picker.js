/**
 * タイトル画面の「枚数」の欄：円盤の数を選んで遊ぶ（このゲームだけの追加。puzzle-kit の写しは直さない）
 * 枚数は問題のシードで決まる（logic.js の generate）ので、選んだ枚数のシードを、種類の pickSeed で main.js に渡す
 * （解きかけの確かめは main.js のまま）。「おまかせ」のときは null（これまでどおりランダム）
 * オンラインの問題はサーバーが作るので、枚数は選べない（おまかせ）
 */

import { planOf, variantSeed, generate, optimalMoves } from './puzzles/tower-of-hanoi/logic.js';
import towerOfHanoi from './puzzles/tower-of-hanoi/index.js';
import * as store from './storage.js';

const KEY = 'discs'; // 難しさごとの、選んだ枚数 { easy: 4 }。おまかせは項目なし

export const discChoices = (difficulty, variant = 'standard') => {
    const { min, max } = planOf(variant, difficulty);
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
};

const DIFFICULTIES = ['easy', 'normal', 'hard'];
// 保存の鍵。ふつうの盤は今までどおり難しさだけ
const savedKey = (difficulty, variant) => (variant === 'standard' ? difficulty : `${difficulty}@${variant}`);

// 選んだ枚数（その難しさにない値・壊れた保存は、おまかせ＝null）
export const chosenDiscs = (saved, difficulty, variant = 'standard') => {
    const value = saved?.[savedKey(difficulty, variant)];
    return DIFFICULTIES.includes(difficulty) && discChoices(difficulty, variant).includes(value) ? value : null;
};

// 保存した枚数の問題のシード（おまかせは null）
export function seedFor(saved, difficulty, variant = 'standard') {
    const discs = chosenDiscs(saved, difficulty, variant);
    return discs === null ? null : variantSeed(variant, discs - planOf(variant, difficulty).min);
}

// タイトルで選んでいる盤の種類（main.js が保存する設定から読む）
const currentVariant = () => {
    const id = store.loadJson('settings', null)?.variant;
    return ['four', 'adjacent', 'magnetic'].includes(id) ? id : 'standard';
};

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
        if (!DIFFICULTIES.includes(difficulty)) return;
        const variant = currentVariant();
        const choices = discChoices(difficulty, variant);
        const discs = chosenDiscs(store.loadJson(KEY, null), difficulty, variant);
        select.replaceChildren(new Option('おまかせ', ''), ...choices.map(n => new Option(`${n}枚`, n)));
        select.value = discs ?? '';
        if (discs === null) {
            note.textContent = `${planOf(variant, difficulty).pegs}本杭・円盤${choices[0]}〜${choices.at(-1)}枚`;
            return;
        }
        const puzzle = generate(seedFor(store.loadJson(KEY, null), difficulty, variant), difficulty);
        const best = store.loadJson('bestMoves', null)?.[towerOfHanoi.records.key(puzzle)];
        note.textContent = `${discs}枚：最少 ${optimalMoves(puzzle)}手${Number.isInteger(best) ? `・自己ベスト ${best}手` : ''}`;
    };

    select.addEventListener('change', () => {
        const saved = { ...store.loadJson(KEY, null) };
        const difficulty = currentDifficulty();
        const key = savedKey(difficulty, currentVariant());
        if (select.value) saved[key] = Number(select.value);
        else delete saved[key];
        store.saveJson(KEY, saved);
        render();
    });
    // 難しさを変える・タイトルに戻るたびに、main.js が難しさのボタンを作り直す
    new MutationObserver(render).observe($('difficulty'), { childList: true });
    render();

    // 「はじめる」と結果の「もう1問」は、枚数を選んでいれば、その枚数の問題になる
    towerOfHanoi.pickSeed = (difficulty) => seedFor(store.loadJson(KEY, null), difficulty, currentVariant());
}

if (typeof document !== 'undefined') mount();
