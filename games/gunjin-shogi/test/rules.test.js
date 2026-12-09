import { describe, it, expect } from 'vitest';
import {
    ARMY, ZONE_SIZE, CELLS, COLS, TYPES, TYPE_IDS, zoneCells, isValidLayout, reachFrom, legalMoves, resolveClash, outcomeOf, normalizeLevel, squareOf
} from '../public/js/rules.js';

// 盤（マス → { seat, type }）を作る
const cellsOf = (pieces) => {
    const cells = Array(CELLS).fill(null);
    Object.entries(pieces).forEach(([sq, [seat, type]]) => { cells[Number(sq)] = { seat, type }; });
    return cells;
};
const sq = (r, c) => squareOf(r, c);
const sorted = (list) => [...list].sort((a, b) => a - b);

describe('駒と陣', () => {
    it('21枚の内訳：9階級＋騎兵・戦車・飛行機・工兵・地雷が各2、スパイと軍旗が各1', () => {
        expect(ARMY).toHaveLength(ZONE_SIZE);
        expect(ARMY.filter(t => t === 'jirai')).toHaveLength(2);
        expect(ARMY.filter(t => t === 'gunki')).toHaveLength(1);
        expect(TYPE_IDS).toHaveLength(16);
    });

    it('陣は手前の3段（席0）と上の3段（席1）で、重ならない', () => {
        const a = zoneCells(0);
        const b = zoneCells(1);
        expect(a).toHaveLength(ZONE_SIZE);
        expect(a.every(s => Math.floor(s / COLS) >= 5)).toBe(true);
        expect(b.every(s => Math.floor(s / COLS) <= 2)).toBe(true);
    });

    it('配置は、内訳が合うときだけ正しい', () => {
        expect(isValidLayout([...ARMY])).toBe(true);
        expect(isValidLayout([...ARMY].reverse())).toBe(true);
        expect(isValidLayout(ARMY.slice(1))).toBe(false);
        expect(isValidLayout([...ARMY.slice(1), 'chujo'])).toBe(false);
        expect(isValidLayout([...ARMY.slice(1), 'nazo'])).toBe(false);
        expect(isValidLayout(null)).toBe(false);
    });

    it('旧い強さの名前は今の名前に読み替える', () => {
        expect(['hard', 'expert', 'practice', 'strong', 'easy', 'normal', 'x', undefined].map(normalizeLevel))
            .toEqual(['strong', 'strong', 'easy', 'strong', 'easy', 'normal', 'normal', 'normal']);
    });
});

