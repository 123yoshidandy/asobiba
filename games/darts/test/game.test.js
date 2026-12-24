import { describe, it, expect } from 'vitest';
import Game, { normalizeOptions, ROUND_LIMITS, bustText } from '../public/js/game.js';
import { aimPoint } from '../public/js/board.js';
import { game, exact } from './helpers.js';

// 狙った場所の中央に、ばらつき最小で投げる（5mm 以内。輪の幅より小さいので、中央なら同じ場所に当たる）
const at = (g, kind, n) => {
    const p = aimPoint(kind, n);
    const seat = g.current;
    expect(g.applyCommand(seat, exact(p.x, p.y)), g.lastError).toBe(true);
    return g.events.filter(e => e.type === 'throw').at(-1);
};
// 外す（盤の外）
const miss = (g) => { expect(g.applyCommand(g.current, exact(0, -195)), g.lastError).toBe(true); };

describe('番と投げる操作', () => {
    it('1回の番は 3 投で、次の席に移る。先手はシードから決まる', () => {
        const g = game(3);
        const first = g.current;
        expect(g.first).toBe(first);
        miss(g); miss(g);
        expect(g.current).toBe(first);
        miss(g);
        expect(g.current).toBe((first + 1) % 3);
        expect(g.dartsLeft).toBe(3);
    });

    it('一巡すると、ラウンドが進む', () => {
        const g = game(2);
        expect(g.round).toBe(1);
        for (let i = 0; i < 6; i++) miss(g);
        expect(g.round).toBe(2);
    });

    it('番でない席・形の正しくない操作は断り、状態を変えない', () => {
        const g = game(2);
        const before = JSON.stringify({ s: g.state, c: g.commands });
        const other = 1 - g.current;
        for (const [seat, command] of [[other, exact(0, 0)], [g.current, null], [g.current, { type: 'fire' }], [g.current, { type: 'throw', x: 'a', y: 0, spread: 10, seed: 1 }], [g.current, { type: 'throw', x: 0, y: 0, spread: NaN, seed: 1 }], [9, exact(0, 0)]]) {
            expect(g.applyCommand(seat, command)).toBe(false);
            expect(g.lastError).toBeTruthy();
        }
        expect(JSON.stringify({ s: g.state, c: g.commands })).toBe(before);
    });

    it('記録される項目は決まっていて、範囲に丸められる', () => {
        const g = game(2);
        g.applyCommand(g.current, { type: 'throw', x: 999, y: -999, spread: 1, seed: -1, extra: 'x'.repeat(100) });
        expect(g.commands[0].command).toEqual({ type: 'throw', x: 200, y: -200, spread: 5, seed: 4294967295 });
    });

    it('同じ狙い・ばらつき・シードなら、同じ位置に刺さる', () => {
        const a = game(2, { seed: 7 });
        const b = game(2, { seed: 7 });
        const command = { type: 'throw', x: 10, y: -90, spread: 30, seed: 99 };
        a.applyCommand(a.current, command);
        b.applyCommand(b.current, command);
        expect(a.state.turn.throws[0]).toEqual(b.state.turn.throws[0]);
    });
});

describe('01', () => {
    it('持ち点から、刺さった点を引く。トリプル20 は 60 点', () => {
        const g = game(2, { mode: '01', start: 301 });
        const seat = g.current;
        const t = at(g, 'T', 20);
        expect(t).toMatchObject({ label: 'T20', points: 60, scored: 60 });
        expect(g.state.scores[seat]).toBe(241);
    });

    it('バーストの例：残り 50 で T20 を 2 回当てると 2 回目で超え、50 に戻って番が終わる', () => {
        const g = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, mode: '01', start: 301 });
        const seat = g.current;
        g.state.scores[seat] = 50;
        g.state.turn.startScore = 50;
        at(g, 'T', 10);                    // 50 - 30 = 20
        expect(g.state.scores[seat]).toBe(20);
        const bust = at(g, 'T', 10);       // 20 - 30 < 0：バースト
        expect(bust.bust).toBe(true);
        expect(bust.scored).toBe(0);
        expect(g.state.scores[seat]).toBe(50);
        expect(g.current).not.toBe(seat); // 番が替わる
        expect(g.state.previousTurn.bust).toBe(true);
    });

    it('ちょうど 0 になった人が勝つ（ダブルアウトなし）', () => {
        const g = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, mode: '01', start: 301 });
        const seat = g.current;
        g.state.scores[seat] = 20;
        g.state.turn.startScore = 20;
        at(g, 'S', 20);
        expect(g.isOver()).toBe(true);
        expect(g.winners).toEqual([seat]);
        expect(g.winner).toBe(seat);
        expect(g.state.result.reason).toBe('zero');
    });

    describe('ダブルアウト', () => {
        const start = (rem) => {
            const g = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1, mode: '01', start: 301, doubleOut: true });
            const seat = g.current;
            g.state.scores[seat] = rem;
            g.state.turn.startScore = rem;
            return { g, seat };
        };

        it('ダブルで 0 になれば上がり', () => {
            const { g, seat } = start(40);
            at(g, 'D', 20);
            expect(g.winners).toEqual([seat]);
        });

        it('インナーブル（50 点）もダブルとして上がれる', () => {
            const { g, seat } = start(50);
            expect(g.applyCommand(seat, exact(0, 0))).toBe(true);
            expect(g.winners).toEqual([seat]);
        });

        it('シングルやトリプルで 0 になるのはバースト（点は戻る）', () => {
            const { g, seat } = start(20);
            const t = at(g, 'S', 20);
            expect(t.bust).toBe(true);
            expect(g.isOver()).toBe(false);
            expect(g.state.scores[seat]).toBe(20);
        });

        it('1 が残るのもバースト', () => {
            const { g, seat } = start(21);
            const t = at(g, 'S', 20);
            expect(t.bust).toBe(true);
            expect(g.state.scores[seat]).toBe(21);
        });
    });

    it('ラウンドの上限で終わる：残りの少ない人の勝ち。同じなら引き分け', () => {
        const g = game(2, { mode: '01', start: 701 });
        g.state.scores = [100, 200];
        for (let i = 0; i < ROUND_LIMITS['01'] * 6 && !g.isOver(); i++) miss(g);
        expect(g.isOver()).toBe(true);
        expect(g.state.result.reason).toBe('limit');
        expect(g.winners).toEqual([0]);
        const d = game(2, { mode: '01', start: 701 });
        for (let i = 0; i < ROUND_LIMITS['01'] * 6 && !d.isOver(); i++) miss(d);
        expect(d.winners).toEqual([0, 1]);
        expect(d.winner).toBe(null);
    });
});

