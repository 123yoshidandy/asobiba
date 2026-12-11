/**
 * 絵（すべて自作の SVG）
 * 駒は、陣営の色の円盤に、動物の顔を描いたもの。色だけで区別しないよう、
 *   先手は青（実線の縁）、後手は赤（内側に点線の輪）、さらに右下に強さの数（1 ネズミ〜8 ゾウ）を付ける
 * 駒・地形の絵は symbol として一度だけページに入れ、use で使い回す
 */

const ICONS = {
    home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/>',
    undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'
};

const INK = '#2b2018';
const o = `stroke="${INK}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"`;
const eye = (x, y, r = 3.2) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${INK}"/><circle cx="${x + r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.35}" fill="#fff"/>`;
const whiskers = (y, spread = 24) => `<path d="M${50 - 9} ${y} L${50 - spread} ${y - 4} M${50 - 9} ${y + 3} L${50 - spread} ${y + 5} M${50 + 9} ${y} L${50 + spread} ${y - 4} M${50 + 9} ${y + 3} L${50 + spread} ${y + 5}" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>`;

// 動物の顔（viewBox 0 0 100 100 の真ん中、半径およそ 36 の中）
const ANIMALS = {
    // ネズミ：大きな丸い耳、とがった鼻、ひげ
    1: `<circle cx="30" cy="34" r="13" fill="#9ba3ab" ${o}/><circle cx="30" cy="34" r="7" fill="#f2a7b5"/>
        <circle cx="70" cy="34" r="13" fill="#9ba3ab" ${o}/><circle cx="70" cy="34" r="7" fill="#f2a7b5"/>
        <path d="M50 76 C34 76 26 64 28 52 C30 40 40 36 50 36 C60 36 70 40 72 52 C74 64 66 76 50 76z" fill="#b4bcc4" ${o}/>
        <ellipse cx="50" cy="66" rx="9" ry="7" fill="#dfe4e8"/><circle cx="50" cy="62" r="3.6" fill="#d9707f" ${o}/>
        ${eye(40, 52)}${eye(60, 52)}${whiskers(66, 26)}`,
    // ネコ：とがった耳、細い目、ひげ
    2: `<path d="M24 46 L27 16 L47 33z" fill="#eaa34a" ${o}/><path d="M76 46 L73 16 L53 33z" fill="#eaa34a" ${o}/>
        <path d="M29 38 L31 25 L40 33z M71 38 L69 25 L60 33z" fill="#f4b8b0"/>
        <ellipse cx="50" cy="56" rx="27" ry="23" fill="#f1b25c" ${o}/>
        <path d="M44 38 V45 M50 36 V44 M56 38 V45" stroke="#b9772b" stroke-width="2.4" stroke-linecap="round"/>
        <ellipse cx="39" cy="54" rx="3.4" ry="5" fill="${INK}"/><ellipse cx="61" cy="54" rx="3.4" ry="5" fill="${INK}"/>
        <circle cx="40" cy="52" r="1.2" fill="#fff"/><circle cx="62" cy="52" r="1.2" fill="#fff"/>
        <path d="M46 63 L54 63 L50 68z" fill="#e0707f" ${o}/><path d="M50 68 Q46 73 42 70 M50 68 Q54 73 58 70" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        ${whiskers(64, 30)}`,
    // イヌ：たれた耳、大きな鼻、舌
    4: `<ellipse cx="26" cy="50" rx="10" ry="19" fill="#7a4a25" ${o} transform="rotate(12 26 50)"/>
        <ellipse cx="74" cy="50" rx="10" ry="19" fill="#7a4a25" ${o} transform="rotate(-12 74 50)"/>
        <ellipse cx="50" cy="50" rx="23" ry="25" fill="#dba76b" ${o}/>
        <ellipse cx="50" cy="64" rx="14" ry="11" fill="#f3e0bf" ${o}/>
        <ellipse cx="50" cy="58" rx="6" ry="4.2" fill="${INK}"/>
        <path d="M50 62 V68 M43 68 Q50 74 57 68" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        <path d="M47 70 Q50 80 53 70z" fill="#e9707f" stroke="${INK}" stroke-width="1.4"/>
        ${eye(40, 44)}${eye(60, 44)}`,
    // オオカミ：立った耳、長い鼻先、つり上がった目
    3: `<path d="M23 44 L27 12 L46 29z" fill="#6f7b88" ${o}/><path d="M77 44 L73 12 L54 29z" fill="#6f7b88" ${o}/>
        <path d="M50 84 L25 58 L22 38 L40 31 L60 31 L78 38 L75 58z" fill="#9aa6b2" ${o}/>
        <path d="M50 84 L36 62 Q50 54 64 62z" fill="#e5eaee" ${o}/>
        <circle cx="50" cy="80" r="4.4" fill="${INK}"/>
        <path d="M31 46 L45 50 L43 43z M69 46 L55 50 L57 43z" fill="#f4dc55" ${o}/>
        <circle cx="42" cy="47" r="1.6" fill="${INK}"/><circle cx="58" cy="47" r="1.6" fill="${INK}"/>`,
    // ヒョウ：丸い耳、黒い斑点
    5: `<circle cx="28" cy="33" r="10" fill="#e8bf4d" ${o}/><circle cx="72" cy="33" r="10" fill="#e8bf4d" ${o}/>
        <circle cx="50" cy="54" r="27" fill="#efc958" ${o}/>
        <g fill="${INK}"><circle cx="38" cy="39" r="2.8"/><circle cx="50" cy="35" r="2.8"/><circle cx="62" cy="39" r="2.8"/><circle cx="30" cy="54" r="2.8"/><circle cx="70" cy="54" r="2.8"/><circle cx="34" cy="66" r="2.4"/><circle cx="66" cy="66" r="2.4"/></g>
        <ellipse cx="50" cy="64" rx="12" ry="9" fill="#f7e8b9" ${o}/>
        <path d="M46 60 L54 60 L50 65z" fill="#c8566b" ${o}/>
        ${eye(40, 50)}${eye(60, 50)}`,
    // トラ：しま模様、白いほほ
    6: `<circle cx="28" cy="33" r="10" fill="#f09a2c" ${o}/><circle cx="72" cy="33" r="10" fill="#f09a2c" ${o}/>
        <circle cx="50" cy="54" r="27" fill="#f4a53a" ${o}/>
        <path d="M50 29 V42 M40 31 L43 42 M60 31 L57 42" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>
        <path d="M24 50 L35 53 M25 61 L35 60 M76 50 L65 53 M75 61 L65 60" stroke="${INK}" stroke-width="3" stroke-linecap="round" fill="none"/>
        <ellipse cx="50" cy="65" rx="14" ry="10" fill="#fdf3dc" ${o}/>
        <path d="M45 60 L55 60 L50 66z" fill="#d9566b" ${o}/><path d="M50 66 V70 M44 71 Q50 75 56 71" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        ${eye(40, 50)}${eye(60, 50)}`,
    // ライオン：たてがみ
    7: `<g fill="#8a5a24" ${o}>${Array.from({ length: 12 }, (_, i) => {
        const a = i * Math.PI / 6;
        return `<circle cx="${(50 + 31 * Math.cos(a)).toFixed(1)}" cy="${(52 + 31 * Math.sin(a)).toFixed(1)}" r="10"/>`;
    }).join('')}</g>
        <circle cx="50" cy="52" r="30" fill="#8a5a24"/>
        <circle cx="34" cy="34" r="6" fill="#f0c56a" ${o}/><circle cx="66" cy="34" r="6" fill="#f0c56a" ${o}/>
        <circle cx="50" cy="54" r="21" fill="#f3c968" ${o}/>
        <ellipse cx="50" cy="63" rx="11" ry="8" fill="#fbe6b0"/>
        <path d="M45 57 L55 57 L50 63z" fill="#6b3a1a" ${o}/><path d="M50 63 V67 M44 68 Q50 72 56 68" fill="none" stroke="${INK}" stroke-width="1.8" stroke-linecap="round"/>
        ${eye(41, 49)}${eye(59, 49)}`,
    // ゾウ：大きな耳、鼻、きば
    8: `<ellipse cx="21" cy="44" rx="15" ry="20" fill="#aab3bd" ${o}/><ellipse cx="21" cy="44" rx="8" ry="13" fill="#d9a9b2"/>
        <ellipse cx="79" cy="44" rx="15" ry="20" fill="#aab3bd" ${o}/><ellipse cx="79" cy="44" rx="8" ry="13" fill="#d9a9b2"/>
        <circle cx="50" cy="44" r="23" fill="#9ba5b0" ${o}/>
        <path d="M44 54 Q42 84 56 82 Q64 80 61 73" fill="none" stroke="${INK}" stroke-width="14" stroke-linecap="round"/>
        <path d="M44 54 Q42 84 56 82 Q64 80 61 73" fill="none" stroke="#9ba5b0" stroke-width="10" stroke-linecap="round"/>
        <path d="M33 62 Q26 74 36 80 M67 62 Q74 74 64 80" fill="none" stroke="#fff" stroke-width="4.5" stroke-linecap="round"/>
        <path d="M33 62 Q26 74 36 80 M67 62 Q74 74 64 80" fill="none" stroke="${INK}" stroke-width=".9" stroke-linecap="round" opacity=".5"/>
        ${eye(40, 42)}${eye(60, 42)}`
};

