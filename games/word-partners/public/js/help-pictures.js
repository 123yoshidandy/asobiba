/**
 * 遊び方の図：画面と同じ札（board.js の cellHtml）を並べる（docs/help-pictures.md）
 *   場面：colors（札の色と印） / turn（当たりと外れ）
 * 枚数と当たり外れは、ルール（game.js）の Game から出す
 */

import { cellHtml } from './board.js';
import Game, { GOAL } from './game.js';

const players = [{ name: 'あなた' }, { name: '相手' }];

// 1人分の色の枚数
export function colorCounts() {
    const { keys } = new Game(players, { seed: 1 });
    const count = (c) => keys[0].filter(k => k === c).length;
    return { G: count('G'), N: count('N'), K: count('K') };
}

// 相手がヒントを出し、味方を1枚当ててから「なし」を選んだ局面
export function turnSample() {
    const game = new Game(players, { seed: 1 });
    game.applyCommand(0, { type: 'clue', word: 'ようす', count: 2 });
    const good = game.keys[0].indexOf('G');
    const none = game.keys[0].indexOf('N');
    game.applyCommand(1, { type: 'guess', index: good });
    game.applyCommand(1, { type: 'guess', index: none });
    return { game, good, none };
}

// 画面の札を、押せない形にして使う
const card = (view, i) => cellHtml(view, i, { can: false, picked: false, hint: false })
    .replace('<button type="button"', '<span').replace(/<\/button>$/, '</span>').replace(/ (data-cell="\d+"|aria-disabled="true"|aria-pressed="false")/g, '');

const view = (words, more) => ({ words, found: words.map(() => false), neutral: [words.map(() => false), words.map(() => false)], key: null, keys: null, you: 0, ...more });

const SCENES = {
    colors: () => {
        const { G, N, K } = colorCounts();
        const v = view(['海', '船', '月'], { key: ['G', 'N', 'K'] });
        return `<span class="pic-panel" role="img" aria-label="◎は味方の札、−はなしの札、×は危険な札">${[0, 1, 2].map(i => card(v, i)).join('')}</span>`
            + `<span class="pic-cap"><b>◎味方</b>${G}枚・<b>−なし</b>${N}枚・<b>×危険</b>${K}枚。自分の色だけが見えます。味方は2人で${GOAL}枚です。</span>`;
    },
    turn: () => {
        const { game, good, none } = turnSample();
        const words = [game.words[good], game.words[none]];
        const v = view(words, { found: [game.found[good], game.found[none]], neutral: [[false, false], [game.neutral[1][good], game.neutral[1][none]]], you: 1 });
        return `<span class="pic-panel" role="img" aria-label="${words[0]}は味方で当たり。${words[1]}はなしの札で、番が終わる">${card(v, 0)}${card(v, 1)}</span>`
            + '<span class="pic-cap">左は<b>✓当</b>（味方。続けて選べます）。右は<b>外</b>（「なし」。番が終わり、手数が1つ減ります）。</span>';
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export const sceneHtml = (name) => SCENES[name]();

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
