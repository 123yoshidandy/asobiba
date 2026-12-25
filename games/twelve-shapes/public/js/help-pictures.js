/**
 * 遊び方の図：盤と同じ形と色（shapes.js）で描く。最初のもんだいの答えは出さない
 * index.html の [data-pic] の中に描く。場面：fill（すき間なく詰める）/ turn（回す・裏返す）
 */
import { ORIENTATIONS, COLORS, rotated, flipped } from './shapes.js';

// 5×3 の枠を形3つで埋める見本 [形, 向き, x, y]（どのもんだいとも違う組み合わせ）
export const FRAME = { width: 5, height: 3 };
export const FILLED = [['U', 1, 0, 0], ['P', 5, 1, 0], ['V', 3, 2, 0]];
export const TURN = 'F';

// main.js の drawShape と同じ、つながったますと名前
export function shapeAt(name, o, x, y, unit = 20) {
    const cells = ORIENTATIONS[name][o];
    const has = new Set(cells.map(c => c.join()));
    const rects = cells.map(([cx, cy]) => {
        const l = has.has(`${cx - 1},${cy}`) ? 0 : 0.07;
        const r = has.has(`${cx + 1},${cy}`) ? 0 : 0.07;
        const t = has.has(`${cx},${cy - 1}`) ? 0 : 0.07;
        const b = has.has(`${cx},${cy + 1}`) ? 0 : 0.07;
        return `<rect x="${(x + cx + l) * unit}" y="${(y + cy + t) * unit}" width="${(1 - l - r) * unit}" height="${(1 - t - b) * unit}" fill="${COLORS[name]}"/>`;
    }).join('');
    return `${rects}<text x="${(x + cells[0][0] + 0.5) * unit}" y="${(y + cells[0][1] + 0.68) * unit}" font-size="${unit * 0.5}" font-weight="800" text-anchor="middle" fill="#14182c">${name}</text>`;
}

const svg = (width, height, body, unit = 20) => `<svg viewBox="0 0 ${width * unit} ${height * unit}" width="${width * unit}" height="${height * unit}" aria-hidden="true">${body}</svg>`;
const shape = (name, o) => {
    const cells = ORIENTATIONS[name][o];
    const size = (k) => Math.max(...cells.map(c => c[k])) + 1;
    return svg(size(0), size(1), shapeAt(name, o, 0, 0, 20), 20);
};
const group = (html, note) => `<span class="fig-group">${html}<span class="fig-note">${note}</span></span>`;
const panel = (label, html) => `<div class="fig-panel" role="img" aria-label="${label}">${html}</div>`;

export const SCENES = {
    fill: () => {
        const empty = Array.from({ length: FRAME.width * FRAME.height }, (_, i) => `<rect x="${(i % FRAME.width) * 20 + 1}" y="${Math.floor(i / FRAME.width) * 20 + 1}" width="18" height="18" fill="#3a4470"/>`).join('');
        const board = (pieces) => svg(FRAME.width, FRAME.height, empty + pieces.map(p => shapeAt(...p)).join(''));
        return `<div class="fig">${panel('左は空きますが残った枠、右はすき間なく埋まった枠',
            group(board(FILLED.slice(0, 2)), '✕ 空きがある') + group(board(FILLED), '○ 完成'))}
            <div class="fig-cap">空きますが<b>1つもなくなれば</b>完成です</div></div>`;
    },
    turn: () => {
        const base = 0;
        return `<div class="fig">${panel(`${TURN}の形を、そのまま、回した形、裏返した形`,
            group(shape(TURN, base), 'そのまま') + group(shape(TURN, rotated(TURN, base)), '回す') + group(shape(TURN, flipped(TURN, base)), '裏返す'))}
            <div class="fig-cap">同じ${TURN}の形です</div></div>`;
    }
};

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const draw = SCENES[node.dataset.pic];
        if (draw) node.innerHTML = draw();
    });
}
