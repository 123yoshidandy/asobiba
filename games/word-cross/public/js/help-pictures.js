/**
 * 遊び方の図（[data-pic] の中に SVG で描く）
 */

const BOX = 30;
const square = (x, y, ch = '', fill = '#f6f3e8', num = '') => `<rect x="${x}" y="${y}" width="${BOX}" height="${BOX}" rx="3" fill="${fill}" stroke="#26315c"/>`
    + (num ? `<text x="${x + 2}" y="${y + 9}" font-size="9" fill="#26315c">${num}</text>` : '')
    + (ch ? `<text x="${x + 15}" y="${y + 22}" font-size="18" font-weight="800" text-anchor="middle" fill="#1b2340">${ch}</text>` : '');
const key = (x, y, ch, on = false) => `<rect x="${x}" y="${y}" width="34" height="30" rx="6" fill="${on ? '#ffcf6a' : '#3b4a7c'}"/>`
    + `<text x="${x + 17}" y="${y + 21}" font-size="15" font-weight="800" text-anchor="middle" fill="${on ? '#35260a' : '#fff'}">${ch}</text>`;

export const SCENES = {
    cross: {
        w: 130, h: 100,
        cap: 'カギを読んで、<b>ひらがな</b>で埋めます。数字は、言葉の始まりです。',
        body: () => square(10, 5, 'す', '#ffe9b0', '1') + square(40, 5, 'い', '#ffe9b0') + square(70, 5, 'か', '#ffe9b0') + square(70, 35, 'ら') + square(70, 65, 'す')
    },
    keys: {
        w: 190, h: 80,
        cap: '<b>小</b>を押してから「つ」を押すと「っ」になります。<b>゛</b>・<b>゜</b>も同じです。',
        body: () => key(10, 8, '小', true) + key(50, 8, 'つ') + `<text x="105" y="30" font-size="20" fill="#ffcf6a" text-anchor="middle">→</text>` + square(130, 8, 'っ')
            + key(10, 44, '゛', true) + key(50, 44, 'か') + `<text x="105" y="66" font-size="20" fill="#ffcf6a" text-anchor="middle">→</text>` + square(130, 44, 'が')
    },
    search: {
        w: 130, h: 100,
        cap: '言葉を<b>指でなぞって</b>見つけます。始めと終わりのマスを順に押しても選べます。',
        body: () => ['ねこま', 'りごね', 'すくら'].map((row, r) => [...row].map((ch, c) => square(20 + c * BOX, 5 + r * BOX, ch)).join('')).join('')
            + '<path d="M35 20 L95 80" stroke="#ff8a3d" stroke-width="18" stroke-linecap="round" opacity=".55"/>'
    },
    marks: {
        w: 130, h: 45,
        cap: '<b>確かめ</b>で、まちがいが<b>赤</b>くなります。<b>ヒント</b>は1文字を正しく入れます（青）。',
        body: () => square(20, 7, 'り') + square(50, 7, 'ん', '#ffb3ab') + square(80, 7, 'ご', '#bcd8ff')
    }
};

export const SCENE_NAMES = Object.keys(SCENES);

export function sceneHtml(name) {
    const { w, h, cap, body } = SCENES[name];
    return `<span class="pic-panel"><svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${body()}</svg></span><span class="pic-cap">${cap}</span>`;
}

export function renderHelpPictures(root) {
    for (const el of root.querySelectorAll('[data-pic]')) {
        const name = el.dataset.pic;
        if (!SCENES[name]) continue;
        el.classList.add('pic');
        el.innerHTML = sceneHtml(name);
    }
}
