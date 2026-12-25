/**
 * 遊び方の図（docs/help-pictures.md）。index.html の [data-pic] に入れる
 *   場面：pad（運転のボタン）/ corner（カーブは手前で減速）
 */

const svg = (w, h, body, label) => `<svg viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${label}">${body}</svg>`;
const text = (x, y, t, fill = '#fff', size = 13) => `<text x="${x}" y="${y}" fill="${fill}" font-size="${size}" font-weight="800" text-anchor="middle">${t}</text>`;

const SCENES = {
    pad: () => `<div class="pic">${svg(240, 56, [[2, '◀ 左'], [82, 'ブレーキ'], [162, '右 ▶']].map(([x, t], i) =>
        `<rect x="${x}" y="4" width="76" height="48" rx="10" fill="${i === 1 ? '#b3474d' : '#41586f'}"/>${text(x + 38, 33, t)}`).join(''), '左、ブレーキ、右の3つのボタン')}
        <div class="pic-cap">車は自分で加速します。指をすべらせても切り替わります</div></div>`,
    corner: () => `<div class="pic">${svg(200, 120,
        '<path d="M40 115V60Q40 20 80 20H190" fill="none" stroke="#596068" stroke-width="40"/>'
        + '<path d="M40 115V60Q40 20 80 20H190" fill="none" stroke="#fff" stroke-width="2" stroke-dasharray="6 8"/>'
        + '<rect x="33" y="88" width="14" height="22" rx="4" fill="#ffd23f"/>'
        + text(120, 80, '① ここでブレーキ', '#ffcf6a') + text(120, 100, '② 曲がる', '#ffcf6a'), 'カーブの手前でブレーキをかけてから曲がる')}
        <div class="pic-cap">速いまま曲がると外へ滑り、草の上では遅くなります</div></div>`
};

export function renderHelpPictures(root) {
    root?.querySelectorAll('[data-pic]').forEach(el => {
        el.innerHTML = SCENES[el.dataset.pic]?.() ?? '';
    });
}
