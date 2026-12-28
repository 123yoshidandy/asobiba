import { describe, it, expect, afterEach } from 'vitest';
import Game, { FOUL_LIMIT } from '../public/js/game.js';
import { createGameView, ruleTag } from '../public/js/game-view.js';
import { decide, runCpuStep, suggest } from '../public/js/cpu-player.js';
import { sqOf, pieceOf, Position, FU, OU, HI, GOTE } from '../public/js/rules.js';
import LocalGameController from '../public/js/game-controller.js';
import { replayViews } from '../public/js/review-kit.js';
import definition from '../server/src/game-definition.js';
import { players, setPosition, move, drop } from './helpers.js';

const cpus = (a = 'normal', b = 'normal') => [{ name: 'A', isCPU: true, cpuLevel: a }, { name: 'B', isCPU: true, cpuLevel: b }];
const human = () => players([false, false]);
const playOut = (game, limit = 2000) => {
    for (let i = 0; i < limit && !game.isOver(); i++) expect(runCpuStep(game)).toBe(true);
    expect(game.isOver()).toBe(true);
};
const restored = (game) => Game.replay(...Object.values(game.persist()));

describe('王手で勝ち', () => {
    const start = (sfen) => {
        const game = setPosition(new Game(human(), { goal: 'check' }), sfen);
        game.pos.checkWins = true;
        return game;
    };

    it('先に王手をかけた側の勝ち', () => {
        const game = start('4k4/9/9/9/9/9/9/9/4K4 b R');
        expect(game.applyCommand(0, drop(HI, sqOf(5, 5)))).toBe(true);
        expect([game.winner, game.reason]).toEqual([0, 'check']);
    });

    it('CPU は、王手できるなら王手する', () => {
        for (const level of ['normal', 'strong']) {
            const game = start('4k4/9/9/9/9/9/9/9/4K4 b R');
            game.applyCommand(0, decide(game, level));
            expect(game.reason, level).toBe('check');
        }
    });

    it('打ち歩で詰む王手も指せる（王手が勝ち）', () => {
        const game = start('8k/9/8G/9/9/9/9/9/K6R1 b P');
        expect(game.legalMoves().length).toBeGreaterThan(0);
        expect(game.applyCommand(0, drop(FU, sqOf(1, 2)))).toBe(true);
        expect(game.reason).toBe('check');
    });

    it('記録から再現でき、自動対局が最後まで進む', () => {
        const game = new Game(cpus('strong', 'normal'), { goal: 'check' });
        playOut(game);
        expect(restored(game).pos.toSfen()).toBe(game.pos.toSfen());
        expect(restored(game).reason).toBe(game.reason);
    }, 60000);
});

describe('3×4の将棋', () => {
    const start = () => new Game(human(), { variant: 'mini' });
    const set = (game, cells, side = 0) => {
        game.pos.board = Array.from({ length: 12 }, (_, sq) => cells[sq] ?? 0);
        game.pos.kings = [0, 1].map(s => game.pos.board.indexOf(pieceOf(s, OU)));
        game.pos.side = side;
        game.history = [game.pos.toSfen()];
    };

    it('最初の局面は4手', () => {
        const view = createGameView(start(), 0);
        expect(view.board).toHaveLength(12);
        expect(view.moves).toHaveLength(4);
        expect(start().persist().options).toEqual({ variant: 'mini' });
    });

    it('王を取ると勝ち。取った駒は持ち駒になる', () => {
        const game = start();
        set(game, { 1: pieceOf(GOTE, OU), 4: FU, 10: OU });
        expect(game.applyCommand(0, move(4, 1, true))).toBe(true);
        expect([game.winner, game.reason]).toEqual([0, 'king']);
    });

    it('王が一番奥に着いて取られなければ勝ち。取られる所なら、そのまま続く', () => {
        const safe = start();
        set(safe, { 3: OU, 5: pieceOf(GOTE, OU) });
        expect(safe.applyCommand(0, move(3, 0))).toBe(true);
        expect([safe.winner, safe.reason]).toEqual([0, 'try']);
        const unsafe = start();
        set(unsafe, { 3: OU, 1: pieceOf(GOTE, HI), 5: pieceOf(GOTE, OU) });
        expect(unsafe.applyCommand(0, move(3, 0))).toBe(true);
        expect(unsafe.isOver()).toBe(false);
        expect(unsafe.applyCommand(1, move(1, 0))).toBe(true);
        expect([unsafe.winner, unsafe.reason]).toEqual([1, 'king']);
    });

    it('打った歩は成らず、持ち駒は空いた升に打てる', () => {
        const game = start();
        set(game, { 3: pieceOf(GOTE, OU), 10: OU });
        game.pos.hands[0][FU] = 1;
        expect(game.applyCommand(0, drop(FU, 1))).toBe(true);
        expect(game.pos.board[1]).toBe(FU);
    });

    it('同じ局面が3回で引き分け', () => {
        const game = start();
        set(game, { 0: pieceOf(GOTE, OU), 11: OU });
        const cycle = [[11, 8], [0, 3], [8, 11], [3, 0]];
        for (let i = 0; i < 8; i++) expect(game.applyCommand(i % 2, move(...cycle[i % 4]))).toBe(true);
        expect([game.winner, game.reason]).toEqual([null, 'repetition']);
    });

    it('駒落ちなどとは選べない', () => {
        expect(() => new Game(human(), { variant: 'mini', handicap: 'rook', upper: 1 })).toThrow();
    });

    it('自動対局が最後まで進み、記録から再現できる', () => {
        for (const levels of [['strong', 'normal'], ['normal', 'easy'], ['strong', 'strong']]) {
            const game = new Game(cpus(...levels), { variant: 'mini' });
            playOut(game);
            expect(restored(game).pos.toSfen()).toBe(game.pos.toSfen());
        }
    }, 60000);
});

