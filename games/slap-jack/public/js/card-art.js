/**
 * トランプと「押す」ボタンの手の絵（インライン SVG。カードは 100×140）
 * スートの図柄は symbol にして、カードでは use で使い回す。2〜10 は図柄の並び、A は大きな1つ、J・Q・K は人物の絵
 * ジャックは、羽根つきの帽子と金のふちで、ほかの絵札と見分けやすくしてある
 */

import { SUITS, SUIT_MARKS, RANK_LABELS, cardSuit, cardRank, cardLabel, JACK } from './game.js';

export { cardLabel };

const RED = '#c9302c';
const BLACK = '#1d2230';
const suitColor = suit => (suit === 1 || suit === 2 ? RED : BLACK);

// スートの図柄（中心が 0,0、およそ 26×26）
const SYMBOLS = {
    spade: '<path d="M0-13C-3-6-13-3-13 4c0 5 6 6 9.5 2.5C-4 10-5 13-7 14h14c-2-1-3-3-3.5-7.500C6.500 10 13 9 13 4 13-3 3-6 0-13z"/>',
    heart: '<path d="M0 12C-17-1-11-14-5-13c3 .5 5 3 5 6 0-3 2-5.500 5-6 6-1 12 12-5 25z"/>',
    diamond: '<path d="M0-14 10 0 0 14-10 0z"/>',
    club: '<circle cx="0" cy="-6.500" r="6.500"/><circle cx="-7" cy="3.500" r="6.500"/><circle cx="7" cy="3.500" r="6.500"/><path d="M0 2 -3.500 14h7z"/>'
};

// 2〜10 の図柄の位置（x は 34・50・66、y は 30〜110）
const PIPS = {
    2: [[50, 30], [50, 110]],
    3: [[50, 30], [50, 70], [50, 110]],
    4: [[34, 30], [66, 30], [34, 110], [66, 110]],
    5: [[34, 30], [66, 30], [50, 70], [34, 110], [66, 110]],
    6: [[34, 30], [66, 30], [34, 70], [66, 70], [34, 110], [66, 110]],
    7: [[34, 30], [66, 30], [50, 50], [34, 70], [66, 70], [34, 110], [66, 110]],
    8: [[34, 30], [66, 30], [50, 50], [34, 70], [66, 70], [50, 90], [34, 110], [66, 110]],
    9: [[34, 30], [66, 30], [34, 56.700], [66, 56.700], [50, 70], [34, 83.300], [66, 83.300], [34, 110], [66, 110]],
    10: [[34, 30], [66, 30], [50, 44], [34, 56.700], [66, 56.700], [34, 83.300], [66, 83.300], [50, 96], [34, 110], [66, 110]]
};

// 文書に1回だけ置く定義（スートの symbol と、「押す」ボタンの色）
export function cardDefs() {
    return SUITS.map((name, i) => `<symbol id="suit-${name}" viewBox="-15 -15 30 30" fill="${suitColor(i)}">${SYMBOLS[name]}</symbol>`).join('');
}

const pip = (suit, x, y, size) => `<use href="#suit-${SUITS[suit]}" x="${x - size / 2}" y="${y - size / 2}" width="${size}" height="${size}"/>`;

// 絵札の人物（中心が 0,0）。J は羽根つきの帽子、Q は花の冠、K は高い冠
function figure(rank, suit) {
    const color = suitColor(suit);
    const tunic = suit === 1 || suit === 2 ? '#d9534b' : '#3b5b8c';
    const gold = '#e8b63a';
    const head = '<circle cx="0" cy="-6" r="10" fill="#f6d9b8" stroke="#a77649" stroke-width="1.2"/><circle cx="-3.500" cy="-7" r="1" fill="#3a2a1a"/><circle cx="3.500" cy="-7" r="1" fill="#3a2a1a"/><path d="M-3-2.500Q0 0 3-2.500" fill="none" stroke="#a24a3a" stroke-width="1.100" stroke-linecap="round"/>';
    const body = `<path d="M-26 40C-26 20-14 11 0 11S26 20 26 40z" fill="${tunic}" stroke="${color}" stroke-width="1.400"/><path d="M-9 11 0 24 9 11" fill="none" stroke="${gold}" stroke-width="2.400"/>`;
    const mark = `<use href="#suit-${SUITS[suit]}" x="-7" y="22" width="14" height="14"/>`;
    let hat;
    if (rank === JACK) {
        hat = `<path d="M-14-11C-13-26 12-28 15-14L16-10C6-12-6-12-14-11z" fill="${color}" stroke="${gold}" stroke-width="1.600"/>`
            + `<path d="M8-22C18-36 28-30 26-20 22-26 16-26 12-20z" fill="${gold}" stroke="#a77a14" stroke-width="1"/>`
            + `<circle cx="-14" cy="-11" r="2.600" fill="${gold}"/>`;
    } else if (rank === 12) {
        hat = `<path d="M-13-12-15-26-7-19 0-28 7-19 15-26 13-12z" fill="${gold}" stroke="#a77a14" stroke-width="1.200"/>`
            + `<circle cx="0" cy="-17" r="2.400" fill="${color}"/><circle cx="-8" cy="-14" r="1.600" fill="${color}"/><circle cx="8" cy="-14" r="1.600" fill="${color}"/>`;
    } else {
        hat = `<path d="M-13-12-16-30-8-22-4-33 0-24 4-33 8-22 16-30 13-12z" fill="${gold}" stroke="#a77a14" stroke-width="1.200"/>`
            + `<rect x="-13" y="-14" width="26" height="4" fill="${color}"/>`
            + '<path d="M-5 5Q0 10 5 5V8Q0 14-5 8z" fill="#e5e0d4" stroke="#a9a08a" stroke-width=".8"/>';
    }
    return `<g>${body}${head}${hat}${mark}</g>`;
}

