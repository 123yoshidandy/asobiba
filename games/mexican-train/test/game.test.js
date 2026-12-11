import { describe, it, expect } from 'vitest';
import Game, { TILES, HAND_SIZE, MEXICAN, ROUND_CHOICES, isDouble, pointsOf, pipsOf, handPoints, attach, chainOf, legalMoves, engineTile } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, setup, playToEnd, snapshot } from './helpers.js';

describe('牌', () => {
    it('ダブル12は91枚。重複はない', () => {
        expect(TILES).toHaveLength(91);
        expect(new Set(TILES).size).toBe(91);
        expect(TILES.filter(isDouble)).toHaveLength(13);
        // どの目も14回出てくる
        expect(TILES.reduce((sum, tile) => sum + pipsOf(tile)[0] + pipsOf(tile)[1], 0)).toBe(14 * 78);
    });

    it('点は目の合計。0-0 だけ50点', () => {
        expect(pointsOf('3-4')).toBe(7);
        expect(pointsOf('12-12')).toBe(24);
        expect(pointsOf('0-0')).toBe(50);
        expect(pointsOf('0-5')).toBe(5);
        expect(handPoints(['3-4', '9-12', '0-0'])).toBe(7 + 21 + 50);
    });

    it('牌をつなげる向き：端の目と同じ目が、つなぎ目になる', () => {
        expect(attach(5, '5-12')).toEqual({ tile: '5-12', a: 5, b: 12 });
        expect(attach(12, '5-12')).toEqual({ tile: '5-12', a: 12, b: 5 });
        expect(attach(7, '5-12')).toBe(null);
        expect(attach(4, '4-4')).toEqual({ tile: '4-4', a: 4, b: 4 });
        expect(chainOf(['5-12', '5-8', '8-8'], 12)).toEqual([
            { tile: '5-12', a: 12, b: 5 }, { tile: '5-8', a: 5, b: 8 }, { tile: '8-8', a: 8, b: 8 }
        ]);
    });
});

describe('配る', () => {
    it('エンジン（12-12）を除いて、1人15枚ずつ配る。残りは山札（2〜4人）', () => {
        for (const count of [2, 3, 4]) {
            const game = makeGame(5, {}, count);
            expect(game.engine).toBe(12);
            // 始める人は、出せなければ最初の番で引くので、配った直後の様子（deal のイベント）で数える
            const dealt = game.events.find(e => e.type === 'deal').state;
            expect(dealt.players.every(p => p.count === HAND_SIZE)).toBe(true);
            expect(dealt.boneyard).toBe(90 - count * HAND_SIZE);
            const all = [...game.players.flatMap(p => p.hand), ...game.boneyard];
            expect(all).toHaveLength(90);
            expect(new Set(all).size).toBe(90);
            expect(all).not.toContain(engineTile(12));
        }
    });

    it('列は人数分の自分の列と、メキシカン・トレイン。どれもエンジンの目から', () => {
        const game = makeGame(3, {}, 3);
        expect(game.trains.map(t => t.id)).toEqual([0, 1, 2, MEXICAN]);
        const dealt = game.events.find(e => e.type === 'deal').state;
        expect(dealt.trains.every(t => t.tiles.length === 0 && t.end === 12 && !t.marker)).toBe(true);
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(makeGame(7).players.map(p => p.hand)).toEqual(makeGame(7).players.map(p => p.hand));
        expect(makeGame(7).players.map(p => p.hand)).not.toEqual(makeGame(8).players.map(p => p.hand));
    });

    it('人数は2〜4人。局の数は 1・4・13（それ以外は1局）', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect(() => new Game(players(2))).not.toThrow();
        expect(ROUND_CHOICES).toEqual([1, 4, 13]);
        expect(makeGame(1, { rounds: 4 }).rounds).toBe(4);
        expect(makeGame(1, { rounds: 5 }).rounds).toBe(1);
    });
});

