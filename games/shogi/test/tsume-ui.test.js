/**
 * 詰将棋の画面の操作の流れ（一覧→解く→解けた印→次の問題、外れの手と戻す、ヒント、答え、成りの選択）
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createTsumePage } from 'test-kit/tsume-page.js';
import TsumeUI from '../public/js/tsume-ui.js';
import { PROBLEMS } from '../public/js/tsume-data.js';
import { Position, moveFrom, moveTo, isDrop, dropType, isPromote, PROMOTE_FLAG } from '../public/js/rules.js';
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
const select = (m) => {
    if (isDrop(m)) page.click('#tsume-hand-bottom', { drop: String(dropType(m)) });
    else page.click('#tsume-board', { sq: String(moveFrom(m)) });
};
// 画面の盤・持ち駒・成りの選択を押して、1手指す
const play = (m) => {
    select(m);
    page.click('#tsume-board', { sq: String(moveTo(m)) });
    if (page.element('#promote').open) page.click(isPromote(m) ? '#promote-yes' : '#promote-no');
};
const playToMate = () => {
    while (!ui.done) {
        play(ui.left === (ui.progress.length + 1) / 2 ? ui.problem.k : attackerMove(ui.pos, ui.left));
        while (page.tick());
    }
};
const wrongMove = () => ui.pos.legalMoves().find(m => m !== ui.problem.k);
const solvedCount = () => JSON.parse(page.store.get('shogi.tsume') ?? '{"solved":[]}').solved.length;
// 最初の手が、成る・成らないを選べる問題
const promotionProblem = () => {
    for (const length of [1, 3, 5]) {
        const index = PROBLEMS[length].findIndex(({ p, k }) => !isDrop(k) && Position.fromSfen(p).legalMoves().includes(k ^ PROMOTE_FLAG));
        if (index >= 0) return { length, index };
    }
    return null;
};

describe('詰将棋の画面', () => {
    it.each([1, 3, 5])('%i手詰：解くと印が付き、次の問題へ進める', (length) => {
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
        openProblem(3, 0);
        const before = ui.pos.toSfen();
        play(wrongMove());
        expect(message()).toContain('戻せます');
        expect(page.element('#tsume-undo').disabled).toBe(false);
        // 玉方の逃れる手を見せる前に戻すと、待ちが消える
        page.click('#tsume-undo');
        expect(ui.pos.toSfen()).toBe(before);
        expect(page.pending()).toBe(0);
        // 見せたあとでも戻せる
        play(wrongMove());
        while (page.tick());
        expect(message()).toContain('戻せます');
        page.click('#tsume-undo');
        expect(ui.pos.toSfen()).toBe(before);
        playToMate();
        expect(solvedCount()).toBe(1);
    });

    it('応手を待つ間は指せず、最初からにすると待ちが消える', () => {
        openProblem(5, 0);
        play(ui.problem.k);
        expect(page.pending()).toBe(1);
        const sfen = ui.pos.toSfen();
        page.click('#tsume-board', { sq: '0' });
        page.click('#tsume-hint');
        page.click('#tsume-undo');
        expect(ui.pos.toSfen()).toBe(sfen);
        page.click('#tsume-reset');
        expect(page.pending()).toBe(0);
        expect(ui.pos.toSfen()).toBe(ui.problem.p);
    });

    it('ヒントは2回目で行き先まで示す', () => {
        openProblem(1, 0);
        page.click('#tsume-hint');
        expect(ui.hinted.to).toBeUndefined();
        page.click('#tsume-hint');
        expect(ui.hinted.to).toBeTypeOf('number');
    });

    it('ヒントは動かす駒を示し、解けば印が付く', () => {
        openProblem(1, 0);
        page.click('#tsume-hint');
        expect(ui.hinted).not.toBeNull();
        expect(message()).toContain('ヒント');
        playToMate();
        expect(solvedCount()).toBe(1);
    });

    it('答えは詰みまで再生し、解けた印は付けない', () => {
        openProblem(5, 0);
        page.click('#tsume-answer');
        page.click('#tsume-answer');
        expect(page.pending()).toBe(1);
        while (page.tick());
        expect(message()).toContain('答え');
        expect(solvedCount()).toBe(0);
    });

    it('答えの再生の途中で戻っても、タイマーが残らない', () => {
        openProblem(5, 0);
        page.click('#tsume-answer');
        page.tick();
        page.click('#tsume-list-button');
        expect(page.pending()).toBe(0);
        page.click('#tsume-grid', { index: '1' });
        page.click('#tsume-answer');
        page.click('#tsume-back');
        expect(page.pending()).toBe(0);
    });

    it('成るかどうかを選んで指せる', () => {
        const found = promotionProblem();
        expect(found).not.toBeNull();
        openProblem(found.length, found.index);
        const before = ui.pos.toSfen();
        select(ui.problem.k);
        page.click('#tsume-board', { sq: String(moveTo(ui.problem.k)) });
        expect(page.element('#promote').open).toBe(true);
        page.element('#promote').close();
        expect(ui.pos.toSfen()).toBe(before);
        // 閉じたあとも駒は選ばれたままなので、行き先をもう一度押して選ぶ
        page.click('#tsume-board', { sq: String(moveTo(ui.problem.k)) });
        page.click(isPromote(ui.problem.k) ? '#promote-yes' : '#promote-no');
        expect(page.element('#promote').open).toBe(false);
        expect(ui.pos.toSfen()).not.toBe(before);
        expect(ui.failed).toBeNull();
    });
});
