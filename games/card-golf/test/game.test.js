import { describe, it, expect } from 'vitest';
import Game, { DECK, MIN_PLAYERS, MAX_PLAYERS, MAX_TURNS, normalizeRounds, pointsOf, gridScore, matchedColumns } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, startPlay, setup, cmd, snapshot } from './helpers.js';

const allCards = (game) => [...game.players.flatMap(p => p.grid), ...game.drawPile, ...game.discardPile, ...(game.held ? [game.held] : [])];
const playOut = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
    return game;
};

describe('配る', () => {
    it.each([2, 3, 4])('%i人：6枚ずつ伏せて並べ、捨て札に1枚めくる。52枚が1枚も欠けず重ならない', (count) => {
        const game = makeGame(7, count);
        game.players.forEach(p => {
            expect(p.grid.length).toBe(6);
            expect(p.up.some(Boolean)).toBe(false);
        });
        expect(allCards(game).sort()).toEqual([...DECK].sort());
        expect(game.discardPile.length).toBe(1);
        expect(game.drawPile.length).toBe(52 - 6 * count - 1);
        expect(game.step).toBe('setup');
    });

    it('人数は2〜4人。ホールは3・6・9（知らない値は9）', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect([3, '6', 9, 1, 4, undefined, 'x'].map(normalizeRounds)).toEqual([3, 6, 9, 9, 9, 9, 9]);
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });
});

describe('得点', () => {
    it('A は1点、2は−2点、3〜10はその数、J・Q は10点、K は0点', () => {
        expect(['AS', '2H', '3D', '9C', 'TS', 'JH', 'QD', 'KC'].map(pointsOf)).toEqual([1, -2, 3, 9, 10, 10, 10, 0]);
    });

    it('縦に同じ数字が並んだ列は0点（スートは問わない）。2の列も0点で、−4点にはならない', () => {
        expect(gridScore(['7S', '9D', '4C', '7H', 'KH', '6D'])).toBe(19);
        expect(gridScore(['2S', '2D', 'KC', '2H', '2C', 'QD'])).toBe(10); // 2が横に並んでも、同じ列だけ0点
        expect(gridScore(['2S', '3D', 'KC', '2H', '5C', 'QD'])).toBe(18); // 左の列だけ0点（3+5+10）
        expect(gridScore(['2S', '2D', '2C', '2H', '2C', '2D'])).toBe(0);
        expect(matchedColumns(['7S', '9D', '4C', '7H', 'KH', '4D'])).toEqual([0, 2]);
    });

    it('伏せた札は、見えている点には数えない', () => {
        expect(gridScore([null, '9D', null, null, 'KH', null])).toBe(9);
        expect(gridScore(['7S', null, null, '7H', null, null])).toBe(0); // 見えていて同じ数字
        expect(gridScore(['7S', null, null, null, null, null])).toBe(7);
    });
});

describe('最初の2枚', () => {
    it('始める人から順に、自分で2枚ずつ表にする。全員が終わったら、始める人が本番を始める', () => {
        const game = makeGame(3, 3);
        const order = [];
        const starter = game.starter;
        for (let i = 0; i < 6; i++) {
            expect(game.step).toBe('setup');
            order.push(game.turn);
            expect(cmd(game, { type: 'reveal', pos: i % 2 === 0 ? 4 : 1 }), game.lastError).toBe(true);
        }
        expect(order).toEqual([0, 1, 2].map((_, i) => (starter + Math.floor(i)) % 3).flatMap(s => [s, s]));
        expect(game.step).toBe('draw');
        expect(game.turn).toBe(starter);
        game.players.forEach(p => expect(p.up.filter(Boolean).length).toBe(2));
    });

    it('表の札・自分の番でない人・手順の違う操作は断る', () => {
        const game = makeGame(3, 3);
        const seat = game.turn;
        expect(cmd(game, { type: 'reveal', pos: 0 })).toBe(true);
        expect(cmd(game, { type: 'reveal', pos: 0 })).toBe(false);
        expect(game.lastError).toBe('伏せた札を選んでください');
        expect(cmd(game, { type: 'reveal', pos: 9 })).toBe(false);
        expect(cmd(game, { type: 'reveal', pos: 1 }, (seat + 1) % 3)).toBe(false);
        expect(cmd(game, { type: 'draw' })).toBe(false);
        expect(cmd(game, { type: 'swap', pos: 0 })).toBe(false);
    });
});

