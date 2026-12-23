import { describe, it, expect } from 'vitest';
import Game, { normalizeVariant } from '../public/js/game.js';
import { Position, perft, chess960Rank, chess960Fen, CHESS960_STANDARD, START_FEN } from '../public/js/rules.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';
import { newGame, play, mv, snapshot, players } from './helpers.js';

// Chess960 の perft（https://www.chessprogramming.org/Chess960_Perft_Results の局面。キャスリングは Shredder-FEN）
const PERFT_960 = [
    ['bqnb1rkr/pp3ppp/3ppn2/2p5/5P2/P2P4/NPP1P1PP/BQ1BNRKR w HFhf - 2 9', [21, 528, 12189, 326672]],
    ['2nnrbkr/p1qppppp/8/1ppb4/6PP/3PP3/PPP2P2/BQNNRBKR w HEhe - 1 9', [21, 807, 18002, 667366]],
    ['b1q1rrkb/pppppppp/3nn3/8/P7/1PPP4/4PPPP/BQNNRKRB w GE - 1 9', [20, 479, 10471, 273318]]
];

describe('チェス960：並び', () => {
    it('番号 518 はふつうの並び。どの番号も、ビショップは別の色・キングはルークの間', () => {
        expect(chess960Rank(CHESS960_STANDARD)).toBe('RNBQKBNR');
        expect(chess960Rank(0)).toBe('BBQNNRKR');
        const seen = new Set();
        for (let n = 0; n < 960; n++) {
            const rank = chess960Rank(n);
            seen.add(rank);
            expect([...rank].sort().join('')).toBe('BBKNNQRR');
            const bishops = [...rank].flatMap((p, i) => (p === 'B' ? [i % 2] : []));
            expect(bishops[0]).not.toBe(bishops[1]);
            const [r1, k, r2] = [rank.indexOf('R'), rank.indexOf('K'), rank.lastIndexOf('R')];
            expect(r1 < k && k < r2).toBe(true);
        }
        expect(seen.size).toBe(960);
        expect(() => chess960Rank(960)).toThrow();
    });

    it.each(PERFT_960)('perft %s', (fen, counts) => {
        const pos = new Position(fen);
        expect(pos.chess960).toBe(true);
        counts.forEach((n, i) => expect(perft(pos, i + 1)).toBe(n));
    });

    it('ふつうの初期局面はチェス960 の扱いにしない（キャスリングの手の形が変わらない）', () => {
        expect(new Position(START_FEN).chess960).toBe(false);
        expect(new Position(chess960Fen(CHESS960_STANDARD)).fen()).toBe(START_FEN);
    });
});

describe('チェス960：ゲーム', () => {
    it('遊び方はオプションで決め、ふつうは何も入れない。番号がなければ断る', () => {
        expect(normalizeVariant({})).toEqual({});
        expect(normalizeVariant({ variant: 'chess960', startPos: 3 })).toEqual({ variant: 'chess960', startPos: 3 });
        expect(() => normalizeVariant({ variant: 'chess960' })).toThrow();
        expect(() => normalizeVariant({ variant: 'x' })).toThrow();
        expect(newGame().options).toEqual({});
        const game = newGame([false, false], { variant: 'chess960', startPos: 0 });
        expect(game.startFen).toBe(chess960Fen(0));
        expect(game.pos.toArray().slice(56).join('')).toBe('BBQNNRKR');
        expect(game.pos.toArray().slice(0, 8).join('')).toBe('bbqnnrkr');
    });

    it('キャスリングは「キングでルークの升へ」。紛れない行き先の升でも指せ、記録はルークの升で残る', () => {
        const fen = '4k3/8/8/8/8/8/8/1R3K1R w KQ - 0 1';
        const game = newGame([false, false], { fen });
        const castles = game.moves().filter(m => m.castle).map(m => m.to).sort();
        // 短い側（h1）は、キングの行き先 g1 が普通のキングの手と紛れるので、ルークの升だけ
        expect(castles).toEqual(['b1', 'c1', 'h1']);
        expect(game.applyCommand(0, mv('f1c1'))).toBe(true);
        expect(game.commands.at(-1).command).toEqual({ type: 'move', from: 'f1', to: 'b1' });
        expect(game.history.at(-1)).toMatchObject({ san: 'O-O-O', from: 'f1', to: 'c1', rookFrom: 'b1', rookTo: 'd1' });
        expect(game.pos.fen().split(' ')[0]).toBe('4k3/8/8/8/8/8/8/2KR3R');
        const again = Game.replay(players([false, false]), game.options, game.persist().commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('キングが動かないキャスリング（g1 のキングと h1 のルーク）', () => {
        const game = newGame([false, false], { fen: '4k3/8/8/8/8/8/8/R5KR w KQ - 0 1' });
        play(game, 'g1h1');
        expect(game.history.at(-1)).toMatchObject({ san: 'O-O', from: 'g1', to: 'g1', rookFrom: 'h1', rookTo: 'f1' });
        expect(game.pos.fen().split(' ').slice(0, 3).join(' ')).toBe('4k3/8/8/8/8/8/8/R4RK1 b -');
    });

    it('CPU どうしで指し進められ、記録から同じ局面に戻る', () => {
        for (const startPos of [0, 17, 959]) {
            const game = new Game(players([true, true], 'easy'), { variant: 'chess960', startPos });
            for (let i = 0; i < 24 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            const again = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
            expect(again.pos.fen()).toBe(game.pos.fen());
        }
    });

    it('オンライン：ロビーで遊び方を選べ、並びの番号はサーバーの乱数で決まって記録に残る', () => {
        expect(definition.settings.defaults()).toMatchObject({ clock: 'none', variant: 'standard' });
        expect(definition.settings.validate({ variant: 'chess960' }, {})).toMatchObject({ clock: 'none', variant: 'chess960' });
        expect(definition.settings.validate({ variant: 'x' }, { clock: '3m', variant: 'chess960' })).toMatchObject({ clock: '3m', variant: 'chess960' });
        const ps = [{ id: 'a', name: 'A', isCPU: false }, { id: 'b', name: 'B', isCPU: false }];
        const game = definition.create({ players: ps, settings: { clock: 'none', variant: 'chess960' }, random: () => 0.5, now: 0 });
        expect(game.options).toMatchObject({ variant: 'chess960', startPos: 480 });
        const restored = definition.restore(JSON.parse(JSON.stringify(definition.persist(game))));
        expect(restored.startFen).toBe(chess960Fen(480));
        expect(definition.view(game, 0).variant).toBe('chess960');
        expect(definition.create({ players: ps, settings: {}, random: () => 0.5, now: 0 }).options).toEqual({});
    });
});
