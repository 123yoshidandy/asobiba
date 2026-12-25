/**
 * 遊び方の図：画面と同じ動物の顔（art.js）で、小さな場面を描く（docs/help-pictures.md）
 *   場面：set / auction / trade / score
 */

import { ANIMALS, scoreOf } from './game.js';
import { animalSvg } from './art.js';

const caption = (lines) => `<span class="pic-cap">${lines.join('<br>')}</span>`;
const note = (text) => `<span class="pic-note">${text}</span>`;
const faces = (kind, n) => Array.from({ length: n }, () => animalSvg(kind)).join('');

export const SCENES = {
    set: () => `${faces(2, 4)}${caption([`${ANIMALS[2].name}が4枚そろって1組`])}`,
    auction: () => `${animalSvg(6)}${note('値 120')}${caption(['渡して120をもらうか、120払って自分のものにする'])}`,
    trade: () => `${faces(4, 1)}${note('伏せた札')}${note('対')}${note('伏せた札')}${faces(4, 2)}${caption(['多い方が、2人の3枚を全部もらう'])}`,
    score: () => {
        const animals = ANIMALS.map((_, k) => (k === 2 || k === 6 ? 4 : 0));
        return `${animalSvg(2)}${animalSvg(6)}${caption([`${ANIMALS[2].points}＋${ANIMALS[6].points}＋2×2×50＝<b>${scoreOf(animals)}点</b>`, ANIMALS.map(a => `${a.name}${a.points}`).join('・')])}`;
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(el => {
        el.classList.add('pic');
        el.innerHTML = SCENES[el.dataset.pic]();
    });
}
