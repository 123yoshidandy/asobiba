/**
 * 絵（自作）：サイコロ・カップ
 * サイコロは象牙色の面に黒い点（1の点だけ赤く大きい）。カップは持ち主の色の、伏せた筒
 */

export const PLAYER_COLORS = ['#c0392b', '#2e86c1', '#27ae60', '#8e44ad', '#d68910'];

const PIPS = {
    1: [[12, 12]],
    2: [[6.5, 6.5], [17.5, 17.5]],
    3: [[6.5, 6.5], [12, 12], [17.5, 17.5]],
    4: [[6.5, 6.5], [17.5, 6.5], [6.5, 17.5], [17.5, 17.5]],
    5: [[6.5, 6.5], [17.5, 6.5], [12, 12], [6.5, 17.5], [17.5, 17.5]],
    6: [[6.5, 6.5], [17.5, 6.5], [6.5, 12], [17.5, 12], [6.5, 17.5], [17.5, 17.5]]
};

// face：1〜6。null なら、見えないサイコロ（color の裏）
export function dieHtml(face, { color = '#888', cls = '', attrs = '' } = {}) {
    if (!face) {
        return `<svg class="die back ${cls}" ${attrs} viewBox="0 0 24 24" role="img" aria-label="見えないサイコロ">
            <rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="${color}" stroke="rgba(255,255,255,.4)" stroke-width="1.2"/>
            <text x="12" y="16.5" text-anchor="middle" font-size="12" font-weight="800" fill="rgba(255,255,255,.7)">?</text></svg>`;
    }
    const pips = PIPS[face].map(([x, y]) => (face === 1
        ? `<circle cx="${x}" cy="${y}" r="3.6" fill="#d63c3c"/>`
        : `<circle cx="${x}" cy="${y}" r="2.1" fill="#2b2b2b"/>`)).join('');
    return `<svg class="die face f${face} ${cls}" ${attrs} viewBox="0 0 24 24" role="img" aria-label="${face}の目">
        <rect x="1.5" y="1.5" width="21" height="21" rx="5" fill="#fbf6ea" stroke="#c9bb98" stroke-width="1.2"/>${pips}</svg>`;
}

// カップ（伏せた筒）。サイコロを隠す
export function cupHtml(color, { cls = '' } = {}) {
    return `<svg class="cup ${cls}" viewBox="0 0 48 46" aria-hidden="true">
        <path d="M13 5h22l8 34H5z" fill="${color}" stroke="rgba(0,0,0,.35)" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="M13 5h22l1.6 7H11.4z" fill="rgba(255,255,255,.22)"/>
        <path d="M17 14l-3 22" stroke="rgba(255,255,255,.28)" stroke-width="2.4" stroke-linecap="round"/>
        <rect x="3" y="37" width="42" height="7" rx="3.5" fill="rgba(0,0,0,.35)"/>
        <rect x="3" y="36" width="42" height="6" rx="3" fill="${color}" stroke="rgba(0,0,0,.35)" stroke-width="1.2"/></svg>`;
}
