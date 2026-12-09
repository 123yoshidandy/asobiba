import { describe, it, expect } from 'vitest';
import definition from '../server/src/game-definition.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { TYPES } from '../public/js/rules.js';
import { startedGame, newGame, setPosition } from './helpers.js';
import { squareOf } from '../public/js/rules.js';

const NAMES = Object.values(TYPES).map(t => t.name);

describe('ビュー：相手の駒の種類を隠す', () => {
    it('配置の間は、相手の配置も駒も入らない。自分が出した並びだけが見える', () => {
        const game = newGame(1, [false, false]);
        game.applyCommand(0, { type: 'setup', layout: [...game.layouts[0] ?? []] });
        const mine = ['taisho', 'chujo', 'shojo', 'taisa', 'chusa', 'shosa', 'taii', 'chui', 'shoi', 'kihei', 'kihei', 'sensha', 'sensha', 'hikoki', 'hikoki', 'kohei', 'kohei', 'jirai', 'jirai', 'spy', 'gunki'];
        game.applyCommand(0, { type: 'setup', layout: mine });
        const v0 = createGameView(game, 0);
        const v1 = createGameView(game, 1);
        expect(v0.layout).toEqual(mine);
        expect(v1.layout).toBe(null);
        expect(v0.ready).toEqual([true, false]);
        expect(v0.pieces).toEqual([]);
        expect(JSON.stringify(v1)).not.toContain('gunki');
    });

    it('対戦中は、相手の駒の種類（type）が null。自分の駒は見える', () => {
        const game = startedGame(3, [false, false]);
        [0, 1].forEach(seat => {
            const view = createGameView(game, seat);
            view.pieces.forEach(p => {
                if (p.seat === seat) expect(TYPES[p.type], `${seat}の自分の駒`).toBeTruthy();
                else expect(p.type).toBe(null);
            });
        });
    });

    it('相手の配置（種類の並び）は、JSON のどこにも出てこない。ID は種類と関係がない', () => {
        const game = startedGame(5, [false, false]);
        const view = createGameView(game, 0);
        const foeTypes = game.pieces.filter(p => p.seat === 1).map(p => p.type);
        const json = JSON.stringify(view);
        expect(json).not.toContain('seed');
        // 相手の席の駒の部分に、種類の名前が1つもない
        expect(JSON.stringify(view.pieces.filter(p => p.seat === 1))).not.toMatch(/"type":"[a-z]/);
        // 席1の駒の ID（21〜41）が、並びの種類の順と対応しない（ID は陣のマスの順）
        expect(view.pieces.filter(p => p.seat === 1).map(p => p.id)).toEqual(Array.from({ length: 21 }, (_, i) => 21 + i));
        expect(new Set(foeTypes).size).toBeGreaterThan(5);
    });

    it('ぶつかったあとも、相手の駒は種類を明かさない。取り除かれた相手の駒も種類は null', () => {
        const game = setPosition(newGame(1), {
            [squareOf(7, 3)]: [0, 'gunki'], [squareOf(0, 3)]: [1, 'gunki'], [squareOf(4, 3)]: [0, 'taisa'], [squareOf(3, 3)]: [1, 'shoi'], [squareOf(0, 6)]: [1, 'shosa']
        });
        const attackerId = game.board[squareOf(4, 3)];
        const defenderId = game.board[squareOf(3, 3)];
        game.applyCommand(0, { type: 'move', from: squareOf(4, 3), to: squareOf(3, 3) });
        const view = createGameView(game, 0);
        const dead = view.pieces.filter(p => !p.alive);
        expect(dead).toHaveLength(1);
        expect(dead[0].type).toBe(null);
        expect(view.clashes[0]).toEqual({ ply: 1, seat: 0, attackerId, defenderId, outcome: 'win' });
        // 自分の駒が取り除かれたときは、自分には種類が見える
        const lost = setPosition(newGame(1), { [squareOf(7, 3)]: [0, 'gunki'], [squareOf(0, 3)]: [1, 'gunki'], [squareOf(4, 3)]: [0, 'shoi'], [squareOf(3, 3)]: [1, 'taisa'], [squareOf(7, 6)]: [0, 'shosa'] });
        lost.applyCommand(0, { type: 'move', from: squareOf(4, 3), to: squareOf(3, 3) });
        expect(createGameView(lost, 0).pieces.find(p => !p.alive).type).toBe('shoi');
        expect(createGameView(lost, 1).pieces.find(p => !p.alive).type).toBe(null);
    });

    it('途中のログに、駒の名前は出てこない。終局で初めて明かす', () => {
        const game = startedGame(8, [true, true]);
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            runCpuStep(game);
            if (!game.isOver()) createGameView(game, 0).logs.forEach(line => NAMES.forEach(name => expect(line.includes(name), line).toBe(false)));
        }
        expect(game.isOver()).toBe(true);
        const view = createGameView(game, 0);
        expect(view.pieces.filter(p => p.alive).every(p => TYPES[p.type])).toBe(true);
    });

    it('観戦者には、終局まで種類が見えない', () => {
        const game = startedGame(2, [false, false]);
        const view = definition.spectatorView(game);
        expect(view.you).toBe(null);
        expect(view.pieces.every(p => p.type === null)).toBe(true);
        expect(view.moves).toEqual([]);
    });

    it('動ける手は、手番の席のビューにだけ入る', () => {
        const game = startedGame(3, [false, false]);
        expect(createGameView(game, game.current).moves.length).toBeGreaterThan(0);
        expect(createGameView(game, 1 - game.current).moves).toEqual([]);
    });
});