describe('動き方', () => {
    it('ふつうの駒は縦横に1マス。斜めには動けず、自分の駒のマスには行けない', () => {
        const cells = cellsOf({ [sq(4, 3)]: [0, 'shosa'], [sq(3, 3)]: [0, 'taii'], [sq(4, 4)]: [1, 'jirai'] });
        expect(sorted(reachFrom(cells, sq(4, 3), 0, 'shosa'))).toEqual(sorted([sq(5, 3), sq(4, 2), sq(4, 4)]));
    });

    it('盤の端では外へ出ない', () => {
        const cells = cellsOf({ 0: [0, 'taisho'] });
        expect(sorted(reachFrom(cells, 0, 0, 'taisho'))).toEqual([1, COLS]);
    });

    it('騎兵は縦横に2マスまで。駒は飛び越せない', () => {
        const cells = cellsOf({ [sq(4, 3)]: [0, 'kihei'], [sq(4, 5)]: [0, 'shoi'], [sq(2, 3)]: [1, 'taisho'] });
        const reach = reachFrom(cells, sq(4, 3), 0, 'kihei');
        expect(reach).toContain(sq(4, 4));          // 右は1マスだけ（2マス先は自分の駒）
        expect(reach).not.toContain(sq(4, 5));
        expect(reach).toContain(sq(4, 1));          // 左は2マス
        expect(reach).toContain(sq(2, 3));          // 上は2マス先の相手にぶつかれる
        expect(reach).toContain(sq(3, 3));
    });

    it('騎兵は、間に駒があれば先へ行けない', () => {
        const cells = cellsOf({ [sq(4, 3)]: [0, 'kihei'], [sq(3, 3)]: [1, 'shoi'] });
        const reach = reachFrom(cells, sq(4, 3), 0, 'kihei');
        expect(reach).toContain(sq(3, 3));
        expect(reach).not.toContain(sq(2, 3));
    });

    it('戦車は前へ2マスまで、横と後ろへは1マス（席によって前が逆）', () => {
        const up = cellsOf({ [sq(4, 3)]: [0, 'sensha'] });
        expect(sorted(reachFrom(up, sq(4, 3), 0, 'sensha'))).toEqual(sorted([sq(3, 3), sq(2, 3), sq(5, 3), sq(4, 2), sq(4, 4)]));
        const down = cellsOf({ [sq(3, 3)]: [1, 'sensha'] });
        expect(sorted(reachFrom(down, sq(3, 3), 1, 'sensha'))).toEqual(sorted([sq(4, 3), sq(5, 3), sq(2, 3), sq(3, 2), sq(3, 4)]));
    });

    it('飛行機は縦横に4マスまで、駒を飛び越える（自分の駒のマスには止まれない）', () => {
        const cells = cellsOf({ [sq(7, 0)]: [0, 'hikoki'], [sq(6, 0)]: [0, 'shoi'], [sq(3, 0)]: [1, 'taisho'] });
        const reach = reachFrom(cells, sq(7, 0), 0, 'hikoki');
        expect(reach).not.toContain(sq(6, 0));
        expect(reach).toContain(sq(5, 0));
        expect(reach).toContain(sq(3, 0));          // 4マス先の相手の駒にはぶつかれる
        expect(reach).not.toContain(sq(2, 0));      // 5マス先へは届かない
        expect(reach).toContain(sq(7, 4));
        expect(reach).not.toContain(sq(7, 5));
    });

    it('地雷と軍旗は動かない。動ける手は自分の駒だけから数える', () => {
        const cells = cellsOf({ [sq(7, 0)]: [0, 'jirai'], [sq(7, 1)]: [0, 'gunki'], [sq(6, 3)]: [0, 'shoi'], [sq(0, 0)]: [1, 'taisho'] });
        const moves = legalMoves(cells, 0);
        expect(moves.every(m => m.from === sq(6, 3))).toBe(true);
        expect(moves.length).toBe(4);
    });
});

describe('審判の判定', () => {
    it('強いほうが残り、同じ強さなら相打ち', () => {
        expect(resolveClash('taisa', 'chusa')).toBe('attacker');
        expect(resolveClash('chusa', 'taisa')).toBe('defender');
        expect(resolveClash('taisa', 'taisa')).toBe('tie');
        expect(resolveClash('shosa', 'sensha')).toBe('tie');
        expect(resolveClash('chusa', 'hikoki')).toBe('tie');
    });

    it('強さの並び：騎兵は少尉の上、中尉の下。工兵は最も弱い（スパイを除く）', () => {
        expect(resolveClash('kihei', 'shoi')).toBe('attacker');
        expect(resolveClash('chui', 'kihei')).toBe('attacker');
        expect(resolveClash('shoi', 'kohei')).toBe('attacker');
        expect(resolveClash('kohei', 'spy')).toBe('attacker');
    });

    it('軍旗は、どの駒がぶつかっても取られる', () => {
        TYPE_IDS.filter(t => t !== 'jirai' && t !== 'gunki').forEach(t => expect(resolveClash(t, 'gunki')).toBe('attacker'));
    });

    it('地雷は、工兵以外を負かす（飛行機も）。工兵は地雷を取り除く', () => {
        TYPE_IDS.filter(t => !['jirai', 'gunki', 'kohei'].includes(t)).forEach(t => expect(resolveClash(t, 'jirai')).toBe('defender'));
        expect(resolveClash('kohei', 'jirai')).toBe('attacker');
    });

    it('スパイは、自分から大将にぶつかったときだけ勝つ', () => {
        expect(resolveClash('spy', 'taisho')).toBe('attacker');
        expect(resolveClash('taisho', 'spy')).toBe('attacker');
        expect(resolveClash('spy', 'chujo')).toBe('defender');
        expect(resolveClash('chujo', 'spy')).toBe('attacker');
        expect(resolveClash('spy', 'spy')).toBe('tie');
    });

    it('攻め手から見た結果（勝ち・負け・相打ち）', () => {
        expect(outcomeOf('taisho', 'shoi')).toBe('win');
        expect(outcomeOf('shoi', 'taisho')).toBe('lose');
        expect(outcomeOf('chui', 'chui')).toBe('tie');
    });

    it('強さは大将が最も大きい', () => {
        expect(TYPES.taisho.power).toBe(Math.max(...TYPE_IDS.map(t => TYPES[t].power)));
    });
});
