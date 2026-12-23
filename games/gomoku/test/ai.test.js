import { describe, it, expect } from 'vitest';
import { chooseMove, findVcf, normalizeLevel, Position, SEARCH, SHAPE, VALUE } from '../public/js/ai.js';
import { BLACK, WHITE } from '../public/js/rules.js';
import { board15 } from './helpers.js';

const sq = (r, c) => r * 15 + c;
const H = 0; // 横の方向

describe('形の表', () => {
    it('五・活四・四・活三・三・活二を見分ける', () => {
        const shape = (stones, r, c) => new Position(board15(stones), 15).shape(sq(r, c), BLACK, H);
        expect(shape({ X: [[7, 3], [7, 4], [7, 5], [7, 6]] }, 7, 7)).toBe(SHAPE.FIVE);
        expect(shape({ X: [[7, 4], [7, 5], [7, 6]] }, 7, 7)).toBe(SHAPE.OPEN4);          // .XXXX.
        expect(shape({ X: [[7, 4], [7, 5], [7, 6]], O: [[7, 3]] }, 7, 7)).toBe(SHAPE.FOUR); // OXXXX.
        expect(shape({ X: [[7, 4], [7, 6]], O: [] }, 7, 5)).toBe(SHAPE.OPEN3);           // .XXX.
        expect(shape({ X: [[7, 4], [7, 7]] }, 7, 5)).toBe(SHAPE.OPEN3);                  // .XX.X.（飛び三）
        expect(shape({ X: [[7, 4], [7, 6]], O: [[7, 3]] }, 7, 5)).toBe(SHAPE.THREE);     // OXXX.
        expect(shape({ X: [[7, 4]] }, 7, 5)).toBe(SHAPE.OPEN2);
        expect(shape({ X: [[7, 1], [7, 2], [7, 3]] }, 7, 0)).toBe(SHAPE.FOUR);           // 盤の端は止まっている
        expect(shape({ X: [[7, 5], [7, 6], [7, 8]] }, 7, 7)).toBe(SHAPE.OPEN4);           // 真ん中を埋めて .XXXX.
        expect(shape({ X: [[7, 4], [7, 5], [7, 8]] }, 7, 6)).toBe(SHAPE.FOUR);             // XXX.X の飛び四
    });

    it('四四と四三は止められない形として高く見る', () => {
        const pos = new Position(board15({ X: [[7, 4], [7, 5], [7, 6], [4, 7], [5, 7], [6, 7]], O: [[7, 3], [3, 7]] }), 15);
        expect(pos.value(sq(7, 7), BLACK)).toBe(VALUE.WIN);
        const pos2 = new Position(board15({ X: [[7, 4], [7, 5], [7, 6], [5, 7], [6, 7]], O: [[7, 3]] }), 15);
        expect(pos2.value(sq(7, 7), BLACK)).toBe(VALUE.FOUR_THREE);
    });

    it('置いて外すと、枠の値が元に戻る', () => {
        const pos = new Position(board15({ X: [[7, 7]], O: [[6, 6]] }), 15);
        const score = pos.score;
        pos.place(sq(8, 8), BLACK);
        expect(pos.score).toBeGreaterThan(score);
        pos.remove(sq(8, 8));
        expect(pos.score).toBe(score);
    });
});

