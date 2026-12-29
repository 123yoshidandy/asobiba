/**
 * 札（人物6・道具6・場所9）と部屋のつながり。DOM に触れない。絵は自作の SVG
 * 札は 0〜20 の番号：0〜5 が人物、6〜11 が道具、12〜20 が場所（部屋の番号は 0〜8）
 */

export const SUSPECTS = ['庭師モミジ', '料理人クルミ', '執事スギ', '画家アヤメ', '学者カシワ', '楽師ヒバリ'];
export const TOOLS = ['合鍵', 'はしご', '釣りざお', '風呂敷', '手袋', '長い傘'];
export const ROOMS = ['図書室', '温室', '画廊', '食堂', '大広間', '音楽室', '書斎', '台所', '展望台'];

export const CARD_NAMES = [...SUSPECTS, ...TOOLS, ...ROOMS];
export const CARD_COUNT = CARD_NAMES.length;
export const KINDS = [
    { id: 'suspect', label: '人物', from: 0, size: SUSPECTS.length },
    { id: 'tool', label: '道具', from: 6, size: TOOLS.length },
    { id: 'room', label: '場所', from: 12, size: ROOMS.length }
];
export const kindOf = (card) => (card < 6 ? 0 : card < 12 ? 1 : 2);
// CPU の読みで何度も呼ぶので、作り置きを写して返す
const KIND_CARDS = KINDS.map(({ from, size }) => Array.from({ length: size }, (_, i) => from + i));
export const cardsOfKind = (kind) => KIND_CARDS[kind].slice();
export const ROOM_BASE = 12;

// 部屋は 3×3。縦横のとなりへ動ける。角の部屋は、隠し通路で反対の角へも動ける
export function movesFrom(room) {
    const r = Math.floor(room / 3);
    const c = room % 3;
    const list = [];
    if (r > 0) list.push(room - 3);
    if (r < 2) list.push(room + 3);
    if (c > 0) list.push(room - 1);
    if (c < 2) list.push(room + 1);
    if (room !== 4 && r !== 1 && c !== 1) list.push(8 - room);
    return list.sort((a, b) => a - b);
}

export const START_ROOMS = [0, 2, 8, 6, 1, 7];

const FACE = (hat) => `<circle cx="16" cy="19" r="9" fill="#f2cfa8"/><circle cx="13" cy="18" r="1.3" fill="#3a2440"/><circle cx="19" cy="18" r="1.3" fill="#3a2440"/><path d="M13 23q3 2 6 0" stroke="#3a2440" stroke-width="1.4" fill="none"/>${hat}`;

const ART = [
    FACE('<path d="M4 13q12-9 24 0z" fill="#c9a227"/><circle cx="16" cy="7" r="4" fill="#c9a227"/>'),
    FACE('<path d="M9 12V7q0-3 4-3 3-3 6 0 4 0 4 3v5z" fill="#fff"/>'),
    FACE('<path d="M7 16q0-10 9-10t9 10q-3-6-9-6t-9 6z" fill="#8c8c9a"/><path d="M11 29l5-2 5 2v-4l-5 2-5-2z" fill="#222"/>'),
    FACE('<ellipse cx="14" cy="10" rx="11" ry="5" fill="#b83b5e"/><rect x="15" y="3" width="3" height="4" fill="#b83b5e"/>'),
    FACE('<path d="M3 9l13-6 13 6-13 6z" fill="#2b3a67"/><g fill="none" stroke="#3a2440" stroke-width="1.2"><circle cx="12.5" cy="18" r="3"/><circle cx="19.5" cy="18" r="3"/></g>'),
    FACE('<path d="M7 17q-1-12 9-12t9 12l-3-6-12 1z" fill="#6b4226"/><path d="M26 6v9a3 3 0 1 1-2-3V4l6 2v3z" fill="#2f8f83"/>'),
    '<circle cx="10" cy="16" r="6" fill="none" stroke="#e0a526" stroke-width="3.5"/><path d="M16 16h13M24 16v6M29 16v5" stroke="#e0a526" stroke-width="3.5"/>',
    '<path d="M9 3 7 29M23 3l2 26M9 8h14M8.500 14h15M8 20h16M7.500 26h17" stroke="#b07a42" stroke-width="2.500" fill="none"/>',
    '<path d="M4 28 26 4" stroke="#8a5a2b" stroke-width="2.500"/><path d="M26 4v18q0 4-4 3" stroke="#777" stroke-width="1.500" fill="none"/><circle cx="11" cy="21" r="3" fill="#555"/>',
    '<path d="M5 15q11-7 22 0l-3 13H8z" fill="#3b6ea5"/><path d="M16 12 9 5q5-1 7 4 2-5 7-4z" fill="#5a8fc4"/><circle cx="12" cy="21" r="2" fill="#fff"/><circle cx="20" cy="23" r="2" fill="#fff"/>',
    '<path d="M9 28V14l-3-6q3-2 5 3V5q3-2 3 0v8V3q3-2 4 0v10-8q3-2 3 0v9-6q3-2 3 1v12l-3 7z" fill="#a13d63"/>',
    '<path d="M3 16q13-17 26 0z" fill="#2f8f83"/><path d="M16 4v22q0 4-5 2" stroke="#6b4226" stroke-width="2.500" fill="none"/>',
    '<path d="M5 6h6v22H5zM12 9h6v19h-6z" fill="#3b6ea5"/><path d="m20 8 6-1 3 20-6 1z" fill="#b83b5e"/>',
    '<path d="M16 28V14q-9 1-10-9 9-1 10 8 1-11 11-10 1 10-11 11" fill="#3e9b57"/>',
    '<rect x="4" y="5" width="24" height="21" fill="#fff" stroke="#c9a227" stroke-width="3"/><path d="m7 23 6-9 5 6 3-4 5 7z" fill="#3e9b57"/>',
    '<circle cx="16" cy="17" r="8" fill="#fff" stroke="#3b6ea5" stroke-width="2"/><path d="M3 6v7q3 1 3-3V6M5 6v22M28 5q-5 4-2 12h2v11" stroke="#999" stroke-width="2" fill="none"/>',
    '<path d="M16 3v5M5 12h22M16 8q-10 1-11 12h22q-1-11-11-12z" stroke="#c9a227" stroke-width="2.500" fill="#f4d35e"/><path d="M8 20v6M16 20v8M24 20v6" stroke="#c9a227" stroke-width="2"/>',
    '<path d="M12 24V6l15-3v18" stroke="#555" stroke-width="2.500" fill="none"/><ellipse cx="8" cy="25" rx="5" ry="4" fill="#555"/><ellipse cx="23" cy="22" rx="5" ry="4" fill="#555"/>',
    '<path d="M6 27q2-12 18-22 2 14-10 18" fill="#8c6bb1"/><path d="M6 28 20 12" stroke="#3a2440" stroke-width="1.800"/>',
    '<path d="M5 14h22v10q0 4-4 4H9q-4 0-4-4z" fill="#d9822b"/><path d="M2 14h28M11 9q-3-3 0-6M19 9q-3-3 0-6" stroke="#8a5a2b" stroke-width="2.500" fill="none"/>',
    '<path d="m6 24 17-13 4 5-17 12z" fill="#2b3a67"/><path d="M12 27l-4 4M16 25l4 6" stroke="#555" stroke-width="2"/><path d="m26 2 1.500 3 3 1.500-3 1.500-1.500 3-1.500-3-3-1.500 3-1.500z" fill="#f4b400"/>'
];

export const cardArt = (card) => `<svg class="art" viewBox="0 0 32 32" aria-hidden="true">${ART[card]}</svg>`;
