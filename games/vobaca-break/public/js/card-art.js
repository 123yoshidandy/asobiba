/**
 * カードの絵（リンクで表示する。画像は置かず、sw.js でもしまわない）
 * スターターデッキは、公式サイトの「収録カードを並べた1枚の画像」から、CSS で1枚ずつ切り出す
 * ブースターの札は、カード販売店の1枚ずつの画像を、画面に出す札の分だけ読む
 * 画像がない札・読めない札は、自作の図柄の札のまま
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

// ブースターの札の1枚ずつの画像の置き場。空にすると読まなくなり、自作の図柄の札に戻る
export const SINGLE_BASE = 'https://static.mycalinks.io/app/item/image/BCG/card';

// カード番号（HV- のあと）：[画像の名前のレア, 顔の高さ（札の上からの割合）]
export const SINGLES = {
    'P01-003': ['S', 38], 'P01-007': ['R', 25], 'P01-008': ['S', 16], 'P01-009': ['N', 14], 'P01-010': ['S', 30],
    'P01-011': ['R', 19], 'P01-012': ['N', 19], 'P01-013': ['N', 44], 'P01-014': ['R', 21], 'P01-015': ['N', 15],
    'P01-016': ['N', 24], 'P01-022': ['S', 26], 'P01-024': ['N', 22], 'P01-025': ['S', 17], 'P01-026': ['N', 48],
    'P01-027': ['R', 21], 'P01-029': ['R', 37], 'P01-030': ['N', 21], 'P01-031': ['N', 20], 'P01-032': ['R', 19],
    'P01-034': ['R', 32], 'P01-036': ['N', 20], 'P01-037': ['N', 30], 'P01-038': ['N', 20], 'P01-039': ['N', 32],
    'P01-042': ['R', 19], 'P01-074': ['N', 23], 'P01-075': ['N', 21], 'P01-077': ['N', 37], 'P01-080': ['N', 25],
    'P01-082': ['S', 28], 'P01-084': ['N', 22], 'P01-086': ['R', 26], 'P01-087': ['N', 38], 'P01-088': ['N', 22],
    'P02-058': ['R', 17], 'P03-006': ['N', 14], 'P03-008': ['R', 17], 'P03-058': ['R', 17], 'P03-059': ['N', 17]
};

export function singleOf(code) {
    const id = CARDS[code]?.no.slice(3);
    if (!SINGLE_BASE || !Object.hasOwn(SINGLES, id)) return null;
    const [rarity, face] = SINGLES[id];
    const product = id.slice(0, 3);
    return { id, face, team: CARDS[code].team, url: `${SINGLE_BASE}/HV-${product}/HV-${id}-${rarity}.jpg` };
}

const ready = new Set();   // 画像が読めた学校と、1枚ずつの札の番号
const singles = new Map();   // 読み始めた1枚ずつの画像（持ち続けて、描き直しのたびに読み直さないようにする）
let page = null;   // loadArt で受け取った { root, ImageClass } と、絵のある画面にする印を付けたか（on）

// 画像が読めたら、絵のある画面にする印を付け、出ている札も切り替える
function show(root, key, selector) {
    ready.add(key);
    if (!page.on) root.classList.add('art-on');
    page.on = true;
    root.querySelectorAll?.(selector).forEach(el => el.classList.add('ready'));
}

// 画面に出す札の画像を、初めて出すときに読む
function request({ id, url }) {
    if (!page?.ImageClass || singles.has(id)) return;
    const { root, ImageClass } = page;
    const image = new ImageClass();
    singles.set(id, image);
    image.onload = () => show(root, id, `i.art[data-single="${id}"]`);
    image.src = url;
}

// 文字列で控えてから出す画面（大きく見せる札）で、控えている間に読めた札を切り替える
export function refreshArt(element) {
    element.querySelectorAll?.('i.art').forEach(el => {
        if (ready.has(el.dataset.single ?? el.dataset.sheet)) el.classList.add('ready');
    });
}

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
    const single = singleOf(code);
    if (single) {
        const { id, team, face, url } = single;
        request(single);
        const style = `--as:100% 100%;--ax:0%;--ay:0%;--face:${face}%;--src:url('${url}')`;
        return `<i class="art single ${team}${ready.has(id) ? ' ready' : ''}" data-single="${id}" style="${style}" aria-hidden="true"></i>`;
    }
    const crop = cropOf(code);
    if (!crop) return '';
    const { team, x, y, face, sheet: { width, height, cardWidth, cardHeight } } = crop;
    const style = `--as:${percent(width / cardWidth)} ${percent(height / cardHeight)};--ax:${percent(x / (width - cardWidth))};--ay:${percent(y / (height - cardHeight))};--face:${face}%`;
    return `<i class="art ${team}${ready.has(team) ? ' ready' : ''}" data-sheet="${team}" style="${style}" aria-hidden="true"></i>`;
}

// 並べた画像は、読み込めるかを1回だけ確かめて、読めた学校の札から絵に切り替える。1枚ずつの画像は、札を出すときに読む
export function loadArt(root = document.documentElement, ImageClass = globalThis.Image) {
    if (!ImageClass) return;
    page = { root, ImageClass, on: false };
    const used = new Set(CARDS.map(card => cropOf(card.code)?.team));
    Object.entries(ART_URLS).filter(([team]) => used.has(team)).forEach(([team, url]) => {
        const image = new ImageClass();
        image.onload = () => {
            root.style.setProperty(`--art-${team}`, `url("${url}")`);
            show(root, team, `i.art[data-sheet="${team}"]`);
        };
        image.src = url;
    });
}
