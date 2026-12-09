/**
 * 遊び方の図：スライドのデモと同じ部品（.demo-board・.demo-cell・赤マス・斜線・ピースの色 PIECE_COLORS）で、動かない小さな場面を描く
 * index.html の [data-pic] の中に描く（docs/help-pictures.md）。hint.js の setupHint から呼ぶ
 *   場面：striped / pieces / attack
 */

// 盤面の一部。rows の1要素が1マス：数字・'R' 赤マス・'S' 斜線のマス・'P' ピースが覆ったマス
function helpPicBoard(rows) {
    const cells = rows.flat().map(clue => {
        if (clue === 'R') return '<div class="demo-cell mine"></div>';
        if (clue === 'S') return '<div class="demo-cell pic-striped"></div>';
        if (clue === 'P') return `<div class="demo-cell pic-covered" style="--piece-color:${PIECE_COLORS[0]}"></div>`;
        return `<div class="demo-cell" data-n="${clue}">${clue}</div>`;
    }).join('');
    return `<div class="demo-board pic-board" style="grid-template-columns: repeat(${rows[0].length}, var(--c))" aria-hidden="true">${cells}</div>`;
}

// 置き場のピース（2×2 の形。filled の並びは左上・右上・左下・右下）
function helpPicPiece(filled, color, unused) {
    const cells = filled.map(on => `<span class="${on ? 'on' : ''}"></span>`).join('');
    return `<span class="pic-piece${unused ? ' unused' : ''}" style="--piece-color:${color}">${cells}</span>`;
}

const HELP_PIC_SCENES = {
    // 斜線のマスには置けない（埋めなくてよい）
    striped: () => `<div class="pic">${helpPicBoard([[1, 'R', 'S'], ['P', 'P', 'S']])}<div class="pic-cap">
        <div>斜線のマスには<b>置けない</b></div><div>斜線以外のマスを全部埋めればクリア</div></div></div>`,

    // ピースは8個。使うのはそのうち6個
    pieces: () => {
        const shapes = [[1, 1, 1, 0], [1, 1, 0, 1], [1, 0, 1, 1], [0, 1, 1, 1], [1, 1, 1, 1], [1, 1, 0, 0], [1, 0, 1, 0], [1, 1, 1, 0]];
        const list = shapes.map((shape, i) => helpPicPiece(shape, PIECE_COLORS[i], i >= 6)).join('');
        return `<div class="pic"><div class="pic-tray" aria-hidden="true">${list}</div><div class="pic-cap">
            <div>ピースは<b>8個</b>。使うのはそのうち<b>6個</b></div><div>薄い2個のように、使わないピースもある</div></div></div>`;
    },

    // タイムアタック：続けて5問を解き終えるまでのタイム
    attack: () => `<div class="pic"><div class="pic-progress" aria-hidden="true">${[1, 2, 3, 4, 5].map(n => `<span class="${n <= 3 ? 'done' : n === 4 ? 'now' : ''}">${n}</span>`).join('')}</div><div class="pic-cap">
        <div><b>5問</b>を続けて解く（いまは4問目）</div><div>解き終えるまでのタイムを競う</div></div></div>`
};

// root の中の [data-pic] に図を描く
function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = HELP_PIC_SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
