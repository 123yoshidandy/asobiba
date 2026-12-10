import { describe, it, expect } from 'vitest';
import Game, { MAX_STROKES, MIN_POWER, eventText, strokeName, diffText, COMMAND_FIELDS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { HOLES, HOLE_COUNT, TOTAL_PAR } from '../public/js/courses.js';
import { newGame, playOut } from './helpers.js';

const snapshot = (game) => JSON.stringify({ state: game.state, commands: game.commands, events: game.events });
const tap = (game, seat = game.current) => game.applyCommand(seat, { type: 'shot', angle: 0, power: MIN_POWER }); // 弱い1打（ほぼ動かない）

describe('始まり', () => {
    it('1〜4人で遊べる。0人・5人は作れない', () => {
        for (let n = 1; n <= 4; n++) expect(newGame(n).players.length).toBe(n);
        expect(() => newGame(0)).toThrow();
        expect(() => newGame(5)).toThrow();
    });

    it('9ホール。ボールは全員ティーに置かれ、最初の人は、シードから決まる', () => {
        const g = newGame(3, 4);
        expect(HOLE_COUNT).toBe(9);
        expect(TOTAL_PAR).toBe(HOLES.reduce((a, h) => a + h.par, 0));
        g.state.balls.forEach(b => expect([b.x, b.y]).toEqual(HOLES[0].tee));
        expect(g.current).toBe(g.first);
        expect(newGame(3, 4).first).toBe(g.first);
        expect(new Set([1, 2, 3, 4, 5, 6, 7, 8].map(seed => newGame(3, seed).first)).size).toBeGreaterThan(1);
    });
});

describe('打つ', () => {
    it('受け付けた打球は、打数が増え、ボールが動き、軌道が出来事に入る', () => {
        const g = newGame(2, 1);
        const seat = g.current;
        expect(g.applyCommand(seat, { type: 'shot', angle: 0, power: 0.5 })).toBe(true);
        expect(g.state.strokes[seat]).toBe(1);
        expect(g.state.balls[seat].x).toBeGreaterThan(HOLES[0].tee[0] + 30);
        const ev = g.events.find(e => e.type === 'shot');
        expect(ev).toMatchObject({ seat, hole: 0, angle: 0, power: 0.5, result: 'rest', strokes: 1 });
        expect(ev.path.length).toBeGreaterThan(20);
        expect(g.commands).toEqual([{ playerId: seat, command: { type: 'shot', angle: 0, power: 0.5 } }]);
    });

    it('順番に打つ。カップに入った人は抜けて、残りの人が続けて打つ', () => {
        const g = newGame(2, 1);
        const [a, b] = [g.current, 1 - g.current];
        // a がカップイン（ホールインワン）：カップのすぐ手前から、ちょうど入る強さで
        g.state.balls[a] = { x: HOLES[0].cup[0] - 20, y: HOLES[0].cup[1] };
        expect(g.applyCommand(a, { type: 'shot', angle: 0, power: 0.31 })).toBe(true);
        expect(g.state.holed[a]).toBe(true);
        expect(g.current).toBe(b);
        tap(g); tap(g); // b が続けて打つ（a は入っているので、順番は回ってこない）
        expect(g.current).toBe(b);
        expect(g.state.strokes[b]).toBe(2);
    });

    it('断る操作は、状態を変えない（席・手番・種類・値・終了後）', () => {
        const g = newGame(2, 1);
        const before = snapshot(g);
        const other = 1 - g.current;
        const bad = [
            [other, { type: 'shot', angle: 0, power: 0.5 }],          // 手番でない
            [g.current, { type: 'roll' }],                            // 知らない種類
            [g.current, null],
            [g.current, 'shot'],
            [g.current, { type: 'shot', angle: 0, power: 0 }],        // 引き足りない
            [g.current, { type: 'shot', angle: 0, power: MIN_POWER / 2 }],
            [g.current, { type: 'shot', angle: NaN, power: 0.5 }],
            [g.current, { type: 'shot', angle: 0, power: Infinity }],
            [g.current, { type: 'shot', angle: '0', power: 0.5 }],
            [g.current, { type: 'shot', power: 0.5 }],
            [5, { type: 'shot', angle: 0, power: 0.5 }],
            [-1, { type: 'shot', angle: 0, power: 0.5 }],
            [1.5, { type: 'shot', angle: 0, power: 0.5 }]
        ];
        for (const [seat, command] of bad) {
            expect(g.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(g.lastError).toBeTruthy();
            expect(snapshot(g)).toBe(before);
        }
    });

    it('記録する項目は、角度と強さだけ（余計な項目は捨て、角度は丸める）', () => {
        const g = newGame(2, 1);
        expect(COMMAND_FIELDS).toEqual({ shot: ['angle', 'power'] });
        g.applyCommand(g.current, { type: 'shot', angle: 0.123456, power: 0.5555, extra: 'x'.repeat(50) });
        expect(g.commands[0].command).toEqual({ type: 'shot', angle: 0.123, power: 0.56 });
    });
});

describe('水たまりと打ち切り', () => {
    it('水たまりに入ると、1打加えて元の位置に戻る（2打増える）', () => {
        const g = newGame(1, 1);
        g.state.hole = 5; // 池越え
        g.resetBalls();
        const tee = HOLES[5].tee;
        expect(g.applyCommand(0, { type: 'shot', angle: 0, power: 0.6 })).toBe(true);
        const ev = g.events.find(e => e.type === 'shot');
        expect(ev.result).toBe('water');
        expect(ev.penalty).toBe(1);
        expect(g.state.strokes[0]).toBe(2);
        expect([g.state.balls[0].x, g.state.balls[0].y]).toEqual(tee);
        expect(eventText(ev, () => 'あお')).toContain('水たまり');
    });

    it(`${MAX_STROKES}打までに入らなければ、打ち切って${MAX_STROKES}打になり、次のホールへ`, () => {
        const g = newGame(1, 1);
        for (let i = 0; i < MAX_STROKES; i++) {
            expect(g.state.hole).toBe(0);
            expect(tap(g)).toBe(true);
        }
        expect(g.events.some(e => e.type === 'pickup')).toBe(true);
        expect(g.state.scores[0]).toEqual([MAX_STROKES]);
        expect(g.state.hole).toBe(1);
        expect(g.state.strokes).toEqual([0]);
        // 次のホールは、ティーから
        expect([g.state.balls[0].x, g.state.balls[0].y]).toEqual(HOLES[1].tee);
    });
});

describe('スコアと順番', () => {
    it('次のホールの順番は、前のホールの打数が少ない人から', () => {
        const g = newGame(3, 2);
        const first = g.current;
        // 全員、1ホール目を、打数を変えて終える：first が最多、他は少ない
        const nonFirst = [0, 1, 2].filter(s => s !== first);
        const cup = (seat) => { g.state.balls[seat] = { x: HOLES[0].cup[0] - 20, y: HOLES[0].cup[1] }; };
        // first は 2 打（1打目は弱く打って、2打目でカップイン）
        while (g.current !== first) { cup(g.current); g.applyCommand(g.current, { type: 'shot', angle: 0, power: 0.31 }); }
        tap(g);
        for (let guard = 0; guard < 30 && g.state.hole === 0; guard++) {
            const seat = g.current;
            cup(seat);
            g.applyCommand(seat, { type: 'shot', angle: 0, power: 0.31 });
        }
        expect(g.state.hole).toBe(1);
        expect(g.state.scores[first]).toEqual([2]);
        nonFirst.forEach(s => expect(g.state.scores[s]).toEqual([1]));
        // 打数の少ない 2 人が先（前の順番のまま）、first が最後
        expect(g.state.order.at(-1)).toBe(first);
        expect(g.current).toBe(g.state.order[0]);
        expect(g.state.order[0]).not.toBe(first);
    });

    it('9ホールを終えると、合計が最も少ない人が勝ち。同点は全員が勝ち', () => {
        const g = playOut(newGame(3, 5), 'normal');
        expect(g.isOver()).toBe(true);
        const totals = g.players.map((_, s) => g.total(s));
        expect(g.state.scores.every(s => s.length === HOLE_COUNT)).toBe(true);
        expect(g.winners).toEqual(totals.flatMap((t, s) => (t === Math.min(...totals) ? [s] : [])));
        expect(g.state.result.totals).toEqual(totals);
        expect(g.applyCommand(0, { type: 'shot', angle: 0, power: 0.5 })).toBe(false);
        expect(g.lastError).toBe('ゲームは終わっています');
    });

    it('呼び名とパーとの差', () => {
        expect(strokeName(1, 3)).toBe('ホールインワン');
        expect(strokeName(2, 4)).toBe('イーグル');
        expect(strokeName(2, 3)).toBe('バーディ');
        expect(strokeName(3, 3)).toBe('パー');
        expect(strokeName(4, 3)).toBe('ボギー');
        expect(strokeName(5, 3)).toBe('ダブルボギー');
        expect([diffText(0), diffText(2), diffText(-3)]).toEqual(['E', '+2', '-3']);
    });
});

describe('ビュー', () => {
    it('ボール・打数・スコアを含み、シードと記録は含まない（JSON にしても変わらない）', () => {
        const g = playOut(newGame(2, 3), 'easy', 20);
        const v = createGameView(g, 0);
        expect(JSON.parse(JSON.stringify(v))).toEqual(v);
        expect(v.players).toHaveLength(2);
        expect(v.players[0]).toMatchObject({ id: 0, mark: '丸', colorName: '赤' });
        expect(JSON.stringify(v)).not.toContain('seed');
        expect(v.hole).toBe(g.state.hole);
        expect(v.par).toBe(HOLES[g.state.hole].par);
        expect(createGameView(g, 1).seat).toBe(1);
        // since 以降の出来事だけが入る
        const mid = g.eventSeq - 1;
        expect(createGameView(g, 0, { since: mid }).events.every(e => e.seq > mid)).toBe(true);
    });

    it('履歴の文（打つ・カップイン・次のホール）', () => {
        const g = newGame(1, 1);
        g.state.balls[0] = { x: HOLES[0].cup[0] - 20, y: HOLES[0].cup[1] };
        g.applyCommand(0, { type: 'shot', angle: 0, power: 0.31 });
        const texts = g.events.map(e => eventText(e, () => 'あお')).filter(Boolean);
        expect(texts.some(t => t.includes('カップイン') && t.includes('ホールインワン'))).toBe(true);
        expect(texts.some(t => t.includes('2番ホール'))).toBe(true);
    });
});
