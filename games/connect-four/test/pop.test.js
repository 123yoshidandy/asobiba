import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { RED, YELLOW, popColumn, cellOf } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, decide } from '../public/js/cpu-player.js';
import { reviewView, reviewMoves } from '../public/js/review.js';
import definition from '../server/src/game-definition.js';
import { players, boardOf } from './helpers.js';

const game = (options = {}) => new Game(players([false, false]), { pop: true, ...options });
const drop = (g, col) => expect(g.applyCommand(g.current, { type: 'drop', col })).toBe(true);
const pop = (g, col) => expect(g.applyCommand(g.current, { type: 'pop', col })).toBe(true);

describe('下から抜ける', () => {
    it('一番下の自分のコマだけを抜けて、列が1段落ちる。見返しでも同じ盤になる', () => {
        const g = game();
        drop(g, 0);
        drop(g, 0);
        expect(g.applyCommand(g.current, { type: 'pop', col: 1 })).toBe(false);
        pop(g, 0);
        expect([g.board[cellOf(5, 0)], g.board[cellOf(4, 0)], g.current]).toEqual([YELLOW, 0, 1]);
        const { players: list, options, commands } = g.persist();
        expect(Game.replay(list, options, commands).board).toEqual(g.board);
        const plain = new Game(players([false, false]));
        drop(plain, 0);
        drop(plain, 1);
        expect(plain.applyCommand(plain.current, { type: 'pop', col: 0 })).toBe(false);
    });

    it('両方が同時にそろったら、抜いた人の勝ち', () => {
        const g = game();
        g.board = boardOf(['.......', '.......', '.......', 'R......', 'YRRR...', 'RYYY...']);
        pop(g, 0);
        expect([g.winner, g.winLine.length]).toEqual([0, 4]);
        expect(popColumn(boardOf(['.......', '.......', '.......', 'R......', 'YRRR...', 'RYYY...']), 0)[cellOf(5, 0)]).toBe(YELLOW);
    });

    it('長引いた対局でも、はじめから見返せる', () => {
        const g = game();
        let s = 1;
        const rnd = (n) => (s = (s * 48271) % 2147483647) % n;
        // 盤が埋まらないように抜く手を先に試し、終わらない手を選ぶ
        while (!g.isOver() && g.ply < 200) {
            const view = createGameView(g, g.turnSeat());
            const commands = [...view.moves.map(col => ({ type: 'drop', col })), ...view.pops.map(col => ({ type: 'pop', col }))];
            for (let i = commands.length - 1; i > 0; i--) {
                const j = rnd(i + 1);
                [commands[i], commands[j]] = [commands[j], commands[i]];
            }
            if (rnd(3) > 0) commands.sort((a, b) => Number(a.type !== 'pop') - Number(b.type !== 'pop'));
            const { players: seats, options, commands: done } = g.persist();
            const command = commands.find(c => {
                const next = Game.replay(seats, options, done);
                next.applyCommand(next.current, c);
                return !next.isOver();
            });
            expect(g.applyCommand(g.current, command ?? commands[0])).toBe(true);
        }
        expect(g.ply).toBe(200);
        while (!g.isOver()) {
            const view = createGameView(g, g.turnSeat());
            if (view.moves.length) drop(g, view.moves[0]);
            else pop(g, view.pops[0]);
        }
        const view = createGameView(g, 0);
        expect(reviewMoves(view)).toHaveLength(view.ply);
        expect(reviewView(view, 0).board.every(x => !x)).toBe(true);
    });

    it('同じ局面が3回出たら引き分け', () => {
        const g = game();
        for (let i = 0; i < 2 && !g.isOver(); i++) {
            drop(g, 0);
            drop(g, 1);
            pop(g, 0);
            pop(g, 1);
        }
        expect([g.isOver(), g.winner, g.drawReason]).toEqual([true, null, 'repeat']);
        const view = createGameView(g, 0);
        expect(reviewMoves(view).length).toBe(8);
        expect(reviewView(view, 2).board.filter(c => c === RED).length).toBe(1);
    });

    it('CPU は勝てる抜き方を選び、自動対局が最後まで進む', () => {
        const g = game();
        g.board = boardOf(['.......', '.......', '.......', 'R......', 'YRRR...', 'RYYY...']);
        expect(decide(createGameView(g, 0), 'easy')).toEqual({ type: 'pop', col: 0 });
        for (const level of ['easy', 'normal']) {
            const match = new Game(players([true, true], level), { pop: true });
            let steps = 0;
            while (!match.isOver() && steps++ < 1000) expect(runCpuStep(match)).toBe(true);
            expect(match.isOver()).toBe(true);
        }
    });

    it('部屋の設定 rule で選べる。ミゼールとは同時に使わない', () => {
        const create = (rule) => definition.create({ players: [{ name: 'A' }, { name: 'B' }], settings: { rule }, firstSeat: 0 });
        expect(create('pop').pop).toBe(true);
        expect(create('normal').pop).toBe(false);
        expect(() => game({ misere: true })).toThrow();
    });
});
