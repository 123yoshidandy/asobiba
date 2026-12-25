/**
 * 遊び方の図：盤と同じ描画（view.js の draw）で描く。転がった結果は game.js の roll で出す
 * index.html の [data-pic] の中に描く。場面：roll（転がして穴に落とす）/ tiles（床の種類）
 */
import { parseBoard, startState, roll } from './game.js';
import { draw } from './view.js';

export const COURSE = ['S##G'];
export const MOVES = ['R', 'R'];
// 薄い床・丸のスイッチ・四角のスイッチ・出ている橋・消えている橋
export const TILES = ['xaA12'];

export function frames() {
    const board = parseBoard(COURSE);
    let state = startState(board);
    const list = [{ state, win: false }];
    for (const dir of MOVES) {
        const next = roll(board, state, dir);
        state = next.state;
        list.push({ state, win: next.win, fell: next.fell });
    }
    return { board, list };
}

const figure = (key, label, note) => `<span class="pic-group"><canvas class="pic-canvas" data-frame="${key}" role="img" aria-label="${label}"></canvas><span class="pic-note">${note}</span></span>`;
const NOTES = ['はじめ（立っている）', '右へ → 寝る', 'もう1回右へ → 穴に立つ'];

export const SCENES = {
    roll: () => `<div class="pic pic-column">${NOTES.map((note, i) => figure(i, note, note)).join('')}</div>`,
    tiles: () => `<div class="pic pic-column">${figure('tiles', '左から、薄い床、丸のスイッチ、四角のスイッチ、出ている橋、消えている橋', '左から：ひび＝薄い床、丸と四角＝スイッチ、ぬり＝出ている橋、点線＝消えている橋')}</div>`
};

const field = (width, height) => ({ getBoundingClientRect: () => ({ width, height }) });

export function renderHelpPictures(root) {
    root.querySelectorAll('[data-pic]').forEach(node => {
        const scene = SCENES[node.dataset.pic];
        if (scene) node.innerHTML = scene();
    });
    const { board, list } = frames();
    root.querySelectorAll('canvas[data-frame]').forEach(canvas => {
        const key = canvas.dataset.frame;
        if (key === 'tiles') draw(canvas, field(240, 90), parseBoard(TILES), {}, { hidden: true, bridges: 1 });
        else draw(canvas, field(170, 90), board, { ...list[key].state });
    });
}
