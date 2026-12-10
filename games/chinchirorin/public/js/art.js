/**
 * 絵（すべて自作の SVG）
 * - サイコロ：角の丸い白い面に、目を丸い穴として打つ。1の目は赤く大きい。0 はまだ振っていない面
 * - お椀：白い磁器の丼。ふちに青い線と、雷紋のような点線の輪を描く。底（サイコロが転がる所）は半径 0.35、お椀の外径は 0.475（お椀の幅を 1 としたとき）
 */

// 目の位置（100 × 100 の面の上）
const L = 27;
const M = 50;
const R = 73;
const PIPS = {
    1: [[M, M]],
    2: [[R, L], [L, R]],
    3: [[R, L], [M, M], [L, R]],
    4: [[L, L], [R, L], [L, R], [R, R]],
    5: [[L, L], [R, L], [M, M], [L, R], [R, R]],
    6: [[L, L], [R, L], [L, M], [R, M], [L, R], [R, R]]
};

export function pipsSvg(value) {
    return (PIPS[value] ?? []).map(([x, y]) => `<circle class="pip${value === 1 ? ' one' : ''}" cx="${x}" cy="${y}" r="${value === 1 ? 14 : 9}"/>`).join('');
}

export function dieSvg(value, cls = '') {
    return `<svg class="die-face ${cls} ${value === 0 ? 'blank' : ''}" viewBox="0 0 100 100" aria-hidden="true">
        <rect class="face" x="3" y="3" width="94" height="94" rx="20"/>
        <g class="pips">${pipsSvg(value)}</g>
    </svg>`;
}

// 小さいサイコロ（役の見出しなどに使う）
export const miniDie = (value) => dieSvg(value, 'mini');

// お椀（viewBox 240 × 240）。prefix は、同じページに複数置くときの、グラデーションの id の接頭辞
export function bowlSvg(prefix = 'bowl', cls = '') {
    const id = (name) => `${prefix}-${name}`;
    return `<svg class="bowl-art ${cls}" viewBox="0 0 240 240" aria-hidden="true">
        <defs>
            <radialGradient id="${id('body')}" cx="40%" cy="35%" r="75%">
                <stop offset="0" stop-color="#ffffff"/>
                <stop offset="1" stop-color="#dcd3c0"/>
            </radialGradient>
            <radialGradient id="${id('floor')}" cx="50%" cy="46%" r="60%">
                <stop offset="0" stop-color="#f6f1e4"/>
                <stop offset=".7" stop-color="#e2dac8"/>
                <stop offset="1" stop-color="#b9ae96"/>
            </radialGradient>
        </defs>
        <circle cx="122" cy="128" r="114" fill="rgba(0,0,0,.38)"/>
        <circle cx="120" cy="120" r="114" fill="url(#${id('body')})" stroke="#b3a88f" stroke-width="2"/>
        <circle cx="120" cy="120" r="104" fill="none" stroke="#2c4f93" stroke-width="5"/>
        <circle cx="120" cy="120" r="94" fill="none" stroke="#2c4f93" stroke-width="7" stroke-dasharray="9 5"/>
        <circle cx="120" cy="120" r="85" fill="none" stroke="#2c4f93" stroke-width="2"/>
        <circle cx="120" cy="120" r="82" fill="url(#${id('floor')})"/>
        <circle cx="120" cy="120" r="82" fill="none" stroke="rgba(0,0,0,.22)" stroke-width="3"/>
        <circle cx="120" cy="120" r="38" fill="none" stroke="#2c4f93" stroke-width="2" stroke-opacity=".5"/>
        <circle cx="120" cy="120" r="5" fill="#2c4f93" fill-opacity=".55"/>
        <path d="M44 62 A92 92 0 0 1 100 31" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-opacity=".75"/>
    </svg>`;
}
