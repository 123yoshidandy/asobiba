/**
 * 絵（自作の SVG）：川の石
 * 石は、丸みのある平たい楕円に、うす明かりの照りを付けたもの。形は番号から決まる4通りで、少しずつ傾きと縦横の比が違う
 * 色は style.css の .stone-body・.stone-shine・.stone-shadow で決める（選んだ石は金色、ヒントは水色の縁）
 */

const SHAPES = [
    { rx: 43, ry: 33, rot: -7 },
    { rx: 41, ry: 35, rot: 11 },
    { rx: 44, ry: 31, rot: 4 },
    { rx: 40, ry: 36, rot: -15 }
];

export function stoneSvg(seed = 0, cls = '') {
    const s = SHAPES[Math.abs(seed) % SHAPES.length];
    return `<svg class="stone-svg ${cls}" viewBox="0 0 100 100" aria-hidden="true">
        <ellipse class="stone-shadow" cx="50" cy="73" rx="${s.rx - 2}" ry="${s.ry - 17}"/>
        <g transform="rotate(${s.rot} 50 54)">
            <ellipse class="stone-body" cx="50" cy="54" rx="${s.rx}" ry="${s.ry}"/>
            <ellipse class="stone-shine" cx="39" cy="43" rx="${Math.round(s.rx * 0.36)}" ry="${Math.round(s.ry * 0.23)}" transform="rotate(-22 39 43)"/>
        </g>
    </svg>`;
}

// タイトルの絵：3列に石を並べ、右端の1列だけ金色（これから取る石）
export function titleArtSvg() {
    const rows = [3, 4, 5];
    return `<div class="title-stones">${rows.map((n, r) => `<div class="title-row">${Array.from({ length: n }, (_, i) =>
        `<span class="title-stone${r === 2 && i >= 3 ? ' pick' : ''}">${stoneSvg(r * 5 + i)}</span>`).join('')}</div>`).join('')}</div>`;
}
