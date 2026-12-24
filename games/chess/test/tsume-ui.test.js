/**
 * 詰めチェスの画面の操作の流れ（一覧→解く→解けた印→次の問題、外れの手と戻す、ヒント、答え、成り）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createTsumePage } from 'test-kit/tsume-page.js';
import TsumeUI from '../public/js/tsume-ui.js';
import { PROBLEMS } from '../public/js/tsume-data.js';
import { Position, moveToUci } from '../public/js/rules.js';
import { attackerMove } from '../public/js/tsume.js';

vi.mock('../public/js/music.js', () => ({ music: { play: () => {} } }));

let page;
let ui;
let titles;

beforeEach(() => {
    page = createTsumePage();
    titles = 0;
    ui = new TsumeUI({ showTitle: () => titles++ });
});

const message = () => page.element('#tsume-message').textContent;
const openProblem = (length, index) => {
    page.click('#open-tsume');
    page.click('#tsume-tabs', { value: String(length) });
    page.click('#tsume-grid', { index: String(index) });
};
// 画面の盤とプロモーションの選択を押して、1手指す
const play = (uci) => {
    page.click('#tsume-board', { sq: uci.slice(0, 2) });
    page.click('#tsume-board', { sq: uci.slice(2, 4) });
    if (uci.length > 4) page.click('#promo-choices', { promo: uci[4] });
};
const playToMate = () => {
    while (!ui.done) {
        play(ui.left === ui.progress.length ? ui.problem.k : moveToUci(attackerMove(ui.pos, ui.left)));
        while (page.tick());
    }
};
// 指すと詰まなくなる手
const wrongMove = () => {
    for (const m of ui.pos.legalMoves()) {
        const uci = moveToUci(m);
        if (uci !== ui.problem.k && uci.length === 4) return uci;
    }
    return null;
};
const solvedCount = () => JSON.parse(page.store.get('chess.tsume') ?? '{"solved":[]}').solved.length;

describe('詰めチェスの画面', () => {
    it.each([1, 2, 3])('%i手詰め：解くと印が付き、次の問題へ進める', (length) => {
        openProblem(length, 0);
        expect(page.element('#screen-tsume').hidden).toBe(false);
        playToMate();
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

    it('詰まない手は知らせて、戻せる', () => {
        openProblem(2, 0);
        const before = ui.pos.fen();
        play(wrongMove());
        expect(message()).toContain('詰みません');
        expect(page.element('#tsume-undo').disabled).toBe(false);
        // 黒の逃れる手を見せる前に戻すと、待ちが消える
        expect(page.pending()).toBe(1);
        page.click('#tsume-board', { sq: ui.problem.k.slice(0, 2) });
        expect(ui.selected).toBeNull();
        page.click('#tsume-undo');
        expect(ui.pos.fen()).toBe(before);
        expect(page.pending()).toBe(0);
        // 見せたあとでも戻せる
        play(wrongMove());
        while (page.tick());
        expect(message()).toContain('戻せます');
        page.click('#tsume-undo');
        expect(ui.pos.fen()).toBe(before);
        expect(page.element('#tsume-undo').disabled).toBe(true);
        playToMate();
        expect(solvedCount()).toBe(1);
    });

    it('応手を待つ間は指せず、最初からにすると待ちが消える', () => {
        openProblem(3, 0);
        play(ui.problem.k);
        expect(page.pending()).toBe(1);
        const fen = ui.pos.fen();
        page.click('#tsume-board', { sq: 'a1' });
        page.click('#tsume-hint');
        page.click('#tsume-undo');
        expect(ui.pos.fen()).toBe(fen);
        page.click('#tsume-reset');
        expect(page.pending()).toBe(0);
        expect(ui.pos.fen()).toBe(new Position(ui.problem.p).fen());
    });

    it('ヒントは2回目で行き先まで示す', () => {
        openProblem(1, 0);
        page.click('#tsume-hint');
        expect(ui.hintTarget).toBeNull();
        page.click('#tsume-hint');
        expect(ui.hintTarget).toBe(ui.problem.k.slice(2, 4));
    });

    it('ヒントは動かす駒を示し、解けば印が付く', () => {
        openProblem(1, 0);
        page.click('#tsume-hint');
        expect(ui.hintSquare).toBe(ui.problem.k.slice(0, 2));
        expect(page.element('#tsume-board').innerHTML).toContain('recommended');
        playToMate();
        expect(solvedCount()).toBe(1);
    });

    it('答えは詰みまで再生し、解けた印は付けない', () => {
        openProblem(3, 0);
        page.click('#tsume-answer');
        page.click('#tsume-answer');
        expect(page.pending()).toBe(1);
        while (page.tick());
        expect(message()).toContain('答え');
        expect(solvedCount()).toBe(0);
    });

    it('答えの再生の途中で戻っても、タイマーが残らない', () => {
        openProblem(3, 0);
        page.click('#tsume-answer');
        page.tick();
        page.click('#tsume-list-button');
        expect(page.pending()).toBe(0);
        page.click('#tsume-grid', { index: '1' });
        page.click('#tsume-answer');
        page.click('#tsume-back');
        expect(page.pending()).toBe(0);
    });

    it('成る駒を選んで指せる', () => {
        const index = PROBLEMS[2].concat(PROBLEMS[3]).findIndex(p => p.k.length > 4);
        const length = index < PROBLEMS[2].length ? 2 : 3;
        openProblem(length, index % PROBLEMS[2].length);
        page.click('#tsume-board', { sq: ui.problem.k.slice(0, 2) });
        page.click('#tsume-board', { sq: ui.problem.k.slice(2, 4) });
        expect(page.element('#promo').open).toBe(true);
        page.click('#promo-choices', { promo: ui.problem.k[4] });
        expect(page.element('#promo').open).toBe(false);
        expect(ui.left).toBe(length - 1);
    });
});
