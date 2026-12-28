/**
 * 公式サイトのカードの絵（リンクで表示する。画像は置かず、sw.js でもしまわない）
 * デッキごとに収録カードを並べた1枚の画像から、CSS で1枚ずつ切り出す。読めないときは、自作の記号の札のまま
 */

import { CARDS, DECKS } from './cards.js';

const BASE = 'https://www.takaratomy.co.jp/products/haikyuvobacabreak/product/img';
export const ART_URLS = { karasuno: `${BASE}/HV-D01/cards.jpg`, nekoma: `${BASE}/HV-D02/cards.jpg` };

// 並べた画像の寸法と、札の位置（7列×2段）
export const SHEET = { width: 1200, height: 743, cardWidth: 142, cardHeight: 198, left: 34, pitch: 165, tops: [182, 432] };

// 表の順の12枚の [列, 段]。上の段の2列目と4列目はキラ版なので使わない
const SLOTS = [[0, 0], [2, 0], [4, 0], [5, 0], [6, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]];

// 顔の高さ（札の上からの割合）。小さい枠では、ここが見えるように切り出す
const FACES = {
    karasuno: [20, 24, 16, 26, 18, 16, 20, 16, 16, 16, 30, 30],
    nekoma: [20, 38, 22, 18, 20, 18, 20, 16, 20, 18, 30, 34]
};

export function cropOf(code) {
    const { team } = CARDS[code];
    const index = code - DECKS[team].from;
    const [col, row] = SLOTS[index];
    return { team, x: SHEET.left + SHEET.pitch * col, y: SHEET.tops[row], face: FACES[team][index] };
}

const percent = (value) => `${Math.round(value * 100000) / 1000}%`;

export function artHtml(code) {
    const { team, x, y, face } = cropOf(code);
    const style = `--ax:${percent(x / (SHEET.width - SHEET.cardWidth))};--ay:${percent(y / (SHEET.height - SHEET.cardHeight))};--face:${face}%`;
    return `<i class="art ${team}" style="${style}" aria-hidden="true"></i>`;
}

// 読み込めるかを1回だけ確かめて、両方読めたときだけ絵に切り替える
export function loadArt(root = document.documentElement, ImageClass = globalThis.Image) {
    if (!ImageClass) return;
    const entries = Object.entries(ART_URLS);
    let left = entries.length;
    entries.forEach(([team, url]) => {
        const image = new ImageClass();
        image.onload = () => {
            root.style.setProperty(`--art-${team}`, `url("${url}")`);
            left -= 1;
            if (!left) root.classList.add('art-on');
        };
        image.src = url;
    });
}
