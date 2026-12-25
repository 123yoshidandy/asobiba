/**
 * 遊び方の図：画面と同じ顔（faces.js の faceSvg）で、決まった見本を描く（今の対局の顔は使わない）
 * index.html の [data-pic] の中に描く。場面：narrow（質問で伏せる）/ looks（服と帽子の見分け方）
 */
import { faceSvg, hasFeature, question } from './faces.js';

const face = (color, style, hat, glasses, shirt, item, skin) => ({ color, style, hat, glasses, shirt, item, skin });
export const EXAMPLES = {
    ask: 'glasses',
    faces: [face('brown', 'short', 'none', 'round', 'red', 'none', 0), face('gold', 'long', 'none', 'none', 'blue', 'none', 1),
        face('black', 'curly', 'none', 'square', 'green', 'none', 2), face('white', 'bun', 'none', 'none', 'yellow', 'none', 0)],
    shirts: ['red', 'blue', 'green', 'yellow'],
    hats: ['cap', 'knit']
};
const SHIRT_NOTES = { red: '赤：無地', blue: '青：しま', green: '緑：ぎざぎざ', yellow: '黄：水玉' };
const HAT_NOTES = { cap: 'つば付き', knit: 'ニット帽' };
const tile = (data, note, out = false) => `<span class="fig-group"><span class="face${out ? ' out' : ''}">${faceSvg(data)}</span><span class="fig-note">${note}</span></span>`;
const panel = (label, html) => `<div class="fig-panel" role="img" aria-label="${label}">${html}</div>`;

export const SCENES = {
    narrow: () => {
        const tiles = EXAMPLES.faces.map(f => {
            const keep = hasFeature(f, EXAMPLES.ask);
            return tile(f, keep ? '○ 残る' : '✕ 伏せる', !keep);
        }).join('');
        return `<div class="fig">${panel('4人のうち、めがねの2人が残り、かけていない2人を伏せる', tiles)}
            <div class="fig-cap">「${question(EXAMPLES.ask).text}」の答えが<b>はい</b>のとき</div></div>`;
    },
    looks: () => `<div class="fig">${panel(`服の模様。${EXAMPLES.shirts.map(s => SHIRT_NOTES[s]).join('、')}`,
        EXAMPLES.shirts.map(s => tile(face('brown', 'short', 'none', 'none', s, 'none', 0), SHIRT_NOTES[s].replace('：', '<br>'))).join(''))}
        ${panel('帽子は、つば付きとニット帽の2つ', EXAMPLES.hats.map(h => tile(face('brown', 'short', h, 'none', 'red', 'none', 0), HAT_NOTES[h])).join(''))}</div>`
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
