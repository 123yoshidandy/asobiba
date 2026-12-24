import { describe, it, expect } from 'vitest';
import Game, { ruleConflict } from '../public/js/game.js';
import { Position, perft, findMove, sqOf } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (cpu = false) => [{ name: 'A', isCPU: cpu, cpuLevel: 'easy' }, { name: 'B', isCPU: cpu, cpuLevel: 'normal' }];
const atomic = (fen) => new Game(players(), { goal: 'atomic', ...(fen ? { fen } : {}) });
const move = (game, from, to) => game.applyCommand(game.current, { type: 'move', from, to });

describe('爆発（アトミック）', () => {
    it('取ると、まわりのポーン以外が消える。戻すと元どおりになる', () => {
        const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
        expect(perft(new Position(fen, { goal: 'atomic' }), 3)).toBe(8902);
        const pos = new Position('4k3/8/2rpb3/8/3Q4/8/8/4K3 w - - 0 1', { goal: 'atomic' });
        const before = [pos.fen(), pos.hashLo, pos.hashHi];
        expect(pos.make(findMove(pos.legalMoves(), 'd4', 'd6'))).toBe(true);
        expect(pos.board[sqOf('c6')]).toBe(0);
        expect(pos.board[sqOf('e6')]).toBe(0);
        expect(pos.board[sqOf('d6')]).toBe(0);
        pos.unmake();
        expect([pos.fen(), pos.hashLo, pos.hashHi]).toEqual(before);
    });

    it('相手の王を爆発させたら勝ち。取った駒の欄には消えた駒を数える', () => {
        const game = atomic('3rk3/8/8/8/8/8/8/3QK3 w - - 0 1');
        expect(move(game, 'd1', 'd8')).toBe(true);
        expect(game.result).toEqual({ winner: 0, reason: 'atomic' });
        expect(game.history[0].san).toBe('Qxd8#');
        expect(game.capturedPieces()).toEqual([['r', 'k'], ['q']]);
        expect(createGameView(game, 0).lastMove.exploded.map(gone => gone.at).sort()).toEqual(['d8', 'd8', 'e8']);
    });

    it('王は取れない。自分の王が消える手は指せず、王が隣り合えば王手にならない', () => {
        expect(move(atomic('4k3/8/8/8/8/8/3r4/4K3 w - - 0 1'), 'e1', 'd2')).toBe(false);
        expect(move(atomic('4k3/8/8/8/8/8/3rR3/4K3 w - - 0 1'), 'e2', 'd2')).toBe(false);
        const touching = atomic('8/8/8/8/3k4/3K4/8/3r4 w - - 0 1');
        expect(touching.inCheck()).toBe(false);
    });

    it('一緒に選べない決まりは理由を出し、部屋でも通る', () => {
        expect(ruleConflict({ goal: 'atomic', fog: true })).toContain('霧');
        expect(ruleConflict({ goal: 'atomic', drops: true })).toContain('持ち駒');
        expect(ruleConflict({ goal: 'atomic', variant: 'chess960' })).toBe('');
        const settings = definition.settings.validate({ goal: 'atomic' }, definition.settings.defaults());
        expect(settings.goal).toBe('atomic');
    });

    it('自動対局が最後まで進み、記録から再現できる', () => {
        const game = atomic();
        const cpu = new Game(players(true), { goal: 'atomic' });
        for (let i = 0; i < 400 && !cpu.isOver(); i++) expect(runCpuStep(cpu)).toBe(true);
        expect(cpu.isOver()).toBe(true);
        const data = cpu.persist();
        expect(Game.replay(data.players, data.options, data.commands).result).toEqual(cpu.result);
        expect(game.isOver()).toBe(false);
    });
});
