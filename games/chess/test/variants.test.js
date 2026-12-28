import { describe, it, expect } from 'vitest';
import Game, { ruleTag } from '../public/js/game.js';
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

describe('取った駒を打てる', () => {
    const drop = (game, piece, to) => game.applyCommand(game.current, { type: 'drop', piece, to });

    it('取った駒が持ち駒になり、空いた升へ打てる。棋譜は N@f3 の形で、保存から同じになる', () => {
        const game = play(newGame([false, false], { drops: true }), 'b1c3 d7d5 c3d5 d8d5');
        expect(createGameView(game, 0).pockets).toEqual([{ p: 1 }, { n: 1 }]);
        expect(drop(game, 'p', 'e1')).toBe(false);
        expect(drop(game, 'p', 'e8')).toBe(false);
        expect(drop(game, 'n', 'f3')).toBe(false);   // 持っていない
        expect(drop(game, 'p', 'e4')).toBe(true);
        expect(game.history.at(-1).san).toBe('P@e4');
        expect(createGameView(game, 0).pockets[0]).toEqual({});
        expect(drop(game, 'n', 'f3')).toBe(true);    // 黒は、取ったナイトを王手で打てる
        expect(game.history.at(-1).san).toBe('N@f3+');
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('打って王手にできる。成った駒は、取るとポーンに戻る', () => {
        const game = newGame([false, false], { drops: true, fen: 'r3k3/1P6/8/8/8/8/8/4K3 w - - 0 1' });
        play(game, 'b7a8q e8d7 a8a4 d7d6 a4d4 d6e6 e1e2 e6f5 d4f4 f5f4');
        expect(createGameView(game, 1).pockets[1]).toEqual({ p: 1 });
        expect(drop(game, 'r', 'f8')).toBe(true);    // 白は、取った黒のルークを持っている
        expect(game.inCheck()).toBe(true);
        expect(game.history.at(-1).san).toBe('R@f8+');
    });

    it('霧とは一緒にできない。部屋の設定は、あとから選んだほうを残す', () => {
        expect(() => newGame([false, false], { fog: true, drops: true })).toThrow();
        const { settings } = definition;
        const fog = settings.validate({ fog: 'on' }, settings.defaults());
        const drops = settings.validate({ drops: 'on' }, fog);
        expect([drops.fog, drops.drops]).toEqual(['off', 'on']);
    });

    it('CPU どうしの対局が最後まで進む', () => {
        autoplay(new Game(players([true, true]), { drops: true }));
        autoplay(new Game(players([true, true], 'easy'), { drops: true, goal: 'hill' }));
    }, 60000);
});

describe('負けたほうが勝ち', () => {
    it('取れる手があるときは、取る手しか指せない。王手も知らせない', () => {
        const game = play(newGame([false, false], { goal: 'anti' }), 'e2e4 d7d5');
        const view = createGameView(game, 0);
        expect(view.mustCapture).toBe(true);
        expect(view.moves.map(m => m.from + m.to)).toEqual(['e4d5']);
        expect(game.applyCommand(0, { type: 'move', from: 'g1', to: 'f3' })).toBe(false);
        play(game, 'e4d5 d8d5');
        expect(game.history.at(-1).san).toBe('Qxd5');
    });

    it('駒がなくなった人・動けなくなった人の勝ち。王にも成れる', () => {
        const none = newGame([false, false], { goal: 'anti', fen: '8/8/8/3p4/4P3/8/8/8 w - - 0 1' });
        play(none, 'e4d5');
        expect(none.result).toEqual({ winner: 1, reason: 'antiNone' });
        const stuck = newGame([false, false], { goal: 'anti', fen: '8/8/8/8/7p/8/7P/8 w - - 0 1' });
        play(stuck, 'h2h3');
        expect(stuck.result).toEqual({ winner: 1, reason: 'antiStuck' });
        const king = newGame([false, false], { goal: 'anti', fen: '8/P7/8/8/8/8/7p/8 w - - 0 1' });
        play(king, 'a7a8k');
        expect(king.history.at(-1).san).toBe('a8=K');
    });

    it('霧・持ち駒・駒落ちとは一緒にできない。部屋の設定は、あとから選んだほうを残す', () => {
        for (const extra of [{ fog: true }, { drops: true }, { handicap: 'queen', handicapSeat: 0 }]) {
            expect(() => newGame([false, false], { goal: 'anti', ...extra })).toThrow();
        }
        const { settings } = definition;
        const handicap = settings.validate({ handicap: 'rook' }, settings.defaults());
        const anti = settings.validate({ goal: 'anti' }, handicap);
        expect([anti.goal, anti.handicap]).toEqual(['anti', 'none']);
        const drops = settings.validate({ drops: 'on' }, anti);
        expect([drops.goal, drops.drops]).toEqual(['standard', 'on']);
    });

    it('CPU どうしの対局が最後まで進む', () => {
        autoplay(new Game(players([true, true]), { goal: 'anti' }));
        autoplay(new Game(players([true, true], 'easy'), { goal: 'anti', variant: 'chess960', startPos: 3 }));
    }, 60000);
});

describe('対局中の決まりの名前', () => {
    it('盤を見て分からない決まりだけ、名前を返す', () => {
        expect(ruleTag({ goal: 'anti' })).toBe('負けが勝ち');
        expect(ruleTag({ goal: 'atomic', variant: 'chess960' })).toBe('爆発');
        expect(ruleTag({ variant: 'marseillais' })).toBe('2手指し');
        expect(ruleTag({ variant: 'duck' })).toBe('');
        expect(ruleTag(createGameView(newGame(), 0))).toBe('');
    });
});
