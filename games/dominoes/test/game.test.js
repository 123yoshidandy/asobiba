import { describe, it, expect } from 'vitest';
import Game, { TILES, HAND_SIZE, isDouble, pointsOf, endsOf, orient, legalMoves, openingTile } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { makeGame, players, setup, line, playToEnd, snapshot } from './helpers.js';

describe('牌', () => {
    it('ダブルシックスは28枚。重複はない', () => {
        expect(TILES).toHaveLength(28);
        expect(new Set(TILES).size).toBe(28);
        expect(TILES.filter(isDouble)).toHaveLength(7);
        expect(TILES.reduce((sum, tile) => sum + pointsOf(tile), 0)).toBe(168);
    });

    it('牌をつなげる向き：端の目と同じ目が、つなぎ目になる', () => {
        const table = line([2, 4], [4, 1]);
        expect(endsOf(table)).toEqual([2, 1]);
        expect(orient(table, '15', 'R')).toEqual({ tile: '15', a: 1, b: 5 });
        expect(orient(table, '05', 'R')).toBe(null);
        expect(orient(table, '23', 'L')).toEqual({ tile: '23', a: 3, b: 2 });
        expect(orient(table, '36', 'L')).toBe(null);
        // ダブルは、そのまま
        expect(orient(line([4, 3]), '33', 'R')).toEqual({ tile: '33', a: 3, b: 3 });
    });
});

describe('配る', () => {
    it('1人7枚ずつ配り、同じ牌は2人に配らない（2〜4人）', () => {
        for (const count of [2, 3, 4]) {
            const game = makeGame(5, {}, count);
            expect(game.players.every(p => p.hand.length === HAND_SIZE)).toBe(true);
            const all = game.players.flatMap(p => p.hand);
            expect(new Set(all).size).toBe(count * HAND_SIZE);
        }
    });

    it('いちばん大きいダブルを持つ人から始め、その牌だけが最初に出せる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed);
            const doubles = game.players.flatMap(p => p.hand).filter(isDouble).sort();
            expect(game.opener).toBe(doubles.at(-1)); // 4人なら全部配られるので、66 から
            expect(game.players[game.turn].hand).toContain(game.opener);
            expect(game.legalFor(game.turn).moves).toEqual([{ tile: game.opener, side: 'R' }]);
        }
    });

    it('ダブルがなければ、目の合計がいちばん大きい牌（同じなら大きい目が大きい牌）', () => {
        expect(openingTile(['01', '46', '35', '25'])).toBe('46');
        expect(openingTile(['01', '36', '45', '25'])).toBe('36');
        expect(openingTile(['01', '36', '22', '25'])).toBe('22');
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(makeGame(7).players.map(p => p.hand)).toEqual(makeGame(7).players.map(p => p.hand));
        expect(makeGame(7).players.map(p => p.hand)).not.toEqual(makeGame(8).players.map(p => p.hand));
    });

    it('人数は2〜4人', () => {
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect(() => new Game(players(2))).not.toThrow();
    });
});