describe('出せる列', () => {
    it('はじめは、エンジンの目（12）を持つ牌だけが、自分の列とメキシカン・トレインに出せる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { hands: [['3-12', '4-5'], ['1-2'], ['6-12']], turn: 0 });
        expect(game.legalFor(0).moves).toEqual([{ tile: '3-12', train: 0 }, { tile: '3-12', train: MEXICAN }]);
    });

    it('目印のないほかの人の列には出せない。目印があれば出せる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 1: ['5-12'] }, hands: [['5-8'], ['1-2'], ['3-4']], turn: 0 });
        expect(game.legalFor(0).moves).toEqual([]);
        expect(game.applyCommand(0, { type: 'play', tile: '5-8', train: 1 })).toBe(false);
        expect(game.lastError).toMatch(/目印/);
        setup(game, { trains: { 1: ['5-12'] }, markers: [1], hands: [['5-8', '0-1'], ['1-2'], ['3-4']], turn: 0 });
        expect(game.legalFor(0).moves).toEqual([{ tile: '5-8', train: 1 }]);
        expect(game.applyCommand(0, { type: 'play', tile: '5-8', train: 1 })).toBe(true);
        expect(game.trains[1].end).toBe(8);
    });

    it('断った操作は状態を変えない', () => {
        const game = makeGame(2);
        const before = snapshot(game);
        const seat = game.turn;
        const other = (seat + 1) % 4;
        const tile = game.players[seat].hand[0];
        expect(game.applyCommand(other, { type: 'play', tile, train: other })).toBe(false); // 手番ではない
        expect(game.applyCommand(seat, { type: 'play', tile: '99-99', train: seat })).toBe(false);
        expect(game.applyCommand(seat, { type: 'play', tile, train: 'X' })).toBe(false);
        expect(game.applyCommand(seat, { type: 'play', tile, train: 7 })).toBe(false);
        expect(game.applyCommand(seat, { type: 'cheat' })).toBe(false);
        expect(game.applyCommand(seat, null)).toBe(false);
        expect(snapshot(game)).toBe(before);
        expect(game.commands).toHaveLength(0);
    });
});

describe('牌を出す', () => {
    it('列の端が変わる。自分の列に出すと目印が外れ、ほかの人の列に出しても目印は残る', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 0: ['5-12'], 1: ['6-12'] }, markers: [0, 1], hands: [['5-8', '6-9', '1-1'], ['2-12'], ['4-4']], boneyard: [], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '6-9', train: 1 })).toBe(true);
        expect(game.trains[1].end).toBe(9);
        expect(game.trains[1].marker).toBe(true);
        expect(game.trains[0].marker).toBe(true); // 自分の列には出していない
        setup(game, { trains: { 0: ['5-12'], 1: ['6-12'] }, markers: [0], hands: [['5-8', '6-9', '1-1'], ['2-12'], ['4-4']], boneyard: [], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '5-8', train: 0 })).toBe(true);
        expect(game.trains[0].end).toBe(8);
        expect(game.trains[0].marker).toBe(false);
        expect(game.turn).toBe(1);
    });

    it('メキシカン・トレインには、だれでも出せる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { [MEXICAN]: ['4-12'] }, hands: [['4-7', '1-1'], ['7-9', '2-2'], ['9-9', '3-3']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '4-7', train: MEXICAN })).toBe(true);
        expect(game.legalFor(1).moves).toContainEqual({ tile: '7-9', train: MEXICAN });
        expect(game.applyCommand(1, { type: 'play', tile: '7-9', train: MEXICAN })).toBe(true);
        expect(game.trains[3].tiles.map(e => e.tile)).toEqual(['4-12', '4-7', '7-9']);
    });
});

