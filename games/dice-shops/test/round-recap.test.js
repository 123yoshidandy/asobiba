import { describe, it, expect } from 'vitest';
import { recapRows, actorOf } from '../public/js/round-recap.js';

const names = ['あなた', 'CPU1', 'CPU2', 'CPU3'];

describe('前の番のあとのまとめ', () => {
    it('自分の次の席から順に、1席1行にまとめる', () => {
        const lines = ['CPU3が上がり', 'CPU1が引いた', 'CPU2：パス', 'CPU1は休み'];
        expect(recapRows({ lines, names, you: 2, since: 0 })).toEqual([
            { seat: 3, name: 'CPU3', text: '上がり' },
            { seat: 1, name: 'CPU1', text: '引いた、休み' }
        ]);
    });

    it('前の自分の番より前の行と、自分の行は入れない', () => {
        const lines = ['CPU1が古い手', 'あなたが出した', 'CPU2が出した'];
        const rows = recapRows({ lines, names, you: 0, since: 1 });
        expect(rows.map(r => r.name)).toEqual(['CPU2']);
        // 区切りが分からないとき（続きから）は、自分の最後の行のあと
        expect(recapRows({ lines, names, you: 0 })).toEqual(rows);
    });

    it('記録の古い行が落ちていても、総数で区切る', () => {
        const rows = recapRows({ lines: ['CPU1が前', 'CPU2があと'], total: 10, names, you: 0, since: 9 });
        expect(rows.map(r => r.text)).toEqual(['あと']);
    });

    it('始まってすぐは、自分の前に動いた人だけ。だれも動いていなければ空', () => {
        expect(recapRows({ lines: ['CPU1から始めます'], names, you: 0 })).toEqual([]);
        expect(recapRows({ lines: ['CPU1から始めます', 'CPU1が出した'], names, you: 0 }).map(r => r.name)).toEqual(['CPU1']);
    });

    it('記録の文字だけを使うので、伏せてあることは伏せたまま', () => {
        const [row] = recapRows({ lines: ['CPU1が山札から1枚引いた'], names, you: 0 });
        expect(row).toEqual({ seat: 1, name: 'CPU1', text: '山札から1枚引いた' });
    });

    it('名前が名前の先頭と重なっても取り違えない。名前で始まらない行は数えない', () => {
        expect(actorOf('たろうがが出した', ['たろう', 'たろうが'])).toEqual({ seat: 1, rest: '出した' });
        expect(actorOf('山札を切り直した', names)).toBe(null);
    });
});