describe('手番', () => {
    it('端の目と同じ牌を出すと、列に並び、次の人の番になる', () => {
        const game = makeGame(1);
        setup(game, { table: line([2, 4], [4, 1]), hands: [['15', '02'], ['25', '36'], ['13', '34'], ['44', '56']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '15', side: 'R' })).toBe(true);
        expect(game.table.map(e => e.tile)).toEqual(['24', '14', '15']);
        expect(endsOf(game.table)).toEqual([2, 5]);
        expect(game.turn).toBe(1);
        // 左にも出せる（2 の端に 02）
        game.turn = 0;
        expect(game.applyCommand(0, { type: 'play', tile: '02', side: 'L' })).toBe(true);
        expect(game.table[0]).toEqual({ tile: '02', a: 0, b: 2 });
        expect(endsOf(game.table)).toEqual([0, 5]);
    });

    it('つながらない牌・持っていない牌・手番でない人・ほかの操作は断り、状態を変えない', () => {
        const game = makeGame(2);
        setup(game, { table: line([2, 4], [4, 1]), hands: [['15', '36'], ['03', '12'], ['13', '34'], ['44', '56']], turn: 0 });
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', tile: '36', side: 'R' })).toBe(false);
        expect(game.lastError).toContain('つながっていません');
        expect(game.applyCommand(0, { type: 'play', tile: '12', side: 'R' })).toBe(false);
        expect(game.lastError).toContain('持っていない');
        expect(game.applyCommand(0, { type: 'play', tile: '15', side: 'X' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', tile: '12', side: 'R' })).toBe(false);
        expect(game.lastError).toContain('あなたの番');
        expect(game.applyCommand(0, { type: 'pass' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'play', tile: '15', side: 'R' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('最初は、決まった牌しか出せない', () => {
        const game = makeGame(3);
        const other = game.players[game.turn].hand.find(t => t !== game.opener);
        expect(game.applyCommand(game.turn, { type: 'play', tile: other, side: 'R' })).toBe(false);
        expect(game.applyCommand(game.turn, { type: 'play', tile: game.opener, side: 'L' })).toBe(true);
        expect(game.table).toHaveLength(1);
    });

});

describe('パスと詰まり', () => {
    it('出せる牌がない人は飛ばされ、パスの記録（持っていない目）が残る', () => {
        const game = makeGame(4);
        setup(game, { table: line([2, 4], [4, 1]), hands: [['15', '02'], ['36', '66'], ['35', '56'], ['01', '55']], turn: 0 });
        game.players.forEach(p => { p.missing = []; });
        // 0 が 02 を左に出すと、端は 0 と 1。席1（36・66）は出せない → パス。席2（35・56）も出せない → パス。席3（01）は出せる
        expect(game.applyCommand(0, { type: 'play', tile: '02', side: 'L' })).toBe(true);
        expect(game.events.filter(e => e.type === 'pass').map(e => e.seat)).toEqual([1, 2]);
        expect(game.turn).toBe(3);
        expect(game.players[1].missing).toEqual([0, 1]);
        expect(game.players[2].missing).toEqual([0, 1]);
        expect(game.players[0].missing).toEqual([]);
        expect(game.passStreak).toBe(2);
        expect(game.logs.some(l => l.includes('パス'))).toBe(true);
    });

    it('出せる牌があるときは、パスにならない（手番が来る）', () => {
        const game = makeGame(4);
        setup(game, { table: line([2, 4], [4, 1]), hands: [['15', '02'], ['23', '66'], ['35', '56'], ['01', '55']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '15', side: 'R' })).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'pass')).toBe(false);
    });

    it('全員が続けてパスしたら詰まりで終わる。残りの点が少ない順', () => {
        const game = makeGame(6);
        // 0 が 04 を出すと、端は 0 と 4（44 の列の右端が 4 になり、左端が 0）。ほかの人はどちらの目も持たない
        setup(game, {
            table: line([3, 3]),
            hands: [['34', '11'], ['12', '15'], ['22', '25'], ['26', '56']], turn: 0
        });
        expect(game.applyCommand(0, { type: 'play', tile: '34', side: 'R' })).toBe(true);
        // 端は 3 と 4。席0（11）も含め、だれも出せない
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('blocked');
        const points = game.players.map(p => p.points);
        expect(points).toEqual([2, 9, 11, 19]);
        expect(game.players.map(p => p.rank)).toEqual([1, 2, 3, 4]);
        expect(game.winners).toEqual([0]);
        expect(game.result.standings.map(s => s.seat)).toEqual([0, 1, 2, 3]);
    });

    it('詰まりで同点なら、同じ順位（1位が並べば、どちらも勝ち）', () => {
        const game = makeGame(6, {}, 2);
        setup(game, { table: line([3, 3]), hands: [['34', '16'], ['16']], turn: 0 });
        game.players[1].hand = ['16'];
        // 席0が 34 を出すと端は 3 と 4。席1の 16 は出せず、席0の 16 も出せない → 詰まり。どちらも残りは 16（7点）
        expect(game.applyCommand(0, { type: 'play', tile: '34', side: 'R' })).toBe(true);
        expect(game.reason).toBe('blocked');
        expect(game.players.map(p => p.points)).toEqual([7, 7]);
        expect(game.players.map(p => p.rank)).toEqual([1, 1]);
        expect(game.winners).toEqual([0, 1]);
    });
});

describe('出し切り', () => {
    it('手札を出し切った人が1位で、すぐ終わる。ほかは残りの点が少ない順', () => {
        const game = makeGame(8);
        setup(game, { table: line([2, 4]), hands: [['45'], ['03', '11'], ['13', '30'], ['66', '16']], turn: 0 });
        expect(game.applyCommand(0, { type: 'play', tile: '45', side: 'R' })).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.reason).toBe('out');
        expect(game.players[0].status).toBe('out');
        // 席1：03(3)+11(2)=5、席2：13(4)+30(3)=7、席3：66(12)+16(7)=19
        expect(game.players.map(p => p.points)).toEqual([0, 5, 7, 19]);
        expect(game.players.map(p => p.rank)).toEqual([1, 2, 3, 4]);
        expect(game.winners).toEqual([0]);
        expect(game.applyCommand(1, { type: 'play', tile: '03', side: 'R' })).toBe(false);
    });

    it('出し切った人以外で、同点なら同じ順位', () => {
        const game = makeGame(8);
        setup(game, { table: line([2, 4]), hands: [['45'], ['03', '11'], ['14', '00'], ['66']], turn: 0 });
        game.applyCommand(0, { type: 'play', tile: '45', side: 'R' });
        expect(game.players.map(p => p.points)).toEqual([0, 5, 5, 12]);
        expect(game.players.map(p => p.rank)).toEqual([1, 2, 2, 4]);
    });

    it('出し切った人は、残りの点が0の人（00 だけが残った人）より上', () => {
        const game = makeGame(9, {}, 3);
        setup(game, { table: line([2, 4]), hands: [['45'], ['00'], ['13', '30']], turn: 0 });
        game.applyCommand(0, { type: 'play', tile: '45', side: 'R' });
        expect(game.players.map(p => p.rank)).toEqual([1, 2, 3]);
        expect(game.players[1].points).toBe(0);
    });
});

describe('終わりまで', () => {
    it('CPU 同士で最後まで進み、全員に順位が付く（2〜4人）。1位は必ずいる', () => {
        for (const count of [2, 3, 4]) {
            for (let seed = 1; seed <= 40; seed++) {
                const game = playToEnd(makeGame(seed, {}, count));
                expect(game.isOver()).toBe(true);
                expect(game.players.every(p => p.rank >= 1 && p.rank <= count)).toBe(true);
                expect(game.winners.length).toBeGreaterThan(0);
                expect(game.players.map(p => p.hand.length).reduce((a, b) => a + b, 0) + game.table.length).toBe(count * HAND_SIZE);
                // 列は、つなぎ目の目が必ず合っている
                game.table.slice(1).forEach((entry, i) => expect(entry.a).toBe(game.table[i].b));
            }
        }
    });

    it('出し切りで終わる試合も、詰まりで終わる試合もある', () => {
        const reasons = new Set();
        for (let seed = 1; seed <= 60; seed++) reasons.add(playToEnd(makeGame(seed, {}, 3)).reason);
        expect([...reasons].sort()).toEqual(['blocked', 'out']);
    });
});

describe('ビュー', () => {
    it('手札は本人だけ（終わったら残りの牌を全員に見せる）。シードは入れない', () => {
        const game = makeGame(9);
        const view = createGameView(game, 1);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.players.every(p => p.hand === undefined && p.remaining.length === 0)).toBe(true);
        const text = JSON.stringify(view);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"');
        expect(view.events[0].hand).toEqual(game.events[0].hands[1]);
        const watcher = createGameView(game, null);
        expect(watcher.hand).toEqual([]);
        expect(watcher.events[0].hand).toEqual([]);
        playToEnd(game);
        const done = createGameView(game, 1);
        expect(done.players.map(p => p.remaining)).toEqual(game.players.map(p => p.hand));
        expect(done.players.every(p => typeof p.points === 'number')).toBe(true);
    });

    it('手番の人の legal は、できる手の一覧', () => {
        const game = makeGame(10);
        const view = createGameView(game, game.turn);
        expect(view.legal.moves).toEqual(legalMoves(game.players[game.turn].hand, game.table, game.opener));
        expect(createGameView(game, (game.turn + 1) % 4).legal.moves).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から、同じ局面を再現できる', () => {
        for (const count of [2, 3, 4]) {
            const game = playToEnd(makeGame(21, {}, count));
            const saved = JSON.parse(JSON.stringify(game.persist()));
            const again = Game.replay(saved.players, saved.options, saved.commands);
            // CPU かどうかは再現に関係しない（保存のあとで席が CPU に替わっても同じ）
            again.players.forEach((p, i) => { p.isCPU = game.players[i].isCPU; });
            expect(snapshot(again)).toBe(snapshot(game));
        }
    });

    it('途中までの記録からも再現でき、続きを打てる', () => {
        const game = playToEnd(makeGame(22));
        const half = game.commands.slice(0, 10);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, half);
        expect(again.isOver()).toBe(false);
        expect(again.commands).toHaveLength(10);
        expect(again.applyCommand(game.commands[10].playerId, game.commands[10].command)).toBe(true);
    });

    it('再現できない記録は投げる', () => {
        const game = makeGame(23);
        expect(() => Game.replay(players(), game.options, [{ playerId: game.turn, command: { type: 'play', tile: '00', side: 'R' } }])).toThrow();
    });
});
