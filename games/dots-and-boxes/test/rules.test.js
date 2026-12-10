import { describe, it, expect } from 'vitest';
import { createState, geometry, legalActions, applyAction, edgeReason, completes, gives, capturableBoxes, capturingEdges, SIZES } from '../public/js/rules.js';

// 線の番号：横線 r*size+c、縦線 size*(size+1) + r*(size+1)+c
const h = (size, r, c) => r * size + c;
const v = (size, r, c) => size * (size + 1) + r * (size + 1) + c;

// 引く（席は手番の人。取らなければ手番が回る）
const play = (state, ...edges) => edges.reduce((s, e) => applyAction(s, { type: 'line', e }), state);

describe('盤', () => {
    it.each([[3, 24, 9], [4, 40, 16], [5, 60, 25]])('%i×%i マス：線 %i 本・四角 %i 個', (size, edges, boxes) => {
        const g = geometry(size);
        expect(g.edges).toBe(edges);
        expect(g.boxes).toBe(boxes);
        // どのマスも4辺、内側の線は2つのマスに、外周の線は1つのマスに接する
        g.boxEdges.forEach(es => expect(new Set(es).size).toBe(4));
        expect(g.edgeBoxes.filter(bs => bs.length === 1)).toHaveLength(4 * size);
        expect(g.edgeBoxes.filter(bs => bs.length === 2)).toHaveLength(edges - 4 * size);
    });

    it('マス (0, 0) の4辺は、上・下・左・右の線', () => {
        expect(geometry(3).boxEdges[0]).toEqual([h(3, 0, 0), h(3, 1, 0), v(3, 0, 0), v(3, 0, 1)]);
    });

    it('大きさと人数が範囲外なら作れない', () => {
        expect(() => createState({ size: 6 })).toThrow();
        expect(() => createState({ players: 1 })).toThrow();
        expect(() => createState({ players: 5 })).toThrow();
        expect(SIZES).toEqual([3, 4, 5]);
    });
});

describe('線を引く', () => {
    it('最初は全部の線が引ける。引いた線は引き直せない', () => {
        const s = createState({ size: 3, players: 2 });
        expect(legalActions(s)).toHaveLength(24);
        const t = play(s, 0);
        expect(legalActions(t)).toHaveLength(23);
        expect(edgeReason(t, 0)).toEqual({ code: 'drawn' });
        expect(edgeReason(t, 99)).toEqual({ code: 'range' });
        expect(edgeReason(t, 1.5)).toEqual({ code: 'range' });
        expect(() => applyAction(t, { type: 'line', e: 0 })).toThrow();
    });

    it('四角ができなければ、手番が次の席へ回る。元の状態は変わらない', () => {
        const s = createState({ size: 3, players: 3, first: 1 });
        const t = applyAction(s, { type: 'line', e: 0 });
        expect(t.current).toBe(2);
        expect(play(t, 1).current).toBe(0);
        expect(s.current).toBe(1);
        expect(s.edges[0]).toBe(-1);
    });
});

