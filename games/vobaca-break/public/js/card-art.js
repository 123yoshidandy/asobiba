/**
 * 公式サイトのカードの絵（リンクで表示する。画像は置かず、sw.js でもしまわない）
 * デッキごとに収録カードを並べた1枚の画像から、CSS で1枚ずつ切り出す。画像がない札・読めない学校の札は、自作の記号の札のまま
 */

import { CARDS } from './cards.js';

const BASE = 'https://www.takaratomy.co.jp/products/haikyuvobacabreak/product/img';

// 表の順の札が、並べた画像のどの [列, 段] にあるか。キラ版の枠は使わない
const SLOTS_12 = [[0, 0], [2, 0], [4, 0], [5, 0], [6, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]];
const SLOTS_13 = [[0, 0], [2, 0], [4, 0], [5, 0], [6, 0], [7, 0], [0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]];

const SIZE_A = { width: 1200, height: 743, cardWidth: 142, cardHeight: 198, left: 34, pitch: 165, slots: SLOTS_12 };
const SIZE_B = { width: 1200, height: 743, cardWidth: 128, cardHeight: 178, left: 34, pitch: 143.5, slots: SLOTS_13 };

// 商品の番号（カード番号の HV-〇〇）ごとの画像。faces は顔の高さ（札の上からの割合）で、小さい枠ではここが見えるように切り出す
export const SHEETS = {
    D01: { ...SIZE_A, team: 'karasuno', url: `${BASE}/HV-D01/cards.jpg`, tops: [182, 432], faces: [20, 24, 16, 26, 18, 16, 20, 16, 16, 16, 30, 30] },
    D02: { ...SIZE_A, team: 'nekoma', url: `${BASE}/HV-D02/cards.jpg`, tops: [182, 432], faces: [20, 38, 22, 18, 20, 18, 20, 16, 20, 18, 30, 34] },
    D03: { ...SIZE_B, team: 'inarizaki', url: `${BASE}/HV-D03_cards.webp`, tops: [214, 443], faces: [36, 40, 18, 40, 40, 24, 18, 16, 36, 38, 20, 40, 48] },
    D04: { ...SIZE_B, team: 'seijoh', url: `${BASE}/HV-D04/002.webp`, tops: [237, 466], faces: [20, 16, 30, 20, 40, 22, 14, 26, 36, 20, 26, 30, 44] }
};
export const ART_URLS = Object.fromEntries(Object.values(SHEETS).map(sheet => [sheet.team, sheet.url]));

const ready = new Set();   // 画像が読めた学校

function sheetOf(code) {
    const [, product, number] = /^HV-(D\d\d)-(\d{3})$/.exec(CARDS[code]?.no ?? '') ?? [];
    const sheet = SHEETS[product];
    const index = Number(number) - 1;
    return sheet?.slots[index] ? { sheet, index } : null;
}

// 絵の位置。絵のない札は null
export function cropOf(code) {
    const found = sheetOf(code);
    if (!found) return null;
    const { sheet, index } = found;
    const [col, row] = sheet.slots[index];
    return { team: sheet.team, x: sheet.left + sheet.pitch * col, y: sheet.tops[row], face: sheet.faces[index], sheet };
}

const percent = (value) => `${Math.round(value * 100000) / 1000}%`;

// 絵の要素（絵のない札は空）。読めるまでは ready を付けず、CSS で出さない
export function artHtml(code) {
    const crop = cropOf(code);
    if (!crop) return '';
    const { team, x, y, face, sheet: { width, height, cardWidth, cardHeight } } = crop;
    const style = `--as:${percent(width / cardWidth)} ${percent(height / cardHeight)};--ax:${percent(x / (width - cardWidth))};--ay:${percent(y / (height - cardHeight))};--face:${face}%`;
    return `<i class="art ${team}${ready.has(team) ? ' ready' : ''}" style="${style}" aria-hidden="true"></i>`;
}

// 読み込めるかを1回だけ確かめて、読めた学校の札から絵に切り替える
export function loadArt(root = document.documentElement, ImageClass = globalThis.Image) {
    if (!ImageClass) return;
    const used = new Set(CARDS.map(card => cropOf(card.code)?.team));
    let on = false;
    Object.entries(ART_URLS).filter(([team]) => used.has(team)).forEach(([team, url]) => {
        const image = new ImageClass();
        image.onload = () => {
            ready.add(team);
            root.style.setProperty(`--art-${team}`, `url("${url}")`);
            if (!on) root.classList.add('art-on');
            on = true;
            root.querySelectorAll?.(`i.art.${team}`).forEach(el => el.classList.add('ready'));
        };
        image.src = url;
    });
}