const SIDE_COLOR = {
    1: { rim: '#245f9e', fill: '#d6e7f8', name: 'a' },
    2: { rim: '#b3322b', fill: '#f8d9d4', name: 'b' }
};

// 駒1つ（陣営 side・種類 type）。円盤・動物・強さの数
function pieceBody(side, type) {
    const c = SIDE_COLOR[side];
    const ring = side === 2 ? '<circle cx="50" cy="50" r="38.5" fill="none" stroke="#b3322b" stroke-width="2" stroke-dasharray="4 3" opacity=".8"/>' : '';
    return `<circle cx="50" cy="53" r="46" fill="#000" fill-opacity=".28"/>
        <circle cx="50" cy="50" r="46" fill="${c.fill}" stroke="${c.rim}" stroke-width="6"/>${ring}
        ${ANIMALS[type]}
        <circle cx="80" cy="80" r="14" fill="${c.rim}" stroke="#fff" stroke-width="2.5"/>
        <text x="80" y="87" text-anchor="middle" font-size="20" font-weight="800" fill="#fff" font-family="'M PLUS Rounded 1c',sans-serif">${type}</text>`;
}

// 地形：罠（陣営の色の輪と×）・巣（家の形）
const TRAP = (side) => `<circle cx="50" cy="50" r="26" fill="rgba(40,20,10,.32)" stroke="${SIDE_COLOR[side].rim}" stroke-width="6" stroke-dasharray="9 6"/>
    <path d="M38 38 L62 62 M62 38 L38 62" stroke="${SIDE_COLOR[side].rim}" stroke-width="7" stroke-linecap="round"/>`;