describe('手の選び方', () => {
    const levels = ['easy', 'normal', 'strong'];

    it('最初の手は真ん中', () => {
        levels.forEach(level => expect(chooseMove(board15(), 15, BLACK, { level }).sq).toBe(sq(7, 7)));
    });

    it('五にできるなら、ふつう・つよいは打つ', () => {
        const board = board15({ X: [[7, 4], [7, 5], [7, 6], [7, 7]], O: [[8, 4], [8, 5], [8, 6], [8, 7], [7, 3]] });
        ['normal', 'strong'].forEach(level => expect(chooseMove(board, 15, BLACK, { level }).sq).toBe(sq(7, 8)));
    });

    it('旧い強さの id は、今の3段階に読み替える', () => {
        expect(['expert', 'hard', 'strong'].map(normalizeLevel)).toEqual(['strong', 'strong', 'strong']);
        expect(['easy', 'normal', null, undefined, 'xyz', 'toString'].map(normalizeLevel)).toEqual(['easy', 'normal', 'normal', 'normal', 'normal', 'normal']);
        const board = board15({ X: [[7, 4], [7, 5], [7, 6], [7, 7]], O: [[8, 4], [8, 5], [8, 6], [8, 7], [7, 3]] });
        expect(chooseMove(board, 15, BLACK, { level: 'hard' })).toEqual(chooseMove(board, 15, BLACK, { level: 'strong' }));
    });

    it('やさしい < ふつう <= つよい：五にできる局面を、五にする割合が増える（やさしいはほとんど無作為）', () => {
        // 横に四つ並べた形を、場所を変えて20通り。局面の数で決まるので、マシンの速さによらない
        const rate = (level) => {
            let hits = 0;
            for (let i = 0; i < 20; i++) {
                const r = 2 + (i % 10);
                const c = 3 + Math.floor(i / 10) * 4;
                const board = board15({ X: [[r, c], [r, c + 1], [r, c + 2], [r, c + 3]], O: [[r + 1, c], [r + 1, c + 1], [r + 1, c + 2], [r + 1, c + 3], [r, c - 1]] });
                const choice = chooseMove(board, 15, BLACK, { level });
                expect(board[choice.sq], `${level} ${i}`).toBe(0);
                if (choice.sq === sq(r, c + 4)) hits++;
            }
            return hits / 20;
        };
        expect(rate('easy')).toBeLessThan(0.3);
        expect(rate('normal')).toBe(1);
        expect(rate('strong')).toBe(1);
    });

    it('相手の四は止める（ふつう・つよい）', () => {
        const board = board15({ X: [[7, 4], [7, 5], [7, 6], [7, 7], [2, 2]], O: [[7, 3], [9, 9], [10, 10]] });
        ['normal', 'strong'].forEach(level => expect(chooseMove(board, 15, WHITE, { level })).toMatchObject({ sq: sq(7, 8), reason: 'block' }));
    });

    it('相手の活三は端を止める（ふつう・つよい）', () => {
        const board = board15({ X: [[7, 5], [7, 6], [7, 7], [3, 11]], O: [[9, 9], [11, 2]] });
        ['normal', 'strong'].forEach(level => {
            const { sq: move } = chooseMove(board, 15, WHITE, { level });
            expect([sq(7, 4), sq(7, 8), sq(7, 3), sq(7, 9)]).toContain(move);
        });
    });

    it('自分の活三は活四にする', () => {
        const board = board15({ X: [[7, 5], [7, 6], [7, 7]], O: [[9, 9], [10, 9]] });
        ['normal', 'strong'].forEach(level => expect([sq(7, 4), sq(7, 8)]).toContain(chooseMove(board, 15, BLACK, { level }).sq));
    });

    it('VCF：四を続けて勝つ筋を見つける', () => {
        // 横の三（止められている）と、縦の三（止められている）を、四で続けて四三にする
        const board = board15({
            X: [[7, 5], [7, 6], [7, 7], [4, 9], [5, 9], [6, 9]],
            O: [[7, 4], [3, 9], [12, 12], [12, 13], [13, 12]]
        });
        const pos = new Position(board, 15);
        const line = findVcf(pos, BLACK, 8);
        expect(line).not.toBe(null);
        expect(chooseMove(board, 15, BLACK, { level: 'strong' }).reason).toMatch(/vcf|win/);
    });

    it('同じ局面なら同じ手（乱数は盤から作る）', () => {
        const board = board15({ X: [[7, 7], [8, 8]], O: [[7, 8]] });
        levels.forEach(level => expect(chooseMove(board, 15, WHITE, { level })).toEqual(chooseMove(board, 15, WHITE, { level })));
    });

    it('読みは節の数で決まり、時計によらず同じ手（時間は長めの安全弁だけ）', () => {
        const board = board15({ X: [[7, 7], [8, 8], [6, 8]], O: [[7, 8], [8, 7], [6, 7]] });
        ['normal', 'strong'].forEach(level => {
            expect(SEARCH[level].maxMs).toBeGreaterThanOrEqual(3000);
            // 時計が進まなくても、実際の時計でも、同じ手
            expect(chooseMove(board, 15, BLACK, { level, now: () => 0 })).toEqual(chooseMove(board, 15, BLACK, { level }));
        });
    });

    it('10路でも動く', () => {
        const board = new Array(100).fill(0);
        board[44] = BLACK;
        levels.forEach(level => {
            const { sq: move } = chooseMove(board, 10, WHITE, { level });
            expect(board[move]).toBe(0);
        });
    });

    it('読みの時間を打ち切れる', () => {
        const board = board15({ X: [[7, 7], [8, 8], [6, 8]], O: [[7, 8], [8, 7]] });
        const started = Date.now();
        expect(chooseMove(board, 15, BLACK, { level: 'strong', maxMs: 5 }).sq).toBeGreaterThanOrEqual(0);
        expect(Date.now() - started).toBeLessThan(1000);
    });
});

describe('ふつうの見落とし', () => {
    // 離れた所の石を少しずつ変えた 100 局面（相手にも自分にも、すぐ決まる形はない）
    const boards = Array.from({ length: 100 }, (_, i) => board15({ X: [[7, 7], [i % 5, i % 15]], O: [[6, 6], [13 + (i % 2), (i * 7) % 15]] }));
    const slips = (options) => boards.filter(board => chooseMove(board, 15, BLACK, { level: 'normal', ...options }).reason === 'slip').length;

    it('CPU の手（slip: true）は、ときどき読まずに打つ。指定しなければ見落とさない', () => {
        expect(slips({ slip: true })).toBeGreaterThan(5);
        expect(slips({ slip: true })).toBeLessThan(45);
        expect(slips({})).toBe(0);
    });

    it('見落とすときでも、五は打ち、相手の四は止める', () => {
        const four = [[7, 4], [7, 5], [7, 6], [7, 7]];
        for (let i = 0; i < 50; i++) {
            const other = [[0, i % 15], [2, (i * 7) % 15], [12, (i * 3) % 15]];
            expect([sq(7, 3), sq(7, 8)]).toContain(chooseMove(board15({ X: four, O: other }), 15, BLACK, { level: 'normal', slip: true }).sq);
            expect(chooseMove(board15({ X: other, O: [...four] }), 15, BLACK, { level: 'normal', slip: true }).reason).toBe('block');
        }
    });
});
