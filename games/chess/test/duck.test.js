import { describe, it, expect } from 'vitest';
import Game, { ruleConflict } from '../public/js/game.js';
import { createGameView, duckSquares } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const newGame = (options = {}) => new Game(players(), { variant: 'duck', ...options });
const move = (game, from, to, duck) => game.applyCommand(game.current, { type: 'move', from, to, ...(duck ? { duck } : {}) });

describe('ダックチェス', () => {
    it('指すたびにアヒルを別の空いた升へ置く', () => {
        const game = newGame();
        expect(createGameView(game, 0).duck).toBeNull();
        expect(move(game, 'e2', 'e4')).toBe(false);
        expect(move(game, 'e2', 'e4', 'e4')).toBe(false);
        expect(move(game, 'e2', 'e4', 'e7')).toBe(false);
        expect(move(game, 'e2', 'e4', 'e5')).toBe(true);
        expect(createGameView(game, 1).duck).toBe('e5');
        expect(move(game, 'd7', 'd6', 'e5')).toBe(false);
        expect(game.history.at(-1)).toMatchObject({ san: 'e4@e5', uci: 'e2e4@e5' });
        expect(Game.replay(players(), game.options, game.commands).pos.repetitionKey()).toBe(game.pos.repetitionKey());
    });

    it('アヒルは道を塞ぎ、ナイトは飛び越える', () => {
        const game = newGame();
        move(game, 'a2', 'a3', 'e6');
        expect(game.moves().some(m => m.from === 'e7')).toBe(false);
        expect(game.moves().some(m => m.to === 'e6')).toBe(false);
        expect(game.moves().some(m => m.from === 'g8' && m.to === 'f6')).toBe(true);
    });

    it('王手はなく、王を取ったら勝ち', () => {
        const game = newGame({ fen: '4k3/8/8/8/8/8/8/4R1K1 w - - 0 1' });
        expect(move(game, 'e1', 'e8')).toBe(true);
        expect(game.result).toEqual({ winner: 0, reason: 'kingCapture' });
    });

    it('指せる手がなくなった人の勝ち', () => {
        const game = newGame({ fen: '7K/8/8/8/8/8/pp6/k7 w - - 0 1' });
        expect(move(game, 'h8', 'g8', 'b1')).toBe(true);
        expect(game.result).toEqual({ winner: 1, reason: 'fowled' });
    });

    it('置ける升は、指したあとの空いた升から今の升を除いたもの', () => {
        const game = newGame();
        move(game, 'e2', 'e4', 'e5');
        const squares = duckSquares(createGameView(game, 1), 'd7', 'd6');
        expect(squares).toContain('d7');
        expect(squares).not.toContain('d6');
        expect(squares).not.toContain('e5');
    });

    it('一緒に選べるのは、ふつうと王を中央へ', () => {
        expect(ruleConflict({ variant: 'duck' })).toBe('');
        expect(ruleConflict({ variant: 'duck', goal: 'hill' })).toBe('');
        for (const rules of [{ goal: 'atomic' }, { goal: 'anti' }, { goal: 'threecheck' }, { fog: true }, { drops: true }]) {
            expect(ruleConflict({ variant: 'duck', ...rules })).not.toBe('');
        }
        const settings = definition.settings.validate({ variant: 'duck' }, { ...definition.settings.defaults(), fog: 'on' });
        expect(settings).toMatchObject({ variant: 'duck', fog: 'off' });
    });

    it('どの強さの CPU どうしでも、最後まで進む', () => {
        for (const level of ['easy', 'normal']) {
            const game = new Game(players(level), { variant: 'duck' });
            for (let i = 0; i < 500 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
        }
    });
});
