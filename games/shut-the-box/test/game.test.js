import { describe, it, expect } from 'vitest';
import Game, { combosFor, canRollOne, penaltyOf, TILES, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, rig, snapshot, playTurn } from './helpers.js';

describe('札の組み合わせ', () => {
    it('合計8になる組み合わせをすべて返す', () => {
        expect(combosFor(TILES, 8)).toEqual([[1, 2, 5], [1, 3, 4], [1, 7], [2, 6], [3, 5], [8]]);
    });

    it('起きている札だけを使う', () => {
        expect(combosFor([2, 4, 9], 6)).toEqual([[2, 4]]);
        expect(combosFor([2, 4, 9], 5)).toEqual([]);
        expect(combosFor([], 2)).toEqual([]);
    });

    it('12は、9つの札のうち 3・9 などで作れる。1枚の札を2回は使えない', () => {
        expect(combosFor(TILES, 12)).toContainEqual([3, 9]);
        expect(combosFor([6], 12)).toEqual([]);
    });

    it('サイコロ1個にできるのは、7・8・9がすべて伏せてあるとき', () => {
        expect(canRollOne([1, 2, 3, 4, 5, 6])).toBe(true);
        expect(canRollOne([])).toBe(true);
        expect(canRollOne([1, 7])).toBe(false);
        expect(canRollOne(TILES)).toBe(false);
    });

    it('起きたままの札の合計が点数', () => {
        expect(penaltyOf(TILES)).toBe(45);
        expect(penaltyOf([4, 6])).toBe(10);
        expect(penaltyOf([])).toBe(0);
    });
});

