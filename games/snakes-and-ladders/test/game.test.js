import { describe, it, expect } from 'vitest';
import Game, { MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { BOARDS, BOARD_IDS, GOAL_RULES } from '../public/js/boards.js';
import { players, makeGame, fixDice, place, rollWith, snapshot } from './helpers.js';

describe('始まり', () => {
    it('2〜4人。全員がふりだしで、券を持ち、最初の人の番', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        const game = makeGame(3, 5, { board: 'small' });
        expect(game.players.map(p => p.pos)).toEqual([0, 0, 0]);
        expect(game.players.map(p => p.tickets)).toEqual([2, 2, 2]);
        expect(game.turn).toBe(0);
        expect(game.phase).toBe('roll');
        expect(game.options).toMatchObject({ board: 'small', goalRule: 'exact', tickets: 2 });
        expect(new Game(players(2), { board: 'zzz', goalRule: 'zzz', tickets: 9 }).options).toMatchObject({ board: 'classic', goalRule: 'exact', tickets: 2 });
        expect(makeGame(2, 1, { tickets: 0 }).players[0].tickets).toBe(0);
    });

    it('同じシードなら同じ目が出る。サイコロは1〜6', () => {
        const a = makeGame(2, 7, { tickets: 0 });
        const b = makeGame(2, 7, { tickets: 0 });
        for (let i = 0; i < 30; i++) {
            a.applyCommand(a.turn, { type: 'roll' });
            b.applyCommand(b.turn, { type: 'roll' });
            expect(a.rolled === null || (a.rolled >= 1 && a.rolled <= 6)).toBe(true);
        }
        expect(snapshot(a)).toBe(snapshot(b));
        const rolls = a.events.filter(e => e.type === 'roll').map(e => e.value);
        expect(rolls.length).toBeGreaterThan(10);
        expect(new Set(rolls).size).toBeGreaterThan(3);
    });
});

describe('進む・手番', () => {
    it('目の数だけ進み、手番が移る。1周すると巡目が増える', () => {
        const game = makeGame(2, 1, { board: 'small' });
        expect(rollWith(game, 1)).toBe(true);
        expect(game.players[0].pos).toBe(1);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.path.length === 1)).toBe(true);
        expect(game.round).toBe(1);
        rollWith(game, 2);
        expect(game.turn).toBe(0);
        expect(game.round).toBe(2);
        expect(game.players.map(p => p.turns)).toEqual([2, 1]);
    });

    it('自分の番でない人・知らない操作・おかしな操作は、断って状態を変えない', () => {
        const game = makeGame(2, 3);
        const before = snapshot(game);
        [[1, { type: 'roll' }], [1, { type: 'pick', value: 3 }], [0, { type: 'proxy' }], [0, null], [0, 'roll'], [9, { type: 'roll' }],
            [0, { type: 'pick', value: 0 }], [0, { type: 'pick', value: 7 }], [0, { type: 'pick', value: 2.5 }], [0, { type: 'pick' }], [0, { type: 'pick', value: '3' }]].forEach(([seat, command]) => {
            expect(game.applyCommand(seat, command), JSON.stringify(command)).toBe(false);
            expect(game.lastError).toBeTruthy();
        });
        expect(snapshot(game)).toBe(before);
    });

    it('操作の記録には、決めた項目だけが残る', () => {
        const game = makeGame(2, 3);
        game.applyCommand(0, { type: 'roll', extra: 'x'.repeat(50) });
        expect(game.commands.at(-1)).toEqual({ playerId: 0, command: { type: 'roll' } });
        game.applyCommand(1, { type: 'pick', value: 4, extra: 1 });
        expect(game.commands.at(-1)).toEqual({ playerId: 1, command: { type: 'pick', value: 4 } });
    });
});

