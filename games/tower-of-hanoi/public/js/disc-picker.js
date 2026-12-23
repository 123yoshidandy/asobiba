/**
 * タイトル画面の「枚数」の欄：円盤の数を選んで遊ぶ（このゲームだけの追加。puzzle-kit の写しは直さない）
 * 枚数は問題のシードで決まる（logic.js の generate）ので、選んだ枚数のシードを持つ1問を「続きから」と同じ形で保存し、
 * main.js の「続きから」の処理で始める。「おまかせ」のときは何もしない（これまでどおりランダム）
 * オンラインの問題はサーバーが作るので、枚数は選べない（おまかせ）
 */

import { PLAN, generate, optimalMoves } from './puzzles/tower-of-hanoi/logic.js';
import * as store from './storage.js';

const KEY = 'discs'; // 難しさごとの、選んだ枚数 { easy: 4 }。おまかせは項目なし

export const discChoices = (difficulty) => {
    const { min, max } = PLAN[difficulty];
    return Array.from({ length: max - min + 1 }, (_, i) => min + i);
};

// 選んだ枚数（その難しさにない値・壊れた保存は、おまかせ＝null）
export const chosenDiscs = (saved, difficulty) => (PLAN[difficulty] && discChoices(difficulty).includes(saved?.[difficulty]) ? saved[difficulty] : null);

// 選んだ枚数の1問を始める setup（session.js の形）
export const setupFor = (difficulty, discs) => ({ mode: 'free', plan: [{ type: 'tower-of-hanoi', difficulty, seed: discs - PLAN[difficulty].min }] });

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

    // 「はじめる」と結果の「もう1問」は、枚数を選んでいれば、main.js より先に受けて、その枚数で始める
    document.addEventListener('click', (event) => {
        const button = event.target.closest?.('#start, #again');
        if (!button) return;
        let difficulty = currentDifficulty();
        if (button.id === 'again') {
            const play = window.__app?.play;
            if (play?.kind !== 'local') return;
            difficulty = play.session.setup.plan[0].difficulty;
        }
        const discs = chosenDiscs(store.loadJson(KEY, null), difficulty);
        if (discs === null) return;
        event.stopPropagation();
        store.saveJson('save', { setup: setupFor(difficulty, discs), commands: [], t: 0 });
        $('resume').click();
    }, true);
}

if (typeof document !== 'undefined') mount();