describe('引く・パス', () => {
    it('出せる牌がなければ1枚引く。引いた牌が出せれば、そこで止まる（パスしない）', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['1-2', '3-4'], ['2-12', '7-7']], boneyard: ['0-1', '5-12'], turn: 0 });
        game.settle(0);
        expect(game.turn).toBe(0);
        expect(game.players[0].hand).toContain('5-12');
        expect(game.boneyard).toEqual(['0-1']);
        expect(game.events.at(-1).type).toBe('draw');
        expect(game.legalFor(0).moves.length).toBeGreaterThan(0);
        expect(game.trains[0].marker).toBe(false);
    });

    it('引いても出せなければパス。自分の列に目印が付き、次の人へ', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['1-2', '3-4'], ['2-12', '7-7']], boneyard: ['5-6'], turn: 0 });
        game.settle(0);
        expect(game.players[0].hand).toHaveLength(3);
        expect(game.trains[0].marker).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.events.filter(e => e.type === 'pass').at(-1)).toMatchObject({ seat: 0, drew: true });
        expect(game.players[0].missing).toEqual([12]);
    });

    it('山札がなければ、引かずにパス', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['1-2', '3-4'], ['2-12', '7-7']], boneyard: [], turn: 0 });
        game.settle(0);
        expect(game.players[0].hand).toHaveLength(2);
        expect(game.trains[0].marker).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'draw')).toBe(false);
    });

    it('出せる牌があるときは、引けない（自動で引くのは出せないときだけ）', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['1-12', '3-4'], ['2-12']], boneyard: ['0-1'], turn: 0 });
        const count = game.boneyard.length;
        game.settle(0);
        expect(game.boneyard).toHaveLength(count);
    });
});

describe('ダブル', () => {
    it('ダブルを出したら、同じ人が続けてもう1枚。出すとダブルは閉じる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-3', '3-9', '1-2'], ['4-4'], ['5-5']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-3', train: 0 })).toBe(true);
        expect(game.openDouble).toBe(0);
        expect(game.turn).toBe(0);
        expect(game.legalFor(0).moves).toEqual([{ tile: '3-9', train: 0 }]); // 開いているダブルにだけ
        expect(game.applyCommand(0, { type: 'play', tile: '3-9', train: 0 })).toBe(true);
        expect(game.openDouble).toBe(null);
        expect(game.turn).toBe(1);
    });

    it('続けて出せなければ、引く・パス。ダブルは開いたままで、次の人はそのダブルにだけ出せる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-3', '1-2'], ['3-5', '8-12', '2-2'], ['5-5']], boneyard: ['4-4'], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-3', train: 0 })).toBe(true);
        expect(game.openDouble).toBe(0);
        expect(game.trains[0].marker).toBe(true); // パスで目印
        expect(game.turn).toBe(1);
        expect(game.legalFor(1).moves).toEqual([{ tile: '3-5', train: 0 }]); // 自分の列・メキシカンの 8-12 は出せない
        expect(game.applyCommand(1, { type: 'play', tile: '8-12', train: 1 })).toBe(false);
        expect(game.lastError).toMatch(/ダブル/);
        expect(game.applyCommand(1, { type: 'play', tile: '3-5', train: 0 })).toBe(true);
        expect(game.openDouble).toBe(null);
    });

    it('ダブルを埋めたら、ダブルは閉じて、次の人へ。出し切りなら、そこで局が終わる', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-3', '3-7'], ['7-7', '1-1']], boneyard: [], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-3', train: 0 })).toBe(true);
        expect(game.applyCommand(0, { type: 'play', tile: '3-7', train: 0 })).toBe(true);
        expect(game.phase).toBe('end');
        expect(game.reason).toBe('out');
    });

    it('ダブルを最後の1枚で出したら、続けず、そこで局が終わる', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-3'], ['2-2']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-3', train: 0 })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
    });
});