describe('四角を取る', () => {
    it('3辺目を引くと相手が取れる。取ったら続けて引き、スコアに数える', () => {
        let s = createState({ size: 3, players: 2, first: 0 });
        s = play(s, h(3, 0, 0), h(3, 3, 0)); // 席0 上、席1 下（遠い線）
        s = play(s, h(3, 1, 0), h(3, 3, 1)); // 席0 マス0 の下、席1
        s = play(s, v(3, 0, 0)); // 席0 が 3辺目（上・下・左）を作る
        expect(s.current).toBe(1);
        expect(capturableBoxes(s)).toEqual([0]);
        expect(completes(s, v(3, 0, 1))).toEqual([0]);
        expect(capturingEdges(s)).toEqual([v(3, 0, 1)]);
        s = play(s, v(3, 0, 1)); // 席1 が取る
        expect(s.boxes[0]).toBe(1);
        expect(s.scores).toEqual([0, 1]);
        expect(s.current).toBe(1); // 続けて席1
        s = play(s, h(3, 3, 2));
        expect(s.current).toBe(0);
    });

    it('1本で2つ同時に取れる', () => {
        let s = createState({ size: 3, players: 2, first: 0 });
        // マス0 とマス1 の、共有の縦線 v(0,1) 以外の6辺を引く（途中で取れるものはない）
        const edges = [h(3, 0, 0), h(3, 1, 0), v(3, 0, 0), h(3, 0, 1), h(3, 1, 1), v(3, 0, 2)];
        s = play(s, ...edges);
        expect(completes(s, v(3, 0, 1))).toEqual([0, 1]);
        const before = s.current;
        s = play(s, v(3, 0, 1));
        expect(s.scores[before]).toBe(2);
        expect(s.current).toBe(before);
    });

    it('3辺目を作る線の数（相手に渡す数）', () => {
        let s = createState({ size: 3, players: 2 });
        s = play(s, h(3, 0, 0), h(3, 1, 0)); // マス0 は2辺
        expect(gives(s, v(3, 0, 0))).toBe(1);   // マス0 が3辺になる
        expect(gives(s, v(3, 1, 0))).toBe(0);
        // マス0 とマス3 は h(1,0) を共有する。マス3 が2辺なら、その線は2つ渡す
        s = play(s, h(3, 2, 0), v(3, 1, 0));
        expect(gives(s, v(3, 0, 0))).toBe(1);
    });
});

describe('終わり', () => {
    // 全部の線を、取れる線を先に引く順で引いて、終わらせる
    function finish(state, pick = (acts) => acts[0].e) {
        let s = state;
        while (!s.result) {
            const caps = capturingEdges(s);
            s = applyAction(s, { type: 'line', e: caps.length ? caps[0] : pick(legalActions(s)) });
        }
        return s;
    }

    it('すべての線が引かれたら終わり。四角の合計は盤の四角の数', () => {
        for (const size of SIZES) {
            const s = finish(createState({ size, players: 2 }));
            expect(s.drawn).toBe(geometry(size).edges);
            expect(s.scores.reduce((a, b) => a + b, 0)).toBe(size * size);
            expect(s.boxes.every(o => o >= 0)).toBe(true);
            expect(legalActions(s)).toEqual([]);
            expect(edgeReason(s, 0)).toEqual({ code: 'over' });
            expect(s.result.scores).toEqual(s.scores);
        }
    });

    it('四角の数がいちばん多い人が勝ち。同数なら同点（全員が勝者）', () => {
        const odd = finish(createState({ size: 3, players: 2 }));
        expect(odd.result.winners).toHaveLength(1);
        expect(odd.result.winners[0]).toBe(odd.scores[0] > odd.scores[1] ? 0 : 1);
        // 4×4 を、2人が 8 つずつ取る形は作りにくいので、勝者の決め方を直接確かめる
        const s = createState({ size: 3, players: 4 });
        const last = { ...s, edges: s.edges.map(() => 0), drawn: 23, scores: [3, 3, 2, 1] };
        last.edges[23] = -1;
        last.sides = last.sides.map(() => 4);
        last.sides[8] = 3;
        last.boxes = last.boxes.map(() => 0);
        last.boxes[8] = -1;
        last.current = 2;
        const end = applyAction(last, { type: 'line', e: 23 });
        expect(end.scores).toEqual([3, 3, 3, 1]);
        expect(end.result.winners).toEqual([0, 1, 2]);
    });

    it('どの人数・どの大きさでも、手番は席の順に回る', () => {
        for (const players of [2, 3, 4]) {
            let s = createState({ size: 3, players, first: players - 1 });
            const seen = [];
            for (let i = 0; i < players; i++) {
                seen.push(s.current);
                // 取れない線（外周の遠い線）を引く
                s = applyAction(s, { type: 'line', e: legalActions(s).find(a => gives(s, a.e) === 0).e });
            }
            expect(seen).toEqual(Array.from({ length: players }, (_, i) => (players - 1 + i) % players));
        }
    });
});