describe('札を手に入れる', () => {
    const base = () => {
        const game = makeGame(1, 3);
        setup(game, {
            grids: [['5H', '9H', 'KS', '2C', 'QS', '3D'], ['AS', '8S', '7D', 'TD', '6C', '4D'], ['JH', 'JD', '2S', 'AC', '9S', '5C']],
            ups: [[0, 3], [1, 4], [2, 5]], drawPile: ['4S', '6H', '8H'], discards: ['TH', '7S']
        });
        return game;
    };

    it('山札から引くと、いちばん上の1枚を手に持つ（手順が置くほうへ進む）', () => {
        const game = base();
        expect(cmd(game, { type: 'draw' })).toBe(true);
        expect(game.held).toBe('8H');
        expect(game.heldFrom).toBe('deck');
        expect(game.step).toBe('place');
        expect(game.drawPile).toEqual(['4S', '6H']);
        expect(cmd(game, { type: 'draw' })).toBe(false);
        expect(cmd(game, { type: 'take' })).toBe(false);
    });

    it('捨て札を取ると、その一番上を手に持つ', () => {
        const game = base();
        expect(cmd(game, { type: 'take' })).toBe(true);
        expect(game.held).toBe('7S');
        expect(game.heldFrom).toBe('discard');
        expect(game.discardPile).toEqual(['TH']);
    });

    it('自分の番でない人は、引けない・取れない', () => {
        const game = base();
        expect(cmd(game, { type: 'draw' }, 1)).toBe(false);
        expect(cmd(game, { type: 'take' }, 2)).toBe(false);
    });
});