describe('局の終わりと得点', () => {
    it('出し切った人は0点。ほかは手札の目の合計。点の少ない順が順位', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-5'], ['0-0', '1-2'], ['4-4']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-5', train: 0 })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.players.map(p => p.roundPoints)).toEqual([0, 53, 8]);
        expect(game.ranking()).toEqual([{ seat: 0, rank: 1 }, { seat: 2, rank: 2 }, { seat: 1, rank: 3 }]);
        expect(game.result.standings).toEqual(game.ranking());
        expect(game.winners).toEqual([0]);
    });

    it('山札がなく、全部の列に目印があってもだれも出せなければ、詰まりで終わる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { hands: [['1-2'], ['3-4', '0-1'], ['5-6']], boneyard: [], turn: 0 });
        game.settle(0);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('blocked');
        expect(game.players.map(p => p.roundPoints)).toEqual([3, 8, 11]);
        expect(game.winners).toEqual([0]);
    });

    it('詰まりでも、同点なら同じ順位（1位が並ぶ）', () => {
        const game = makeGame(1, {}, 2);
        setup(game, { hands: [['1-2'], ['0-3']], boneyard: [], turn: 0 });
        game.settle(0);
        expect(game.winners).toEqual([0, 1]);
        expect(game.players.map(p => p.rank)).toEqual([1, 1]);
    });

    it('出せる人が1人でもいれば、詰まりにならない（目印がつけば出せる列がある）', () => {
        const game = makeGame(1, {}, 2);
        // 0 は端 12 に出せないが、1 の列に目印が付けば 1 の列（端 5）に 5-6 が出せる
        setup(game, { trains: { 1: ['5-12'] }, hands: [['5-6', '1-1'], ['2-2', '3-3']], boneyard: [], turn: 0 });
        game.settle(0);
        expect(game.isOver()).toBe(false);
    });
});

describe('複数局', () => {
    it('局を終えたら、次のエンジン（11・10…）で配り直し、点を足していく。始める席は1つずつ進む', () => {
        const game = makeGame(4, { rounds: 4 }, 3);
        const first = game.turn;
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-5'], ['0-0', '1-2'], ['4-4']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '3-5', train: 0 })).toBe(true);
        expect(game.isOver()).toBe(false);
        expect(game.round).toBe(1);
        expect(game.engine).toBe(11);
        expect(game.players.every(p => p.hand.length === HAND_SIZE)).toBe(true);
        expect(game.trains.every(t => t.tiles.length === 0 && t.end === 11 && !t.marker)).toBe(true);
        expect(game.players.map(p => p.total)).toEqual([0, 53, 8]);
        expect(game.history).toHaveLength(1);
        expect(game.history[0]).toMatchObject({ round: 0, engine: 12, reason: 'out', out: 0, points: [0, 53, 8] });
        expect(game.events.filter(e => e.type === 'roundEnd')).toHaveLength(1);
        expect(game.events.find(e => e.type === 'deal' && e.round === 1).first).toBe((first + 1) % 3);
        const all = [...game.players.flatMap(p => p.hand), ...game.boneyard];
        expect(all).not.toContain('11-11');
        expect(all).toContain('12-12');
    });

    it('13局を最後まで：エンジンは12から0まで。合計の少ない順に順位', () => {
        const game = playToEnd(makeGame(9, { rounds: 13 }, 3));
        expect(game.isOver()).toBe(true);
        expect(game.history.map(h => h.engine)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
        const totals = game.players.map(p => p.total);
        expect(totals).toEqual(game.players.map((_, seat) => game.history.reduce((sum, h) => sum + h.points[seat], 0)));
        game.players.forEach(p => expect(p.rank).toBe(1 + totals.filter(t => t < p.total).length));
        expect(game.result.standings).toHaveLength(3);
    });
});

describe('終局まで', () => {
    it('どの人数・どの局数でも、CPU 同士で最後まで進み、牌の枚数が合う', () => {
        for (const [count, rounds] of [[2, 1], [3, 1], [4, 1], [4, 4], [2, 4]]) {
            for (let seed = 1; seed <= 8; seed++) {
                const game = playToEnd(makeGame(seed, { rounds }, count));
                expect(game.isOver()).toBe(true);
                expect(game.history).toHaveLength(rounds);
                const placed = game.trains.flatMap(t => t.tiles.map(e => e.tile));
                const rest = [...game.players.flatMap(p => p.hand), ...game.boneyard];
                expect(placed.length + rest.length).toBe(90); // 最後の局：エンジン以外の90枚
                expect(new Set([...placed, ...rest]).size).toBe(90);
                // 列は端どうしがつながっている
                game.trains.forEach(t => t.tiles.reduce((end, e) => { expect(e.a).toBe(end); return e.b; }, game.engine));
            }
        }
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを作り直せる（引く・パス・ダブル・複数局を含む）', () => {
        for (const [count, rounds] of [[2, 1], [3, 4], [4, 1]]) {
            for (let seed = 11; seed <= 14; seed++) {
                const game = playToEnd(makeGame(seed, { rounds }, count));
                const saved = JSON.parse(JSON.stringify(game.persist()));
                const again = Game.replay(saved.players, saved.options, saved.commands);
                expect(snapshot(again)).toBe(snapshot(game));
            }
        }
    });

    it('途中までの記録からも再現でき、続きを打てる', () => {
        const game = makeGame(21, {}, 3);
        game.players.forEach(p => { p.isCPU = true; });
        const half = playToEnd(makeGame(21, {}, 3)).commands.length >> 1;
        const part = makeGame(21, {}, 3);
        playToEnd(part);
        const saved = part.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands.slice(0, half));
        expect(again.commands).toHaveLength(half);
        expect(again.isOver()).toBe(false);
    });

    it('再現できない記録は、理由を付けて投げる', () => {
        const game = makeGame(3);
        const bad = [{ playerId: game.turn, command: { type: 'play', tile: '99-99', train: 0 } }];
        expect(() => Game.replay(players(4), { seed: 3 }, bad)).toThrow(/再現できません/);
    });
});