const DEN = (side) => `<path d="M14 52 L50 16 L86 52z" fill="${SIDE_COLOR[side].rim}" stroke="#fff" stroke-width="3" stroke-linejoin="round"/>
    <rect x="22" y="50" width="56" height="34" fill="#f6ead0" stroke="${SIDE_COLOR[side].rim}" stroke-width="5"/>
    <path d="M40 84 V66 Q50 54 60 66 V84z" fill="#3a2a1c"/>`;

const DEFS = `
    <linearGradient id="g-water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fc6ec"/><stop offset="1" stop-color="#3f94cf"/></linearGradient>`;

export function symbolsSvg() {
    const lines = Object.entries(ICONS).map(([key, body]) => `<symbol id="i-${key}" viewBox="0 0 24 24">${body}</symbol>`).join('');
    const pieces = [1, 2].flatMap(side => [1, 2, 3, 4, 5, 6, 7, 8].map(type => `<symbol id="d-s${side}t${type}" viewBox="0 0 100 100">${pieceBody(side, type)}</symbol>`)).join('');
    const terrain = [1, 2].map(side => `<symbol id="t-trap${side}" viewBox="0 0 100 100">${TRAP(side)}</symbol><symbol id="t-den${side}" viewBox="0 0 100 100">${DEN(side)}</symbol>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${DEFS}</defs>${lines}${pieces}${terrain}</svg>`;
}

export const icon = (name) => `<svg class="ico" aria-hidden="true"><use href="#i-${name}"/></svg>`;

// 駒1つ（陣営 1 先手・2 後手。type は 1〜8）
export const pieceSvg = (side, type, cls = '') => `<svg class="piece-art ${cls}" viewBox="0 0 100 100" aria-hidden="true"><use href="#d-s${side}t${type}"/></svg>`;

// 陣営の印（先手・後手の見分けに使う小さな円盤。動物なし）
export const sideDot = (side, cls = '') => `<svg class="piece-art side-dot ${cls}" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="${SIDE_COLOR[side].fill}" stroke="${SIDE_COLOR[side].rim}" stroke-width="12"/>${side === 2 ? `<circle cx="50" cy="50" r="22" fill="none" stroke="${SIDE_COLOR[side].rim}" stroke-width="6" stroke-dasharray="9 7"/>` : ''}</svg>`;

export const SIDE_NAME = { 1: '先手', 2: '後手' };
