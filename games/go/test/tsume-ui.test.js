/**
 * 詰碁の画面の操作の流れ（一覧→解く→解けた印→次の問題、外れの手と戻す、ヒント、答え）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createTsumePage } from 'test-kit/tsume-page.js';
import TsumeUI from '../public/js/tsume-ui.js';
import { boardExtent, pointXY } from '../public/js/art.js';
import { SIZE, BLACK } from '../public/js/tsume.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

let page;
let ui;
let titles;

beforeEach(() => {
    page = createTsumePage();
    // 碁盤は、押した座標から交点を決める。1目が 10px の大きさにする
    const board = page.element('#tsume-board');
    board.setAttribute = () => {};
    board.getBoundingClientRect = () => ({ left: 0, top: 0, width: boardExtent(SIZE) * 10, height: boardExtent(SIZE) * 10 });
    titles = 0;
    ui = new TsumeUI({ showTitle: () => titles++ });
});

const message = () => page.element('#tsume-message').textContent;
const openProblem = (level, index) => {
    page.click('#open-tsume');
    page.click('#tsume-tabs', { value: level });
    page.click('#tsume-grid', { index: String(index) });
};
const tap = (sq) => {
    const [x, y] = pointXY(sq, SIZE);
    page.element('#tsume-board').emit('click', { clientX: x * 10, clientY: y * 10 });
};
const solve = () => {
    while (!ui.done) {
        tap(ui.first ? ui.data.k : ui.problem.points[ui.problem.solution(ui.state).i]);
        while (page.tick());
    }
};
// 結果が変わってしまう手の点
const wrongPoint = () => {
    const move = ui.problem.moves(ui.state.board, BLACK, -1, -1).find(m => ui.problem.points[m.i] !== ui.data.k);
    return ui.problem.points[move.i];
};
const solvedCount = () => JSON.parse(page.store.get('go.tsume') ?? '{"solved":[]}').solved.length;

describe('詰碁の画面', () => {
    it.each(['easy', 'normal', 'hard'])('%s：解くと印が付き、次の問題へ進める', (level) => {
        openProblem(level, 0);
        expect(page.element('#screen-tsume').hidden).toBe(false);
        solve();
        expect(message()).toContain('正解');
        expect(solvedCount()).toBe(1);
        page.click('#tsume-next');
        expect(page.element('#tsume-title').textContent).toContain('第2問');
        page.click('#tsume-list-button');
        expect(page.element('#tsume-grid').innerHTML).toContain('class="done"');
        expect(page.element('#tsume-count').textContent).toBe('1 / 20');
        page.click('#tsume-back');
        expect(titles).toBe(1);
        expect(page.pending()).toBe(0);
    });

    it('失敗の手は知らせて、戻せる', () => {
        openProblem('easy', 0);
        const before = ui.state;
        tap(wrongPoint());
        expect(message()).toContain('戻せます');
        expect(page.element('#tsume-undo').disabled).toBe(false);
        expect(page.pending()).toBe(0);
        page.click('#tsume-undo');
        expect(ui.state).toBe(before);
        solve();
        expect(solvedCount()).toBe(1);
    });

    it('応手を待つ間は打てず、最初からにすると待ちが消える', () => {
        openProblem('hard', 0);
        tap(ui.data.k);
        expect(page.pending()).toBe(1);
        const after = ui.state;
        tap(ui.data.k);
        page.click('#tsume-hint');
        page.click('#tsume-undo');
        expect(ui.state).toBe(after);
        page.click('#tsume-reset');
        expect(page.pending()).toBe(0);
        expect(ui.first).toBe(true);
    });

    it('ヒントは打つ点を示す', () => {
        openProblem('normal', 0);
        page.click('#tsume-hint');
        expect(ui.hinted).toBe(ui.data.k);
        expect(page.element('#tsume-board').innerHTML).toContain('recommended');
        solve();
        expect(solvedCount()).toBe(1);
    });

    it('答えは決まるまで再生し、解けた印は付けない', () => {
        openProblem('hard', 0);
        page.click('#tsume-answer');
        page.click('#tsume-answer');
        expect(page.pending()).toBe(1);
        while (page.tick());
        expect(message()).toContain('答え');
        expect(solvedCount()).toBe(0);
    });

    it('答えの再生の途中で戻っても、タイマーが残らない', () => {
        openProblem('hard', 0);
        page.click('#tsume-answer');
        page.tick();
        page.click('#tsume-list-button');
        expect(page.pending()).toBe(0);
        page.click('#tsume-grid', { index: '1' });
        page.click('#tsume-answer');
        page.click('#tsume-back');
        expect(page.pending()).toBe(0);
    });
});