describe('はしごとヘビ', () => {
    it('はしごの下に止まると、上へ上がる', () => {
        const game = makeGame(2, 1, { board: 'small' });
        place(game, 0, 1);
        rollWith(game, 2); // 3 → 19
        expect(game.players[0].pos).toBe(19);
        expect(game.events.some(e => e.type === 'jump' && e.kind === 'ladder' && e.from === 3 && e.to === 19)).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('ヘビの頭に止まると、しっぽまで落ちる', () => {
        const game = makeGame(2, 1, { board: 'small' });
        place(game, 0, 12);
        rollWith(game, 5); // 17 → 4
        expect(game.players[0].pos).toBe(4);
        expect(game.events.some(e => e.type === 'jump' && e.kind === 'snake' && e.from === 17 && e.to === 4)).toBe(true);
    });

    it('2つの盤すべてで、どのはしご・ヘビに止まっても、上がり先・落ち先で止まって手番が移る', () => {
        BOARD_IDS.forEach(id => {
            const board = BOARDS[id];
            [...Object.entries(board.ladders), ...Object.entries(board.snakes)].forEach(([from, to]) => {
                const game = makeGame(2, 1, { board: id });
                place(game, 0, Number(from) - 1);
                expect(rollWith(game, 1), `${id}:${from}`).toBe(true);
                expect(game.players[0].pos).toBe(to);
                expect(game.turn).toBe(1);
            });
        });
    });

    it('ほかの人がいるマスにも止まれる（ぶつからない）', () => {
        const game = makeGame(2, 1, { board: 'small' });
        place(game, 1, 6);
        place(game, 0, 5);
        rollWith(game, 1);
        expect(game.players.map(p => p.pos)).toEqual([6, 6]);
    });
});

describe('目えらび券', () => {
    it('券を1枚使うと、出す目を決めて進む。券が減り、手番が移る', () => {
        const game = makeGame(2, 1, { board: 'small' });
        place(game, 0, 1);
        expect(game.applyCommand(0, { type: 'pick', value: 2 })).toBe(true); // 3 → 19
        expect(game.players[0].pos).toBe(19);
        expect(game.players[0].tickets).toBe(1);
        expect(game.players[1].tickets).toBe(2);
        expect(game.turn).toBe(1);
        const roll = game.events.find(e => e.type === 'roll');
        expect(roll).toMatchObject({ seat: 0, value: 2, picked: true, left: 1 });
        expect(game.rolled === null || game.rolled === 2).toBe(true);
    });

    it('券が尽きたら、決められない。券のルールなし（0枚）でも決められない', () => {
        const game = makeGame(2, 1, { board: 'small', tickets: 1 });
        expect(game.applyCommand(0, { type: 'pick', value: 3 })).toBe(true);
        expect(game.applyCommand(1, { type: 'pick', value: 3 })).toBe(true);
        expect(game.applyCommand(0, { type: 'pick', value: 3 })).toBe(false);
        expect(game.lastError).toContain('券');
        expect(game.applyCommand(0, { type: 'roll' })).toBe(true);
        const none = makeGame(2, 1, { tickets: 0 });
        expect(none.applyCommand(0, { type: 'pick', value: 3 })).toBe(false);
    });

    it('決めた目でも、ゴールの決まりは同じ。ちょうどで越える目は動けない', () => {
        const game = makeGame(2, 1, { board: 'small', goalRule: 'exact' });
        place(game, 0, 62);
        game.applyCommand(0, { type: 'pick', value: 5 });
        expect(game.players[0].pos).toBe(62);
        expect(game.players[0].tickets).toBe(1); // 券は使った
        game.applyCommand(1, { type: 'roll' });
        place(game, 0, 62);
        game.applyCommand(0, { type: 'pick', value: 2 });
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
    });
});

describe('ゴール', () => {
    const near = (rule, from = 60) => {
        const game = makeGame(2, 1, { board: 'small', goalRule: rule });
        place(game, 0, from);
        return game;
    };

    it('ちょうどでゴール：先に着いた人の勝ちで、そこで終わる。順位は位置の順', () => {
        const game = near('exact');
        place(game, 1, 10);
        rollWith(game, 4);
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.results().map(r => [r.seat, r.rank])).toEqual([[0, 1], [1, 2]]);
        expect(game.applyCommand(1, { type: 'roll' })).toBe(false);
        expect(game.actors()).toEqual([]);
    });

    it('ちょうど：越える目は動かず、手番が移る', () => {
        const game = near('exact');
        rollWith(game, 6);
        expect(game.players[0].pos).toBe(60);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.kind === 'blocked')).toBe(true);
    });

    it('余った分は戻る：越えた分だけ戻る（戻った先がヘビの頭なら落ちる）', () => {
        const game = near('bounce', 62);
        rollWith(game, 5); // 67 → 64 から3戻って 61
        expect(game.players[0].pos).toBe(61);
        expect(game.isOver()).toBe(false);
        expect(game.turn).toBe(1);
        expect(game.events.some(e => e.type === 'move' && e.kind === 'bounce')).toBe(true);
        const snake = near('bounce', 60);
        rollWith(snake, 6); // 66 → 64 から2戻って 62（ヘビの頭）→ 50
        expect(snake.players[0].pos).toBe(50);
    });

    it('越えてOK：ゴールに届けば、越えてもゴール', () => {
        const game = near('free', 62);
        rollWith(game, 6);
        expect(game.isOver()).toBe(true);
        expect(game.players[0].pos).toBe(64);
    });

    it('4人でも、勝った人が1位、ほかは位置の順（同じ位置は同順位）', () => {
        const game = makeGame(4, 2, { board: 'small' });
        place(game, 0, 63);
        place(game, 1, 20);
        place(game, 2, 20);
        place(game, 3, 5);
        rollWith(game, 1);
        expect(game.results().map(r => [r.seat, r.rank])).toEqual([[0, 1], [1, 2], [2, 2], [3, 4]]);
    });
});