describe('衝立将棋', () => {
    afterEach(() => { delete globalThis.localStorage; });
    const start = (options = {}) => new Game(human(), { fog: true, ...options });
    const pawn = (file, rank) => move(sqOf(file, rank), sqOf(file, rank - 1));
    const gotePawn = (file, rank) => move(sqOf(file, rank), sqOf(file, rank + 1));
    // 角道を開け合って、先手が角を取る
    const exchange = () => {
        const game = start();
        game.applyCommand(0, pawn(7, 7));
        game.applyCommand(1, gotePawn(3, 3));
        game.applyCommand(0, move(sqOf(8, 8), sqOf(2, 2), true));
        return game;
    };
    const sideOfPiece = (p) => p >> 4;

    it('相手の駒・持ち駒・指し手は、席のビューにも観戦者のビューにも入らない', () => {
        const game = exchange();
        for (const seat of [0, 1, null]) {
            const view = createGameView(game, seat);
            expect(view.board.filter(p => p && sideOfPiece(p) !== seat)).toEqual([]);
            view.hands.forEach((hand, side) => { if (side !== seat) expect(hand.every(n => n === 0)).toBe(true); });
            expect(view.kings.filter((sq, side) => sq >= 0 && side !== seat)).toEqual([]);
            expect(view.record).toBeUndefined();
            view.logs.forEach((text, i) => { if (i % 2 !== seat) expect(text).toContain('？'); });
            view.events.filter(e => e.type === 'move' && e.seat !== seat).forEach(e => {
                expect([e.from, e.to, e.drop]).toEqual([null, null, null]);
                expect(e.text).toContain('？');
            });
        }
        const gote = createGameView(game, 1);
        // 取られた升と駒は知らせる
        expect(gote.lost).toEqual({ sq: sqOf(2, 2), piece: 6 });
        expect(gote.lastMove.from).toBe(null);
        expect(createGameView(game, 0).moves).toEqual([]);
        expect(createGameView(game, null).moves).toEqual([]);
    });

    it('反則の手は局面を変えずに数え、この手番の候補から外す', () => {
        const game = start();
        const before = game.pos.toSfen();
        const through = move(sqOf(8, 8), sqOf(2, 2), true);   // 7七の歩が邪魔
        expect(game.applyCommand(0, through)).toBe(false);    // 自分の駒を越える手は、そもそも選べない
        game.applyCommand(0, pawn(7, 7));
        game.applyCommand(1, gotePawn(7, 3));
        const blocked = move(sqOf(8, 8), sqOf(2, 2), false);  // 角道は開いているので指せる
        expect(createGameView(game, 0).moves).toContainEqual({ from: blocked.from, to: blocked.to, drop: null, promote: false });
        game.applyCommand(0, pawn(2, 7));
        game.applyCommand(1, gotePawn(4, 3));
        const sfen = game.pos.toSfen();
        expect(sfen).not.toBe(before);
        expect(game.applyCommand(0, blocked)).toBe(true);     // 4四の歩に遮られる
        expect(game.pos.toSfen()).toBe(sfen);
        expect([game.current, game.fouls[0], game.fouls[1]]).toEqual([0, 1, 0]);
        expect(createGameView(game, 0).moves).not.toContainEqual({ from: blocked.from, to: blocked.to, drop: null, promote: false });
        expect(createGameView(game, 1).fouls).toEqual([1, 0]);
        expect(createGameView(game, 1).fouled).toEqual([]);
        expect(game.applyCommand(0, blocked)).toBe(false);    // 同じ手は数え直さない
        expect(restored(game).fouls).toEqual([1, 0]);
    });

    it(`反則が${FOUL_LIMIT}回で負け`, () => {
        const game = start();
        game.fouls = [FOUL_LIMIT - 1, 0];
        setPosition(game, '4k4/9/9/9/4r4/9/9/9/4K4 b -');
        expect(game.applyCommand(0, move(sqOf(5, 9), sqOf(5, 8)))).toBe(true);
        expect([game.winner, game.reason]).toEqual([1, 'foul']);
    });

    it('王手は両方に知らせる', () => {
        const game = setPosition(start(), '4k4/9/9/9/9/9/9/9/4K4 b R');
        game.applyCommand(0, drop(HI, sqOf(5, 5)));
        expect(createGameView(game, 1).check).toBe(true);
        expect(createGameView(game, 0).check).toBe(true);
    });

    it('終局したら全部見せ、記録から手順を作り直せる', () => {
        const game = exchange();
        game.applyCommand(1, { type: 'resign' });
        const view = createGameView(game, 1);
        expect(view.board).toEqual(game.pos.board);
        expect(view.logs).toEqual(game.logs);
        const views = replayViews(Game, view.record, g => createGameView(g, null, { reveal: true }));
        expect(views.at(-1).board).toEqual(game.pos.board);
        expect(views[1].board.filter(Boolean)).toHaveLength(40);
    });

    it('CPU は見えないものを使わない（相手の駒の並びが違っても同じ手）。ヒントはない', () => {
        for (const level of ['easy', 'normal', 'strong']) {
            const a = setPosition(start(), '4k4/9/9/9/9/9/4P4/1B5R1/4K4 b -');
            const b = setPosition(start(), 'k8/9/2ggg4/9/9/9/4P4/1B5R1/4K4 b -');
            expect(decide(a, level)).toEqual(decide(b, level));
        }
        expect(suggest(start(), 0)).toBe(null);
    });

    it('待ったはできない', () => {
        const store = new Map();
        globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
        const controller = new LocalGameController({ players: human(), options: { fog: true } });
        controller.send(pawn(7, 7));
        expect(controller.getView().canUndo).toBe(false);
        expect(controller.undo()).toBe(false);
        controller.stop();
    });

    it('CPU どうしで最後まで進み、記録から再現できる', () => {
        for (const levels of [['strong', 'normal'], ['normal', 'easy'], ['easy', 'easy']]) {
            const game = new Game(cpus(...levels), { fog: true });
            playOut(game);
            expect(restored(game).pos.toSfen()).toBe(game.pos.toSfen());
            expect(restored(game).fouls).toEqual(game.fouls);
        }
    }, 60000);
});

