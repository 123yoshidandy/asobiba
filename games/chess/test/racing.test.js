/** 王の競走（Racing Kings） */
import { describe, it, expect } from 'vitest';
import Game, { ruleConflict } from '../public/js/game.js';
import { Position, RACING_FEN, perft } from '../public/js/rules.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = () => [{ name: 'A', isCPU: true, cpuLevel: 'normal' }, { name: 'B', isCPU: true, cpuLevel: 'normal' }];
const racing = (fen) => new Game(players(), { variant: 'racing', ...(fen ? { fen } : {}) });
const move = (game, from, to) => game.applyCommand(game.current, { type: 'move', from, to });

describe('王の競走', () => {
    it('専用の並びで始まり、合法手は21', () => {
        const game = racing();
        expect(game.pos.fen().split(' ')[0]).toBe(RACING_FEN.split(' ')[0]);
        expect(perft(new Position(RACING_FEN, { racing: true }), 1)).toBe(21);
    });

    it('王手をかける手は指せない', () => {
        const game = racing('8/8/8/k7/8/8/7K/1R6 w - - 0 1');
        expect(move(game, 'b1', 'a1')).toBe(false);
        expect(move(game, 'b1', 'c1')).toBe(true);
    });

    it('王が先に8段目に着けば勝ち', () => {
        const game = racing('8/6K1/8/8/8/k7/8/8 w - - 0 1');
        expect(move(game, 'g7', 'g8')).toBe(true);
        expect(game.result).toEqual({ winner: 0, reason: 'racing' });
    });

    it('黒は白の直後の番に着けば引き分け。黒が先に着けば勝ち', () => {
        const draw = racing('8/1k4K1/8/8/8/8/8/8 w - - 0 1');
        move(draw, 'g7', 'g8');
        expect(draw.isOver()).toBe(false);
        move(draw, 'b7', 'b8');
        expect(draw.result).toEqual({ winner: null, reason: 'racingDraw' });
        const late = racing('8/1k4K1/8/8/8/8/8/8 w - - 0 1');
        move(late, 'g7', 'g8');
        move(late, 'b7', 'b6');
        expect(late.result).toEqual({ winner: 0, reason: 'racing' });
        const black = racing('8/1k6/8/6K1/8/8/8/8 b - - 0 1');
        move(black, 'b7', 'b8');
        expect(black.result).toEqual({ winner: 1, reason: 'racing' });
    });

    it('ほかの勝ち方・霧・持ち駒・駒落ちとは選べない', () => {
        for (const extra of [{ goal: 'hill' }, { fog: true }, { drops: true }, { handicap: 'knight' }]) {
            expect(ruleConflict({ variant: 'racing', ...extra })).not.toBe('');
        }
        const settings = definition.settings.validate({ variant: 'racing' }, { goal: 'hill', fog: 'off', drops: 'off', handicap: 'rook', variant: 'standard' });
        expect(settings).toMatchObject({ variant: 'racing', goal: 'standard', handicap: 'none' });
    });

    it('保存から再現でき、CPU どうしで最後まで進む', () => {
        const game = racing();
        for (let i = 0; i < 400 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
        expect(game.isOver()).toBe(true);
        const { players: list, options, commands } = game.persist();
        const again = Game.replay(list, options, commands);
        expect(again.result).toEqual(game.result);
        expect(createGameView(again, 0).variant).toBe('racing');
    });
});
