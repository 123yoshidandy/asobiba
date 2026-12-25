import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, chooseMove } from '../public/js/cpu-player.js';
import definition from '../server/src/game-definition.js';

const players = (level = null) => [0, 1].map(i => ({ name: `P${i}`, isCPU: Boolean(level), cpuLevel: level }));
const newGame = (options = {}) => new Game(players(), { variant: 'progressive', ...options });
const move = (game, s) => game.applyCommand(game.current, { type: 'move', from: s.slice(0, 2), to: s.slice(2) });
const play = (game, moves) => moves.forEach(s => expect(move(game, s)).toBe(true));

describe('プログレッシブ', () => {
    it('指す数が1手・2手・3手と増える', () => {
        const game = newGame();
        play(game, ['e2e4', 'e7e5', 'b8c6', 'g1f3', 'b1c3', 'a2a3']);
        expect(game.history.map(h => h.turn)).toEqual([0, 1, 1, 2, 2, 2]);
        expect(game.current).toBe(1);
        expect(createGameView(game, 1).movesLeft).toBe(4);
    });

    it('王手をかけたら残りの手はなくなり、次の手番の数は変わらない', () => {
        const game = newGame();
        play(game, ['e2e4', 'f7f6', 'a7a6', 'd1h5']);
        expect(game.inCheck()).toBe(true);
        expect(game.current).toBe(1);
        expect(createGameView(game, 1).movesLeft).toBe(4);
    });

    it('手番の途中の詰みで終わる', () => {
        const game = newGame();
        play(game, ['e2e4', 'f7f6', 'g7g5', 'd1h5']);
        expect(game.result).toEqual({ winner: 0, reason: 'checkmate' });
    });

    it('アンパッサンは手番の1回目だけ', () => {
        const game = newGame({ fen: '4k3/8/8/8/3p4/8/4P2P/4K3 w - - 0 1' });
        play(game, ['e2e4']);
        const ep = () => game.moves().some(m => m.from === 'd4' && m.to === 'e3');
        expect(ep()).toBe(true);
        play(game, ['e8d8']);
        expect(ep()).toBe(false);
    });

    it('10手番、駒を取らずポーンも動かなければ引き分け', () => {
        const game = newGame();
        for (let turn = 0; turn < 10 && !game.isOver(); turn++) {
            const side = turn % 2;
            const [a, b] = side ? ['g8f6', 'f6g8'] : ['g1f3', 'f3g1'];
            const [c, d] = side ? ['b8c6', 'c6b8'] : ['b1c3', 'c3b1'];
            // 手番の数だけ、ナイトを行ったり来たりさせる（奇数のぶんは、もう1つのナイトで合わせる）
            for (let i = 0; i <= turn && game.current === side && !game.isOver(); i++) {
                const knight = game.pos.toArray();
                const options = [a, b, c, d].filter(s => game.moves().some(m => m.from + m.to === s) && knight.length);
                play(game, [options[0]]);
            }
        }
        expect(game.result).toEqual({ winner: null, reason: 'quietSeries' });
    });

    it('記録から同じ局面を作り直す。CPU どうしは3段階とも終局まで進む', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const game = new Game(players(level), { variant: 'progressive' });
            for (let i = 0; i < 600 && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
            expect(game.isOver()).toBe(true);
            const { players: saved, options, commands } = game.persist();
            expect(Game.replay(saved, options, commands).pos.fen()).toBe(game.pos.fen());
        }
    });

    it('CPU は、手番の中で詰ませられれば詰ませる', () => {
        const game = newGame();
        play(game, ['f2f3', 'e7e5', 'd8h4']);
        expect(game.current).toBe(0);
        const mate = newGame();
        play(mate, ['e2e4', 'f7f6', 'g7g5']);
        expect(chooseMove(createGameView(mate, 0), 'strong')).toMatchObject({ from: 'd1', to: 'h5' });
    });

    it('勝ち方・霧・持ち駒とは一緒に選べない。部屋の設定は、あとから選んだほうを残す', () => {
        expect(() => newGame({ fog: true })).toThrow();
        const rules = definition.settings.validate({ variant: 'progressive' }, { ...definition.settings.defaults(), fog: 'on' });
        expect([rules.variant, rules.fog]).toEqual(['progressive', 'off']);
        const game = definition.create({ players: players(), settings: rules, firstSeat: 0, now: 0 });
        expect(game.options.variant).toBe('progressive');
    });
});