describe('カウントアップ', () => {
    it('8 ラウンドの合計点。いちばん高い人の勝ち', () => {
        const g = game(2, { mode: 'countup' });
        const first = g.current;
        for (let round = 0; round < 8; round++) {
            for (let seat = 0; seat < 2; seat++) {
                for (let d = 0; d < 3; d++) {
                    if (g.current === first) at(g, 'T', 20); else miss(g);
                }
            }
        }
        expect(g.isOver()).toBe(true);
        expect(g.state.scores[first]).toBe(8 * 3 * 60);
        expect(g.winners).toEqual([first]);
        expect(g.round).toBe(9);
    });

    it('同点は引き分け。ひとりで遊ぶと、終わりまで投げたら勝ち', () => {
        const d = game(2, { mode: 'countup' });
        for (let i = 0; i < 48; i++) miss(d);
        expect(d.winners).toEqual([0, 1]);
        const solo = game(1, { mode: 'countup' });
        for (let i = 0; i < 24; i++) miss(solo);
        expect(solo.isOver()).toBe(true);
        expect(solo.winners).toEqual([0]);
    });
});

describe('クリケット', () => {
    // 20・19・18・17・16・15・ブルのうち、印の数と得点を調べる
    it('印は 1 つずつ数え、トリプルなら 1 投で開く（閉じる）。開いたあとの得点は、相手が閉じていない間だけ', () => {
        const g = game(2, { mode: 'cricket' });
        const a = g.current;
        const b = 1 - a;
        at(g, 'T', 20);                      // 20 を 3 つ：閉じる
        expect(g.state.marks[a][20]).toBe(3);
        expect(g.state.scores[a]).toBe(0);
        at(g, 'S', 20);                      // 閉じたあと、相手は閉じていない → 20 点
        expect(g.state.scores[a]).toBe(20);
        at(g, 'D', 20);                      // さらに 2 つ分 → 40 点
        expect(g.state.scores[a]).toBe(60);
        // 相手の番：20 を閉じる。そのあとは、自分の 20 は点にならない
        at(g, 'T', 20);
        expect(g.state.marks[b][20]).toBe(3);
        at(g, 'S', 20);                      // 相手も自分も閉じた 20 は、得点にならない
        expect(g.state.scores[b]).toBe(0);
    });

    it('ダブルで、2 つ目の印が閉じに足りて余った印は得点になる（2 つ持ってダブル → 閉じて 1 つ分の点）', () => {
        const g = game(2, { mode: 'cricket' });
        const a = g.current;
        at(g, 'D', 19);                      // 19 に 2 つ
        expect(g.state.marks[a][19]).toBe(2);
        at(g, 'D', 19);                      // 1 つで閉じ、余り 1 つ → 19 点
        expect(g.state.marks[a][19]).toBe(3);
        expect(g.state.scores[a]).toBe(19);
    });

    it('ブル：アウターは 1 つ、インナーは 2 つ。ブルの得点は 25 点', () => {
        const g = game(2, { mode: 'cricket' });
        const a = g.current;
        expect(g.applyCommand(a, exact(0, 0))).toBe(true);  // インナー：2 つ
        expect(g.state.marks[a][25]).toBe(2);
        expect(g.applyCommand(a, exact(0, 0))).toBe(true);  // 1 つで閉じ、余り 1 つ → 25 点
        expect(g.state.marks[a][25]).toBe(3);
        expect(g.state.scores[a]).toBe(25);
    });

    it('15〜20 とブル以外の数字は、印にも得点にもならない', () => {
        const g = game(2, { mode: 'cricket' });
        const a = g.current;
        at(g, 'T', 14);
        expect(Object.values(g.state.marks[a]).every(n => n === 0)).toBe(true);
        expect(g.state.scores[a]).toBe(0);
    });

    it('全部閉じて、得点が同じかそれ以上なら勝ち。得点が足りないうちは続く', () => {
        const g = game(2, { mode: 'cricket' });
        const a = g.current;
        const b = 1 - a;
        for (const t of [20, 19, 18, 17, 16, 15, 25]) g.state.marks[a][t] = 3;
        g.state.marks[a][15] = 2;
        g.state.scores[b] = 10;
        // 15 を 1 つ叩いて全部閉じる。得点 0 < 10 なので、まだ勝ちではない
        at(g, 'S', 15);
        expect(g.state.marks[a][15]).toBe(3);
        expect(g.isOver()).toBe(false);
        // 次の投で、閉じた 20 を叩いて 20 点（相手は 20 を閉じていない）→ 20 ≥ 10 で勝ち
        at(g, 'S', 20);
        expect(g.isOver()).toBe(true);
        expect(g.winners).toEqual([a]);
        expect(g.state.result.reason).toBe('closed');
    });

    it('ひとりで遊ぶと、全部閉じたら勝ち（得点はない）', () => {
        const g = game(1, { mode: 'cricket' });
        for (const t of [20, 19, 18, 17, 16, 25]) g.state.marks[0][t] = 3;
        g.state.marks[0][15] = 2;
        at(g, 'S', 15);
        expect(g.winners).toEqual([0]);
    });
});