// 表のカード
export function cardSvg(card) {
    const suit = cardSuit(card);
    const rank = cardRank(card);
    const color = suitColor(suit);
    const label = RANK_LABELS[rank];
    const corner = `<text x="12" y="25" class="card-rank" fill="${color}">${label}</text>${pip(suit, 12, 36, 12)}`;
    let face;
    if (rank === 1) {
        face = pip(suit, 50, 70, 46);
    } else if (rank >= JACK) {
        const frame = rank === JACK ? '#e8b63a' : '#b9a770';
        face = `<rect x="24" y="22" width="52" height="96" rx="5" fill="#fff7e0" stroke="${frame}" stroke-width="${rank === JACK ? 2.800 : 1.800}"/>`
            + `<g transform="translate(50 66) scale(.9)">${figure(rank, suit)}</g>`;
    } else {
        face = PIPS[rank].map(([x, y]) => pip(suit, x, y, 20)).join('');
    }
    return `<svg class="card-svg" viewBox="0 0 100 140" role="img" aria-label="${cardLabel(card)}">`
        + `<rect x="2" y="2" width="96" height="136" rx="9" class="card-face"/>`
        + `${corner}<g transform="rotate(180 50 70)">${corner}</g>${face}</svg>`;
}

// 裏のカード（山札）
export function backSvg() {
    return `<svg class="card-svg" viewBox="0 0 100 140" aria-hidden="true">
        <rect x="2" y="2" width="96" height="136" rx="9" class="card-back"/>
        <rect x="11" y="11" width="78" height="118" rx="6" class="card-back-inner"/>
        <g fill="#f6d9a8" opacity=".9"><use href="#suit-spade" x="28" y="34" width="20" height="20" fill="#f6d9a8"/><use href="#suit-heart" x="52" y="34" width="20" height="20" fill="#f6d9a8"/>
        <use href="#suit-diamond" x="28" y="86" width="20" height="20" fill="#f6d9a8"/><use href="#suit-club" x="52" y="86" width="20" height="20" fill="#f6d9a8"/></g>
        <circle cx="50" cy="70" r="12" fill="none" stroke="#f6d9a8" stroke-width="2.500"/>
    </svg>`;
}

// 「押す」ボタンの中の手（上から見た、ひらいた手のひら）
export function handSvg() {
    return `<svg class="hand-svg" viewBox="0 0 120 120" aria-hidden="true">
        <g fill="#f7d6b4" stroke="#a8693b" stroke-width="3" stroke-linejoin="round" stroke-linecap="round">
            <rect x="32" y="12" width="14" height="48" rx="7"/>
            <rect x="48" y="6" width="14" height="54" rx="7"/>
            <rect x="64" y="10" width="14" height="50" rx="7"/>
            <rect x="80" y="22" width="13" height="42" rx="6.500"/>
            <path d="M33 70C25 62 14 56 10 62 8 66 16 80 24 90 33 101 38 108 52 108H70C84 108 94 98 94 84V56H33z"/>
        </g>
        <path d="M44 80Q58 88 74 80" fill="none" stroke="#c98d5b" stroke-width="2.500" stroke-linecap="round" opacity=".7"/>
    </svg>`;
}

export { SUIT_MARKS };
