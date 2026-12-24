import { describe, it, expect } from 'vitest';
import Game from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep } from '../public/js/cpu-player.js';
import { revealedFrames } from '../public/js/reveal.js';
import definition from '../server/src/game-definition.js';
import { newGame, players, play, snapshot } from './helpers.js';

const autoplay = (game, check = () => {}) => {
    for (let i = 0; i < 400 && !game.isOver(); i++) {
        expect(runCpuStep(game)).toBe(true);
        check(game);
    }
    expect(game.isOver()).toBe(true);
    const saved = game.persist();
    expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    return game;
};

// 対局中のビューに、その席に見えないものが入っていない
const expectHidden = (game) => {
    if (game.isOver()) return;
    for (const seat of [0, 1, null]) {
        const view = createGameView(game, seat);
        const visible = new Set(view.visible);
        expect(view.board.filter((code, i) => code && !visible.has(i))).toEqual([]);
        expect([view.uci, view.logs, view.check]).toEqual([[], [], null]);
        expect(view.sans.some(san => /[+#]/.test(san))).toBe(false);
        if (seat === null) expect(view.board.some(Boolean)).toBe(false);
        if (seat !== game.current) expect(view.moves).toEqual([]);
        view.events.filter(e => e.type === 'move' && e.seat !== view.you).forEach(e => expect([e.from, e.to, e.san]).toEqual([undefined, undefined, undefined]));
    }
};

describe('勝ち方', () => {
    it('王手を3回かけると勝ち（途中の保存からも同じ回数になる）', () => {
        const game = play(newGame([false, false], { goal: 'threecheck' }), 'e2e4 d7d5 f1b5 c7c6 b5c6 b8c6 d1h5 a7a6');
        expect(createGameView(game, 0).checks).toEqual([2, 0]);
        expect(game.isOver()).toBe(false);
        play(game, 'h5f7');
        expect(game.result).toEqual({ winner: 0, reason: 'threecheck' });
    });

    it('王が中央の4マスに着くと勝ち。キングだけでも引き分けにしない', () => {
        const game = newGame([false, false], { goal: 'hill', fen: '7k/8/8/8/8/4K3/8/8 w - - 0 1' });
        expect(game.isOver()).toBe(false);
        play(game, 'e3e4');
        expect(game.result).toEqual({ winner: 0, reason: 'hill' });
    });

    it('CPU どうしの対局が最後まで進む', () => {
        for (const goal of ['threecheck', 'hill']) autoplay(new Game(players([true, true]), { goal }));
    }, 60000);

    it('勝ち方のない古い保存は、ふつうとして読む', () => {
        const game = newGame();
        expect([game.goal, game.fog, game.options]).toEqual(['standard', false, {}]);
    });
});

describe('霧', () => {
    it('王手3回とは一緒にできない。部屋の設定は、あとから選んだほうを残す', () => {
        expect(() => newGame([false, false], { fog: true, goal: 'threecheck' })).toThrow();
        const { settings } = definition;
        const three = settings.validate({ goal: 'threecheck' }, settings.defaults());
        const fog = settings.validate({ fog: 'on' }, three);
        expect([fog.goal, fog.fog]).toEqual(['standard', 'on']);
        const back = settings.validate({ goal: 'threecheck' }, fog);
        expect([back.goal, back.fog]).toEqual(['threecheck', 'off']);
    });

    it('王を取られる手も指せて、取ったら勝ち。終局のビューは全部見える', () => {
        const game = play(newGame([false, false], { fog: true }), 'e2e4 f7f6 d1h5 a7a6');
        expect(createGameView(game, 0).check).toBe(null);
        expectHidden(game);
        play(game, 'h5e8');
        expect(game.result).toEqual({ winner: 0, reason: 'kingCapture' });
        const view = createGameView(game, 1);
        expect(view.uci).toHaveLength(5);
        expect(revealedFrames(view).at(-1).board).toEqual(view.board);
    });

    it('CPU どうしの対局が最後まで進み、ビューに隠した情報がない', () => {
        autoplay(new Game(players([true, true]), { fog: true }), expectHidden);
        autoplay(new Game(players([true, true]), { fog: true, variant: 'chess960', startPos: 3 }), expectHidden);
    }, 60000);
});