describe('記録からの再現', () => {
    it('最後まで打った操作（振る・券で決める）の記録から、同じゲームを作り直せる', () => {
        BOARD_IDS.forEach((board, i) => {
            GOAL_RULES.forEach((goalRule, k) => {
                const game = makeGame(3, 40 + i * 3 + k, { board, goalRule });
                let steps = 0;
                while (!game.isOver() && steps++ < 5000) {
                    const seat = game.turn;
                    const usePick = steps % 5 === 0 && game.players[seat].tickets > 0;
                    game.applyCommand(seat, usePick ? { type: 'pick', value: 1 + (steps % 6) } : { type: 'roll' });
                }
                expect(game.isOver()).toBe(true);
                expect(game.commands.some(c => c.command.type === 'pick')).toBe(true);
                const saved = JSON.parse(JSON.stringify(game.persist()));
                const again = Game.replay(saved.players, saved.options, saved.commands);
                expect(snapshot(again)).toBe(snapshot(game));
                expect(again.winners).toEqual(game.winners);
            });
        });
    });

    it('記録がおかしければ、再現で例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1 }, [{ playerId: 1, command: { type: 'roll' } }])).toThrow();
        expect(() => Game.replay(players(2), { seed: 1, tickets: 0 }, [{ playerId: 0, command: { type: 'pick', value: 2 } }])).toThrow();
    });
});

describe('動きの出来事', () => {
    it('振る → 動く → はしご・ヘビ → 手番、の順で出来事が出る。seq は増え続ける', () => {
        const game = makeGame(2, 1, { board: 'small' });
        place(game, 0, 1);
        const start = game.eventSeq;
        rollWith(game, 2);
        const types = game.events.filter(e => e.seq > start).map(e => e.type);
        expect(types).toEqual(['roll', 'move', 'jump', 'turn']);
        const seqs = game.events.map(e => e.seq);
        expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    });

    it('出来事に、サイコロの先の目（シード）は入らない', () => {
        const game = makeGame(2, 99);
        fixDice(game, 4);
        game.applyCommand(0, { type: 'roll' });
        expect(JSON.stringify(game.events)).not.toMatch(/seed/);
    });
});