describe('置く', () => {
    const base = () => {
        const game = makeGame(1, 3);
        setup(game, {
            grids: [['5H', '9H', 'KS', '2C', 'QS', '3D'], ['AS', '8S', '7D', 'TD', '6C', '4D'], ['JH', 'JD', '2S', 'AC', '9S', '5C']],
            ups: [[0, 3], [1, 4], [2, 5]], drawPile: ['4S', '6H', '8H'], discards: ['TH', '7S']
        });
        return game;
    };

    it('表の札と入れ替える：外した札は捨て札の一番上になり、手番が移る', () => {
        const game = base();
        cmd(game, { type: 'take' });
        expect(cmd(game, { type: 'swap', pos: 0 })).toBe(true);
        expect(game.players[0].grid[0]).toBe('7S');
        expect(game.discardPile.at(-1)).toBe('5H');
        expect(game.held).toBe(null);
        expect(game.turn).toBe(1);
        expect(game.step).toBe('draw');
    });

    it('伏せた札と入れ替える：伏せていた札が表になって、捨て札へ出る', () => {
        const game = base();
        cmd(game, { type: 'draw' });
        expect(cmd(game, { type: 'swap', pos: 2 })).toBe(true);
        expect(game.players[0].up[2]).toBe(true);
        expect(game.players[0].grid[2]).toBe('8H');
        expect(game.discardPile.at(-1)).toBe('KS');
        const event = game.events.at(-1);
        expect(event).toMatchObject({ type: 'swap', seat: 0, pos: 2, card: '8H', out: 'KS', wasUp: false });
    });

    it('山札から引いたときだけ、入れ替えずに捨てて、伏せた札をめくれる', () => {
        const game = base();
        cmd(game, { type: 'draw' });
        expect(cmd(game, { type: 'discard', pos: 0 })).toBe(false); // 表の札はめくれない
        expect(cmd(game, { type: 'discard', pos: null })).toBe(false); // 伏せた札があるのに、めくらない
        expect(cmd(game, { type: 'discard', pos: 1 })).toBe(true);
        expect(game.discardPile.at(-1)).toBe('8H');
        expect(game.players[0].up[1]).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('捨て札から取った札は、捨てられない（必ず入れ替える）', () => {
        const game = base();
        cmd(game, { type: 'take' });
        const before = snapshot(game);
        expect(cmd(game, { type: 'discard', pos: 1 })).toBe(false);
        expect(game.lastError).toBe('捨て札から取った札は、捨てられません');
        expect(snapshot(game)).toBe(before);
    });

    it('6枚すべてが表のときは、めくる札がないので、捨てるだけ（位置は null）', () => {
        const game = base();
        setup(game, { grids: game.players.map(p => p.grid), ups: [[0, 1, 2, 3, 4, 5], [0], [0]], drawPile: ['4S', '6H', '8H'], discards: ['TH'] });
        cmd(game, { type: 'draw' });
        expect(cmd(game, { type: 'discard', pos: 1 })).toBe(false);
        expect(cmd(game, { type: 'discard', pos: null })).toBe(true);
        expect(game.discardPile.at(-1)).toBe('8H');
    });

    it('断る操作は状態を変えない', () => {
        const game = base();
        cmd(game, { type: 'draw' });
        const before = snapshot(game);
        [{ type: 'swap', pos: 6 }, { type: 'swap', pos: -1 }, { type: 'swap', pos: 1.5 }, { type: 'swap' }, { type: 'discard', pos: 'x' }, { type: 'fly' }, null, 'swap'].forEach(command => {
            expect(cmd(game, command)).toBe(false);
        });
        expect(cmd(game, { type: 'swap', pos: 0 }, 1)).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('ホールの終わり', () => {
    // 席 0 の残りの伏せた札は位置 5 だけ。席 0 が手番
    const nearEnd = (count = 3) => {
        const game = makeGame(1, count);
        const grids = [['5H', '9H', 'KS', '2C', 'QS', '3D'], ['AS', '8S', '7D', 'TD', '6C', '4D'], ['JH', 'JD', '2S', 'AC', '9S', '5C'], ['KD', 'KC', '2D', '3H', '4C', '6S']].slice(0, count);
        setup(game, { grids, ups: [[0, 1, 2, 3, 4], [0, 1], [0, 1], [0, 1]], drawPile: ['4S', '6H', '8H', '3S', '3C', '3H'], discards: ['TH'] });
        return game;
    };

    it('6枚すべてが表になった人が出たら、ほかの人は最後に1手ずつ打って、そのあと終わる', () => {
        const game = nearEnd(3);
        cmd(game, { type: 'draw' });
        cmd(game, { type: 'swap', pos: 5 }); // 席0：すべて表（8H と 3D を入れ替え）
        expect(game.ender).toBe(0);
        expect(game.turn).toBe(1);
        expect(game.round).toBe(0);
        cmd(game, { type: 'draw' });
        cmd(game, { type: 'swap', pos: 2 }); // 席1の最後の1手
        expect(game.turn).toBe(2);
        expect(game.round).toBe(0);
        cmd(game, { type: 'take' });
        cmd(game, { type: 'swap', pos: 0 }); // 席2の最後の1手。席0には戻らず、ホールが終わる
        expect(game.history.length).toBe(1);
        expect(game.round).toBe(1);
        expect(game.step).toBe('setup');
        expect(game.history[0].ender).toBe(0);
        expect(game.history[0].capped).toBe(false);
    });

    it('終わったとき、全員の札をすべて表にして点を数える（伏せた札も数える）。合計に足す', () => {
        const game = nearEnd(2);
        cmd(game, { type: 'draw' });
        cmd(game, { type: 'swap', pos: 5 }); // 席0：山札の一番上の 3H と入れ替え
        cmd(game, { type: 'take' });
        cmd(game, { type: 'swap', pos: 4 }); // 席1：位置4（6C）を、捨て札の 3D（さっき外した札）と入れ替え
        const end = game.events.find(e => e.type === 'roundEnd');
        expect(end.grids[0]).toEqual(['5H', '9H', 'KS', '2C', 'QS', '3H']);
        expect(end.points).toEqual([gridScore(['5H', '9H', 'KS', '2C', 'QS', '3H']), gridScore(['AS', '8S', '7D', 'TD', '3D', '4D'])]);
        expect(game.totals).toEqual(end.points);
        expect(end.winners).toEqual(end.points[0] <= end.points[1] ? [0] : [1]);
        expect(game.players.every(p => p.grid.length === 6)).toBe(true);
    });

    it('次のホールは、1つ隣の席から始まり、配り直す', () => {
        const game = nearEnd(3);
        const starter = game.starter;
        cmd(game, { type: 'draw' });
        cmd(game, { type: 'swap', pos: 5 });
        for (let i = 0; i < 2; i++) { cmd(game, { type: 'draw' }); cmd(game, { type: 'swap', pos: 0 }); }
        expect(game.round).toBe(1);
        expect(game.starter).toBe((starter + 1) % 3);
        expect(game.turn).toBe(game.starter);
        game.players.forEach(p => expect(p.up.some(Boolean)).toBe(false));
        expect(allCards(game).sort()).toEqual([...DECK].sort());
    });

    it('最後のホールが終わったら、合計の最も少ない人の勝ち（同点は同着）', () => {
        const game = new Game(players(2), { seed: 3, rounds: 3 });
        playOut(game); // 人の席も CPU が打って、最後まで進める
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(3);
        const best = Math.min(...game.totals);
        expect(game.winners).toEqual(game.players.filter(p => game.totals[p.id] === best).map(p => p.id));
        expect(game.totals).toEqual(game.players.map((_, seat) => game.history.reduce((sum, h) => sum + h.points[seat], 0)));
        expect(cmd(game, { type: 'draw' })).toBe(false);
    });

    it('手数の上限（1人 MAX_TURNS 手）に届いたら、そのホールは終わる', () => {
        const game = makeGame(2, 2, 3);
        startPlay(game);
        // 全員、いつも山札を引いて、手札を入れ替えずに捨てるだけ（全部表になる前に上限へ）。伏せた札が残る限り、めくるので、先に表にならないよう位置 0 の表の札と入れ替え続ける
        for (let i = 0; i < MAX_TURNS * 2 + 5 && game.round === 0; i++) {
            const seat = game.turn;
            cmd(game, { type: 'draw' });
            const up = game.players[seat].up.indexOf(true);
            cmd(game, { type: 'swap', pos: up });
        }
        expect(game.round).toBe(1);
        expect(game.history[0].capped).toBe(true);
    });
});

describe('山札', () => {
    it('山札がなくなったら、捨て札の一番上以外を切り直して山札にする', () => {
        const game = makeGame(4, 2);
        startPlay(game);
        game.drawPile = [];
        game.discardPile = ['2S', '3S', '4S', '5S'];
        const cards = allCards(game).length;
        expect(cmd(game, { type: 'draw' })).toBe(true);
        expect(game.discardPile).toEqual(['5S']);
        expect(['2S', '3S', '4S']).toContain(game.held);
        expect(game.drawPile.length).toBe(2);
        expect(allCards(game).length).toBe(cards);
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
    });

    it('山札も切り直す札もないときは、引けない（捨て札は取れる）', () => {
        const game = makeGame(4, 2);
        startPlay(game);
        game.drawPile = [];
        game.discardPile = ['5S'];
        expect(game.drawable()).toBe(false);
        expect(cmd(game, { type: 'draw' })).toBe(false);
        expect(cmd(game, { type: 'take' })).toBe(true);
    });
});

describe('見える情報（ビュー）', () => {
    it('伏せた札は、自分のものも含めて、ビューのどこにも入らない', () => {
        const game = makeGame(5, 3);
        startPlay(game);
        const view = createGameView(game, game.turn);
        const text = JSON.stringify(view);
        game.players.forEach(p => p.grid.forEach((card, pos) => {
            if (!p.up[pos] && !game.discardPile.includes(card)) expect(text.includes(`"${card}"`), `${p.id}:${pos}:${card}`).toBe(false);
        }));
        expect(text).not.toContain('seed');
        expect(view.players[game.turn].grid.filter(Boolean).length).toBe(2);
    });

    it('山札から引いた札は、引いた本人にしか届かない。捨て札から取った札は全員に届く', () => {
        const game = makeGame(5, 3);
        startPlay(game);
        const seat = game.turn;
        const other = (seat + 1) % 3;
        cmd(game, { type: 'draw' });
        const card = game.held;
        const mine = createGameView(game, seat);
        const theirs = createGameView(game, other);
        const spectator = createGameView(game, null);
        expect(mine.held).toBe(card);
        expect(mine.events.at(-1).card).toBe(card);
        [theirs, spectator].forEach(view => {
            expect(view.held).toBe(null);
            expect(view.events.at(-1).card).toBe(null);
            expect(view.holding).toEqual({ seat, source: 'deck', card: null });
            const text = JSON.stringify(view);
            if (!game.players.some(p => p.up.some((flag, pos) => flag && p.grid[pos] === card)) && !game.discardPile.includes(card)) expect(text.includes(`"${card}"`)).toBe(false);
        });
        cmd(game, { type: 'swap', pos: 0 });
        cmd(game, { type: 'take' });
        const taken = game.held;
        expect(createGameView(game, (game.turn + 1) % 3).holding).toEqual({ seat: game.turn, source: 'discard', card: taken });
    });

    it('観戦者には、自分の札も手に持つ札もない', () => {
        const game = makeGame(5, 2);
        const view = createGameView(game, null);
        expect(view.you).toBe(null);
        expect(view.held).toBe(null);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2], [2, 3], [3, 4]])('操作を記録して作り直すと、同じ状態になる（シード %i・%i人）', (seed, count) => {
        const game = new Game(players(count, true), { seed, rounds: 3 });
        playOut(game);
        expect(game.isOver()).toBe(true);
        const saved = game.persist();
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きを同じように進められる', () => {
        const game = new Game(players(3, true), { seed: 9, rounds: 3 });
        for (let i = 0; i < 40; i++) runCpuStep(game, cpuActors(game)[0]);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
        playOut(game);
        playOut(again);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('記録に残すのは、操作の種類と位置だけ', () => {
        const game = makeGame(2, 2);
        cmd(game, { type: 'reveal', pos: 3, extra: 'x'.repeat(50) });
        expect(game.commands.at(-1)).toEqual({ playerId: game.commands.at(-1).playerId, command: { type: 'reveal', pos: 3 } });
    });

    it('記録が正しくないと、再現で例外になる', () => {
        expect(() => Game.replay(players(2), { seed: 1, rounds: 3 }, [{ playerId: 0, command: { type: 'draw' } }])).toThrow();
    });
});

describe('CPU 同士で最後まで遊べる', () => {
    it.each([[1, 2, 3], [2, 3, 6], [3, 4, 9]])('シード %i・%i人・%iホール', (seed, count, rounds) => {
        const game = new Game(players(count, true), { seed, rounds });
        playOut(game);
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(rounds);
        expect(allCards(game).sort()).toEqual([...DECK].sort());
    });
});

describe('ホールの終わりの記録', () => {
    it('全員の点を残す', () => {
        const game = playOut(makeGame(7, 4));
        const line = game.logs.filter(text => text.includes('ホールが終わり')).at(-1);
        const { points } = game.history.at(-1);
        game.players.forEach(p => expect(line).toContain(`${p.name} ${points[p.id]}点`));
    });
});
