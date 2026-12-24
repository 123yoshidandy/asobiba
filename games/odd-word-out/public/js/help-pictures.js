/**
 * 遊び方の図：配られるお題と、投票のあとの流れ（docs/help-pictures.md）
 *   場面：deal（お題の配り方） / answer（少数派の逆転）
 * お題・投票の結果・選択肢は、ルール（game.js）の Game から出す
 */

import Game from './game.js';

const NAMES = ['Aさん', 'Bさん', 'Cさん', 'Dさん'];

export const dealSample = () => new Game(NAMES.map(name => ({ name })), { seed: 5 });

// 全員がお題を確かめ、少数派に票を集めた局面
export function votedSample() {
    const game = dealSample();
    const [odd] = game.odd;
    NAMES.forEach((_, seat) => game.applyCommand(seat, { type: 'ready' }));
    NAMES.forEach((_, seat) => game.applyCommand(seat, { type: 'vote', target: seat === odd ? (odd + 1) % NAMES.length : odd }));
    return game;
}

const SCENES = {
    deal: () => {
        const game = dealSample();
        const [odd] = game.odd;
        const cards = NAMES.map((name, seat) => `<span class="pic-card${seat === odd ? ' odd' : ''}"><small>${name}${seat === odd ? '（少数派）' : ''}</small><b>${game.wordOf(seat)}</b></span>`).join('');
        return `<span class="pic-panel" role="img" aria-label="4人のうち3人のお題は${game.majorWord}、${NAMES[odd]}だけが${game.minorWord}">${cards}</span>`
            + '<span class="pic-cap">この<b>（少数派）</b>の字は図の説明です。遊ぶときは、自分がどちらか分かりません。</span>';
    },
    answer: () => {
        const game = votedSample();
        const choices = game.choices.map(word => `<span class="pic-choice">${word}</span>`).join('');
        return `<span class="pic-panel" role="img" aria-label="票が集まった少数派は、6つの言葉から多数派のお題を選ぶ。選択肢は${game.choices.join('、')}">${choices}</span>`
            + `<span class="pic-cap">票が集まった少数派は、ここから多数派のお題を選びます。<b>${game.majorWord}</b>を当てれば逆転勝ちです。</span>`;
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