describe('遊び方の保存と部屋の設定', () => {
    it('指定のない保存は本将棋', () => {
        const game = new Game(players(), {});
        expect([game.variant, game.goal, game.fog]).toEqual(['standard', 'standard', false]);
        expect(game.pos.toSfen()).toBe(Position.initial().toSfen());
    });

    it('部屋の設定の遊び方を対局に入れる。知らない値は受け付けない', () => {
        const { settings } = definition;
        expect(settings.defaults().kind).toBe('standard');
        expect(settings.validate({ kind: 'x' }, settings.defaults()).kind).toBe('standard');
        const make = (value) => definition.create({ players: human(), settings: value, now: 0 });
        expect(make({}).options).toEqual({});
        expect(make({ kind: 'check' }).goal).toBe('check');
        expect(make({ kind: 'fog' }).fog).toBe(true);
        const mini = make({ kind: 'mini', handicap: 'rook', layout: 'random' });
        expect(mini.options).toEqual({ variant: 'mini' });
        expect(definition.restore(definition.persist(mini)).pos.toSfen()).toBe(mini.pos.toSfen());
    });
});

describe('対局中の帯に出す決まりの名前', () => {
    it('盤を見て分からない決まりだけ、名前を返す', () => {
        const tag = (options) => ruleTag(createGameView(new Game(human(), options), 0));
        expect([tag({ annan: true }), tag({ noHand: true }), tag({ goal: 'check' }), tag({})]).toEqual(['安南', '持ち駒なし', '王手で勝ち', '']);
    });
});