describe('ルール', () => {
    it('手番は札がすべて起きた状態から始まり、振ると合計が出る', () => {
        const game = makeGame(2, 3);
        expect(game.open).toEqual(TILES);
        expect(game.phase).toBe('roll');
        rig(game, 3, 5);
        expect(game.applyCommand(0, { type: 'roll', dice: 2 })).toBe(true);
        expect(game.dice).toEqual([3, 5]);
        expect(game.total()).toBe(8);
        expect(game.phase).toBe('pick');
        expect(game.combos()).toContainEqual([3, 5]);
    });

    it('合計になる札を伏せると、また振る番になる。合計が違う札・伏せた札は断る', () => {
        const game = makeGame(2, 3);
        rig(game, 3, 5);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        expect(game.applyCommand(0, { type: 'shut', tiles: [3, 4] })).toBe(false);
        expect(game.applyCommand(0, { type: 'shut', tiles: [3, 3, 2] })).toBe(false);
        expect(game.applyCommand(0, { type: 'shut', tiles: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'shut', tiles: [8, 'x'] })).toBe(false);
        expect(game.applyCommand(0, { type: 'shut', tiles: [3, 5] })).toBe(true);
        expect(game.open).toEqual([1, 2, 4, 6, 7, 8, 9]);
        expect(game.phase).toBe('roll');
        // 伏せた札は選べない
        rig(game, 4, 4);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        expect(game.applyCommand(0, { type: 'shut', tiles: [3, 5] })).toBe(false);
        expect(game.applyCommand(0, { type: 'shut', tiles: [1, 7] })).toBe(true);
    });

    it('1枚の札を、複数の札の合計としては使えない（合計8に「8」と「3・5」はそれぞれ別）', () => {
        const game = makeGame(2, 3);
        rig(game, 4, 4);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        expect(game.applyCommand(0, { type: 'shut', tiles: [8] })).toBe(true);
        expect(game.open).not.toContain(8);
        expect(game.open).toContain(3);
    });

    it('作れない目が出たら、そこで手番が終わり、残りの札の合計が点数になって次の人の番', () => {
        const game = makeGame(2, 3);
        game.open = [4, 6]; // 残り2枚（合計10）
        rig(game, 1, 1); // 合計2：作れない
        expect(game.applyCommand(0, { type: 'roll', dice: 2 })).toBe(true);
        expect(game.players[0].scores).toEqual([10]);
        expect(game.turn).toBe(1);
        expect(game.open).toEqual(TILES); // 次の人は、札を全部起こした状態から
        expect(game.phase).toBe('roll');
        expect(game.lastTurn).toMatchObject({ seat: 0, score: 10, perfect: false, dice: [1, 1], open: [4, 6] });
        expect(game.events.some(e => e.type === 'turnEnd' && e.seat === 0 && e.score === 10)).toBe(true);
    });

    it('9枚すべて伏せたら（箱を閉じたら）、その手番は0点', () => {
        const game = makeGame(2, 3);
        game.open = [4, 5];
        rig(game, 4, 5);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        expect(game.applyCommand(0, { type: 'shut', tiles: [4, 5] })).toBe(true);
        expect(game.players[0].scores).toEqual([0]);
        expect(game.lastTurn).toMatchObject({ perfect: true, score: 0 });
        expect(game.turn).toBe(1);
    });

    it('サイコロ1個は、7・8・9がすべて伏せてあるときだけ振れる', () => {
        const game = makeGame(2, 3);
        expect(game.applyCommand(0, { type: 'roll', dice: 1 })).toBe(false);
        game.open = [1, 2, 6, 9];
        expect(game.applyCommand(0, { type: 'roll', dice: 1 })).toBe(false);
        game.open = [1, 2, 6];
        rig(game, 6);
        expect(game.applyCommand(0, { type: 'roll', dice: 1 })).toBe(true);
        expect(game.dice).toEqual([6]);
        expect(game.phase).toBe('pick');
        expect(game.applyCommand(0, { type: 'shut', tiles: [1, 2, 6] })).toBe(false); // 合計9は6と違う
        expect(game.applyCommand(0, { type: 'shut', tiles: [6] })).toBe(true);
    });

    it('サイコロの数は1か2だけ', () => {
        const game = makeGame(2, 3);
        game.open = [1, 2];
        [0, 3, '2', null, undefined].forEach(dice => expect(game.applyCommand(0, { type: 'roll', dice })).toBe(false));
    });

    it('全員が決まった回数の手番を行うと終わり、合計が一番低い人が勝つ', () => {
        const game = makeGame(3, 11, { rounds: 2 });
        let guard = 0;
        while (!game.isOver() && guard++ < 1000) playTurn(game);
        expect(game.isOver()).toBe(true);
        game.players.forEach(p => expect(p.scores).toHaveLength(2));
        const totals = game.results().map(r => r.total);
        expect(game.winners.map(id => totals[id])).toEqual(game.winners.map(() => Math.min(...totals)));
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(0, { type: 'roll', dice: 2 })).toBe(false);
    });

    it('ラウンドの数は初期は3。範囲の外は3にする', () => {
        expect(makeGame(2, 1).rounds).toBe(3);
        expect(makeGame(2, 1, { rounds: 5 }).rounds).toBe(5);
        expect(makeGame(2, 1, { rounds: 0 }).rounds).toBe(3);
        expect(makeGame(2, 1, { rounds: 'x' }).rounds).toBe(3);
        expect(makeGame(2, 1, { rounds: 99 }).rounds).toBe(3);
    });

    it('同点なら、全員で勝ちを分け合う', () => {
        const game = makeGame(2, 1, { rounds: 1 });
        game.open = [3];
        rig(game, 1, 1); // 合計2：作れない → 3点
        game.applyCommand(0, { type: 'roll', dice: 2 });
        game.open = [3];
        rig(game, 1, 1);
        game.applyCommand(1, { type: 'roll', dice: 2 });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });

    it('断る操作は状態を変えない', () => {
        const game = makeGame(2, 21);
        rig(game, 2, 3);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        const before = snapshot(game);
        const bad = [
            [1, { type: 'roll', dice: 2 }],
            [0, { type: 'roll', dice: 2 }],        // 札を伏せる番
            [0, { type: 'shut', tiles: [1] }],
            [0, { type: 'shut', tiles: [5, 5] }],
            [0, { type: 'shut', tiles: 5 }],
            [0, { type: 'shut' }],
            [0, { type: 'shut', tiles: [0, 5] }],
            [0, { type: 'shut', tiles: [2.5, 2.5] }],
            [0, { type: 'hold' }],
            [0, { type: 'constructor' }],
            [0, null],
            [0, 'roll'],
            [5, { type: 'shut', tiles: [5] }]
        ];
        bad.forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('先に振っていないと伏せられない', () => {
        const game = makeGame(2, 1);
        expect(game.applyCommand(0, { type: 'shut', tiles: [1] })).toBe(false);
    });

    it('人数は2〜4人', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1), {})).toThrow();
        expect(() => new Game(players(5), {})).toThrow();
        expect(new Game(players(4), {}).players).toHaveLength(4);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じゲームを再現できる（出目はシードから決まる）', () => {
        const game = makeGame(3, 77);
        let guard = 0;
        while (!game.isOver() && guard++ < 1000) playTurn(game);
        const { players: p, options, commands } = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(p, options, commands);
        expect(snapshot(again)).toBe(snapshot(game));
        expect(again.winners).toEqual(game.winners);
    });

    it('途中までの記録からも再現でき、続きを同じように進められる', () => {
        const game = makeGame(2, 5);
        for (let i = 0; i < 9; i++) {
            const seat = game.turn;
            if (game.phase === 'roll') game.applyCommand(seat, { type: 'roll', dice: 2 });
            else game.applyCommand(seat, { type: 'shut', tiles: game.combos()[0] });
        }
        const copy = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        playTurn(game);
        playTurn(copy);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('記録の中の操作は、必要な項目だけ（余計な項目は記録しない）', () => {
        const game = makeGame(2, 5);
        game.applyCommand(0, { type: 'roll', dice: 2, extra: 'x'.repeat(50) });
        expect(game.commands[0].command).toEqual({ type: 'roll', dice: 2 });
        game.applyCommand(0, { type: 'shut', tiles: game.combos()[0].slice().reverse(), extra: 1 });
        expect(Object.keys(game.commands.at(-1).command).sort()).toEqual(['tiles', 'type']);
    });

    it('同じシードなら同じ出目', () => {
        const a = makeGame(2, 9);
        const b = makeGame(2, 9);
        a.applyCommand(0, { type: 'roll', dice: 2 });
        b.applyCommand(0, { type: 'roll', dice: 2 });
        expect(a.dice).toEqual(b.dice);
    });

    it('壊れた記録は、投げて知らせる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 0, command: { type: 'shut', tiles: [1] } }])).toThrow();
    });
});

describe('ビュー', () => {
    it('振る前は組み合わせがなく、振ったら伏せられる組み合わせが入る。JSON にできる', () => {
        const game = makeGame(2, 2);
        expect(createGameView(game, 0).combos).toEqual([]);
        rig(game, 3, 5);
        game.applyCommand(0, { type: 'roll', dice: 2 });
        const view = createGameView(game, 0);
        expect(view.phase).toBe('pick');
        expect(view.total).toBe(8);
        expect(view.combos).toContainEqual([3, 5]);
        expect(view.canRollOne).toBe(false);
        expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    });

    it('7・8・9が伏せてあれば、振る番のビューで canRollOne が true', () => {
        const game = makeGame(2, 2);
        game.open = [1, 4];
        expect(createGameView(game, 0).canRollOne).toBe(true);
    });

    it('シードを入れず、だれから見ても同じ（you だけが違う）', () => {
        const game = makeGame(2, 2);
        const a = createGameView(game, 0);
        const b = createGameView(game, 1);
        expect(JSON.stringify(a)).not.toMatch(/seed/i);
        expect({ ...a, you: null }).toEqual({ ...b, you: null });
    });
});
