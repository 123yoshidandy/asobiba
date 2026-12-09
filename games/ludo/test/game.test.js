import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { suggest } from '../public/js/cpu-player.js';
import { GOAL, YARD } from '../public/js/rules.js';

const names = (n) => Array.from({ length: n }, (_, i) => ({ name: `P${i}` }));
// 次に出る目を決める（random が (d-1)/6 + 少し を返す）
const dice = (game, ...values) => { game.random = () => (values.shift() - 0.5) / 6; };

describe('サイコロと手番', () => {
    it('2〜4人で遊べる。それ以外は作れない', () => {
        expect(() => new Game(names(1))).toThrow();
        expect(() => new Game(names(5))).toThrow();
        [2, 3, 4].forEach(n => expect(new Game(names(n), { seed: 1 }).players).toHaveLength(n));
    });

    it('先手の番で、振っても、番でない席は操作できない', () => {
        const g = new Game(names(3), { seed: 4 });
        const other = (g.current + 1) % 3;
        expect(g.applyCommand(other, { type: 'roll' })).toBe(false);
        expect(g.lastError).toBe('あなたの番ではありません');
        expect(g.applyCommand(g.current, { type: 'move', piece: 0 })).toBe(false);
        expect(g.applyCommand(g.current, { type: 'bad' })).toBe(false);
        expect(g.applyCommand(9, { type: 'roll' })).toBe(false);
    });

    it('6 が出たら駒を出せて、そのあとにもう一度振る', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        dice(g, 6);
        expect(g.applyCommand(s, { type: 'roll' })).toBe(true);
        expect(g.phase).toBe('move');
        expect(g.applyCommand(s, { type: 'roll' })).toBe(false); // 先に駒を動かす
        expect(g.applyCommand(s, { type: 'move', piece: 2 })).toBe(true);
        expect(g.state.pieces[s][2]).toBe(0);
        expect(g.current).toBe(s);
        expect(g.phase).toBe('roll');
    });

    it('6 以外で動かせる駒がなければ、手番が移る', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        // 盤に駒がないあいだは3回まで振れる
        dice(g, 3, 4, 5);
        g.applyCommand(s, { type: 'roll' });
        expect(g.current).toBe(s);
        g.applyCommand(s, { type: 'roll' });
        expect(g.current).toBe(s);
        g.applyCommand(s, { type: 'roll' });
        expect(g.current).not.toBe(s);
        // 盤に駒があれば、1回で移る（駒が動かせないとき）
        const t = g.current;
        g.state.pieces[t][0] = 54;
        dice(g, 5);
        g.applyCommand(t, { type: 'roll' });
        expect(g.current).not.toBe(t);
    });

    it('6 が3回続くと、3回目の6は無効で手番が移る（設定で OFF にもできる）', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        g.state.pieces[s][0] = 10;
        dice(g, 6, 6, 6);
        for (let i = 0; i < 2; i++) {
            g.applyCommand(s, { type: 'roll' });
            g.applyCommand(s, { type: 'move', piece: 0 });
        }
        expect(g.state.pieces[s][0]).toBe(22);
        g.applyCommand(s, { type: 'roll' });
        expect(g.current).not.toBe(s);
        expect(g.events.some(e => e.type === 'void')).toBe(true);
        expect(g.state.pieces[s][0]).toBe(22);

        const off = new Game(names(2), { seed: 1, voidSixes: false });
        const t = off.current;
        off.state.pieces[t][0] = 10;
        dice(off, 6, 6, 6);
        for (let i = 0; i < 3; i++) {
            off.applyCommand(t, { type: 'roll' });
            expect(off.phase).toBe('move');
            off.applyCommand(t, { type: 'move', piece: 0 });
        }
        expect(off.state.pieces[t][0]).toBe(28);
    });

    it('ぴったりでなければゴールに入れず、設定があれば入れる', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        g.state.pieces[s][0] = 53;
        g.state.pieces[s][1] = 20;
        dice(g, 5);
        g.applyCommand(s, { type: 'roll' });
        expect(g.moves().map(m => m.piece)).toEqual([1]); // 53+5 は超えるので、駒0は動かせない
        const loose = new Game(names(2), { seed: 1, looseGoal: true });
        const t = loose.current;
        loose.state.pieces[t][0] = 53;
        dice(loose, 5);
        loose.applyCommand(t, { type: 'roll' });
        expect(loose.moves().find(m => m.piece === 0).to).toBe(GOAL);
    });

    it('4つの駒をすべてゴールに入れた人が勝ち', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        g.state.pieces[s] = [GOAL, GOAL, GOAL, 55];
        dice(g, 1);
        g.applyCommand(s, { type: 'roll' });
        g.applyCommand(s, { type: 'move', piece: 3 });
        expect(g.isOver()).toBe(true);
        expect(g.winner).toBe(s);
        expect(g.applyCommand(s, { type: 'roll' })).toBe(false);
    });

    it('取った駒は陣地へ戻り、出来事に残る', () => {
        const g = new Game(names(2), { seed: 1 });
        const s = g.current;
        const o = 1 - s;
        const c = g.state.colors;
        g.state.pieces[s][0] = 5;
        // 席 s の駒が着く先（p=9）と同じ外周のマスに、相手の駒を置く
        const q = (13 * c[s] + 9 - 13 * c[o] + 52 * 2) % 52;
        g.state.pieces[o][0] = q;
        dice(g, 4);
        g.applyCommand(s, { type: 'roll' });
        g.applyCommand(s, { type: 'move', piece: 0 });
        expect(g.state.pieces[o][0]).toBe(YARD);
        expect(g.events.at(-1).captures).toEqual([{ seat: o, piece: 0 }]);
    });
});

describe('記録からの再現', () => {
    it('CPU どうしの対局を、操作の記録から同じ状態に再現できる（人数ごと）', () => {
        for (const n of [2, 3, 4]) {
            const g = new Game(names(n).map(p => ({ ...p, isCPU: true })), { seed: 10 + n });
            for (let i = 0; i < 4000 && !g.isOver(); i++) {
                const a = g.legalActions();
                g.applyCommand(g.current, a[(i * 7) % a.length]);
            }
            expect(g.isOver()).toBe(true);
            const saved = JSON.parse(JSON.stringify(g.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            expect(again.state).toEqual(g.state);
            expect(again.winner).toBe(g.winner);
        }
    });

    it('記録を途中で切っても再現できる。途中のサイコロの目も同じ', () => {
        const g = new Game(names(2), { seed: 99 });
        for (let i = 0; i < 40; i++) g.applyCommand(g.current, suggest(g, g.current));
        const a = Game.replay(g.persist().players, g.persist().options, g.persist().commands);
        expect(a.state).toEqual(g.state);
        a.applyCommand(a.current, { type: 'roll' });
        g.applyCommand(g.current, { type: 'roll' });
        expect(a.state.dice).toBe(g.state.dice);
    });

    it('通らない操作は状態を変えない', () => {
        const g = new Game(names(2), { seed: 3 });
        const before = JSON.stringify(g.state) + g.commands.length;
        g.applyCommand(g.current, { type: 'move', piece: 0 });
        g.applyCommand(g.current, { type: 'move', piece: 'x' });
        expect(JSON.stringify(g.state) + g.commands.length).toBe(before);
    });
});