describe('ビュー', () => {
    it('手札は本人だけ。ほかの人は枚数。山札は枚数だけ。シードは入らない', () => {
        const game = makeGame(6);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.every(p => p.remaining.length === 0)).toBe(true);
        expect(view.boneyard).toBe(game.boneyard.length);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"');
        game.boneyard.slice(0, 5).forEach(tile => expect(text).not.toContain(`"${tile}"`));
        const other = game.players[2].hand.filter(tile => !game.players[1].hand.includes(tile));
        other.forEach(tile => expect(text).not.toContain(`"${tile}"`));
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('局が終わったら、残りの牌を全員に見せる', () => {
        const game = makeGame(1, {}, 3);
        setup(game, { trains: { 0: ['3-12'] }, hands: [['3-5'], ['0-0', '1-2'], ['4-4']], turn: 0 });
        game.applyCommand(0, { type: 'play', tile: '3-5', train: 0 });
        const view = createGameView(game, 0);
        expect(view.players[1].remaining.sort()).toEqual(['0-0', '1-2']);
        expect(view.phase).toBe('end');
        expect(view.history).toHaveLength(1);
    });

    it('手番でない人の legal は空', () => {
        const game = makeGame(6);
        const other = (game.turn + 1) % 4;
        expect(createGameView(game, other).legal.moves).toEqual([]);
        expect(createGameView(game, game.turn).legal.moves.length).toBeGreaterThan(0);
    });
});

describe('出せる手の判定', () => {
    it('legalMoves：ダブルが開いていれば、その列だけ', () => {
        const trains = [
            { id: 0, tiles: [], end: 5, marker: false }, { id: 1, tiles: [], end: 5, marker: true },
            { id: MEXICAN, tiles: [], end: 5, marker: false }
        ];
        const hand = ['5-6'];
        expect(legalMoves(hand, trains, { seat: 0 }).map(m => m.train)).toEqual([0, 1, MEXICAN]);
        expect(legalMoves(hand, trains, { seat: 0, openDouble: 1 }).map(m => m.train)).toEqual([1]);
        expect(legalMoves(hand, trains, { seat: 1 }).map(m => m.train)).toEqual([0, 1, MEXICAN].filter(id => id !== 0));
    });
});