describe('設定', () => {
    it('知らない設定は既定にする', () => {
        expect(normalizeOptions({})).toEqual({ mode: '01', start: 501, doubleOut: false });
        expect(normalizeOptions({ mode: 'x', start: 999, doubleOut: 'yes' })).toEqual({ mode: '01', start: 501, doubleOut: false });
        expect(normalizeOptions({ mode: 'cricket', start: 301, doubleOut: true })).toEqual({ mode: 'cricket', start: 301, doubleOut: true });
    });

    it('人数は 1〜4 人', () => {
        expect(() => new Game([], {})).toThrow();
        expect(() => new Game(Array(5).fill({ name: 'x' }), {})).toThrow();
        expect(() => new Game(Array(4).fill({ name: 'x' }), {})).not.toThrow();
    });
});

describe('記録からの再現', () => {
    it.each([
        ['01', { mode: '01', start: 301, doubleOut: true }],
        ['カウントアップ', { mode: 'countup' }],
        ['クリケット', { mode: 'cricket' }]
    ])('%s：記録から同じ状態を作り直せる', (_, options) => {
        const g = new Game([{ name: 'A' }, { name: 'B' }, { name: 'C' }], { seed: 42, ...options });
        let n = 0;
        while (!g.isOver() && n < 400) {
            const a = 30 + (n * 37) % 100;
            g.applyCommand(g.current, { type: 'throw', x: Math.sin(n) * a, y: Math.cos(n * 1.3) * a, spread: 20 + (n % 5) * 10, seed: n * 7919 });
            n++;
        }
        const saved = JSON.parse(JSON.stringify(g.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(JSON.stringify(again.state)).toBe(JSON.stringify(g.state));
        expect(again.commands).toEqual(g.commands);
    });

    it('断った操作は記録に入らず、途中の状態を変えない', () => {
        const g = game(2);
        miss(g);
        const before = JSON.stringify(g.state);
        g.applyCommand(1 - g.current, exact(0, 0));
        g.applyCommand(g.current, { type: 'throw', x: 1 });
        expect(JSON.stringify(g.state)).toBe(before);
        expect(g.commands).toHaveLength(1);
    });

    it('再現できない記録は、投げる（例外）', () => {
        const first = new Game([{ name: 'A' }, { name: 'B' }], { seed: 1 }).first;
        expect(() => Game.replay([{ name: 'A' }, { name: 'B' }], { seed: 1 }, [{ playerId: 1 - first, command: exact(0, 0) }])).toThrow();
    });
});

describe('バーストの理由', () => {
    // 残り rem にしてから、狙った場所に投げる
    const bustAt = (rem, kind, n, doubleOut) => {
        const g = game(2, { mode: '01', start: 301, doubleOut });
        g.state.scores[g.current] = rem;
        g.state.turn.startScore = rem;
        return at(g, kind, n);
    };

    it('超えた・残り1・ダブルでない、を区別する', () => {
        expect(bustText(bustAt(20, 'T', 10, false))).toBe('超えてバースト');
        expect(bustText(bustAt(21, 'S', 20, true))).toBe('残り1でバースト');
        expect(bustText(bustAt(20, 'S', 20, true))).toBe('ダブルでなくバースト');
        expect(bustText({ bust: true })).toBe('バースト');
    });
});
