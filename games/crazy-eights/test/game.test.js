import { describe, it, expect } from 'vitest';
import Game, { DECK, MIN_PLAYERS, MAX_PLAYERS, normalizeRounds, pointsOf, handPoints, isPlayable, sortHand } from '../public/js/game.js';
import { createGameView, playableHint, drawnPasses } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, draw, pass, snapshot } from './helpers.js';

const allCards = (game) => [...game.players.flatMap(p => p.hand), ...game.drawPile, ...game.discardPile];
const playOut = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
    return game;
};

describe('配る', () => {
    it.each([[2, 7], [3, 5], [4, 5]])('%i人：%i枚ずつ配り、52枚が1枚も欠けず重ならない', (count, size) => {
        const game = makeGame(7, count);
        game.players.forEach(p => expect(p.hand.length).toBe(size));
        expect(allCards(game).sort()).toEqual([...DECK].sort());
        expect(game.discardPile.length).toBe(1);
    });

    it('場の最初の札は8にならない（8がめくれたら山札の底へ戻す）', () => {
        for (let seed = 1; seed <= 200; seed++) expect(makeGame(seed).top[0]).not.toBe('8');
    });

    it('人数は2〜4人。局数は1か3（知らない値は3）', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect([1, '1', 3, '3', 2, undefined, 'x'].map(normalizeRounds)).toEqual([1, 1, 3, 3, 3, 3, 3]);
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });

    it('手札は、スート・数字の順に並んでいる', () => {
        const game = makeGame(3);
        game.players.forEach(p => expect(p.hand).toEqual(sortHand([...p.hand])));
    });
});

describe('得点', () => {
    it('A は1点、2〜9はその数、10・J・Q・K は10点、8は50点', () => {
        expect(['AS', '2H', '7D', '9C', 'TS', 'JH', 'QD', 'KC', '8S'].map(pointsOf)).toEqual([1, 2, 7, 9, 10, 10, 10, 10, 50]);
        expect(handPoints(['AS', '8H', 'KD'])).toBe(61);
    });
});

describe('出す', () => {
    const base = () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['5H', '9H', '5S', '2C'], ['KD', '3S'], ['QC', '4D']], top: '9D' });
        return game;
    };

    it('同じスートか同じ数字なら出せて、手番が移る', () => {
        const game = base();
        expect(play(game, '9H')).toBe(true); // 同じ数字
        expect(game.top).toBe('9H');
        expect(game.suit).toBe('H');
        expect(game.turn).toBe(1);
        expect(game.players[0].hand).not.toContain('9H');
    });

    it('同じスートでも出せる', () => {
        const game = base();
        game.suit = 'D';
        setup(game, { hands: [['5D', '2C'], ['KD', '3S'], ['QC', '4D']], top: '9D' });
        expect(play(game, '5D')).toBe(true);
    });

    it('出せない札・持っていない札・番でない人は断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        expect(play(game, '2C')).toBe(false);
        expect(game.lastError).toBe('その札は出せません');
        expect(game.applyCommand(0, { type: 'play', card: 'KS', suit: null })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: 'KD', suit: null })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 5, suit: null })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'draw' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('8はいつでも出せて、次のスートを宣言する。宣言のない8は断る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['8C', '2S'], ['KD', '3S', '7H'], ['QC', '4D']], top: '9D' });
        expect(play(game, '8C')).toBe(false);
        expect(game.lastError).toBe('次のスートを選んでください');
        expect(play(game, '8C', 'X')).toBe(false);
        expect(play(game, '8C', 'H')).toBe(true);
        expect(game.top).toBe('8C');
        expect(game.suit).toBe('H');
        // 次の人は、宣言されたスート（ハート）か8だけ出せる。クラブの8の見た目に合わせた KD・3S は出せない
        expect(game.playable(1)).toEqual(['7H']);
        expect(isPlayable('KD', '8C', 'H')).toBe(false);
    });

    it('8に8を重ねてもよい（宣言し直せる）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['8C', '2S'], ['8H', '3S'], ['QC', '4D']], top: '9D' });
        play(game, '8C', 'H');
        expect(play(game, '8H', 'S')).toBe(true);
        expect(game.suit).toBe('S');
    });

    it('8でない札の記録には、宣言のスートを残さない', () => {
        const game = base();
        game.applyCommand(0, { type: 'play', card: '9H', suit: 'S' });
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: '9H', suit: null });
    });
});

describe('引く・パス', () => {
    it('出せる札があっても、山札から引ける。引いたあとも、手番は続く', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D', drawPile: ['3S'] });
        expect(draw(game)).toBe(true);
        expect(game.players[0].hand).toContain('3S');
        expect(game.turn).toBe(0); // 引いた札は出せないが、9H が出せる
        expect(game.drew).toBe(true);
        expect(game.lacks[0]).toEqual([]); // 出せる札があるのに引いたので、持っていないスートは言えない
    });

    it('出せる札があるのに引いたあとは、手札のどの札も出せる。引いた札が出せなくてもよい', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D', drawPile: ['3S'] });
        draw(game);
        expect(play(game, '9H')).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.drew).toBe(false);
    });

    it('出せる札があるのに引いたあと、出さずにパスできる。引くのは1番に1回だけ', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D', drawPile: ['3S', '4S'] });
        draw(game);
        const before = snapshot(game);
        expect(draw(game)).toBe(false);
        expect(game.lastError).toBe('山札から引くのは、1回だけです');
        expect(snapshot(game)).toBe(before);
        expect(pass(game)).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.players[0].hand).toEqual(expect.arrayContaining(['9H', '2C', '4S']));
    });

    it('8だけが出せるときに引いて温存できる。引いた札が出せればそれも出せる', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['8S', '2C', '3C'], ['KD'], ['QC']], top: '9D', drawPile: ['4D'] });
        expect(draw(game)).toBe(true);
        expect(game.playable(0).sort()).toEqual(['4D', '8S']);
        expect(play(game, '4D')).toBe(true);
        expect(game.players[0].hand).toContain('8S');
    });

    it('出せる札があるときに引いて、山札も切り直す札もないなら、引けない', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D', drawPile: [] });
        const before = snapshot(game);
        expect(draw(game)).toBe(false);
        expect(game.lastError).toBe('山札がありません');
        expect(snapshot(game)).toBe(before);
    });

    it('出せる札がなければ1枚引く。出せない札なら、手番が移る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: ['3C'] });
        expect(draw(game)).toBe(true);
        expect(game.players[0].hand).toContain('3C');
        expect(game.turn).toBe(1);
        expect(game.drew).toBe(false);
        expect(game.lacks[0]).toEqual(['D']); // 場のスートの札を持っていなかった
    });

    it('引いた札が出せるなら、手番は続く。出してもよく、パスしてもよい。引くのは1回だけ', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: ['3H', '4D'] });
        expect(draw(game)).toBe(true); // 4D を引く（山札の一番上）
        expect(game.turn).toBe(0);
        expect(game.drew).toBe(true);
        expect(draw(game)).toBe(false);
        expect(game.lastError).toBe('山札から引くのは、1回だけです');
        expect(pass(game)).toBe(true);
        expect(game.turn).toBe(1);
        expect(game.lacks[0]).toEqual([]); // 出せる札を持ったままなので、持っていないスートは言えない
    });

    it('引いた札を出すと、番が移る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: ['3H', '4D'] });
        draw(game);
        expect(play(game, '4D')).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('引いていないときのパスは断る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D' });
        expect(pass(game)).toBe(false);
        expect(game.lastError).toBe('山札から引いてからでないと、パスできません');
    });

    it('山札がなくなったら、場の一番上以外を切り直して山札にする', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: [], discards: ['AH', '3D', '5S'] });
        expect(draw(game)).toBe(true);
        expect(game.top).toBe('9D');
        expect(game.discardPile).toEqual(['9D']);
        expect(game.drawPile.length).toBe(2);
        expect(game.players[0].hand.length).toBe(3);
        expect([...game.players[0].hand, ...game.drawPile].sort()).toEqual(['2S', '6C', 'AH', '3D', '5S'].sort());
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
    });

    it('山札も切り直す札もないときは、引けない', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: [] });
        expect(game.drawable()).toBe(false);
        expect(draw(game)).toBe(false);
        expect(game.lastError).toBe('山札がありません');
    });
});

describe('局の終わり', () => {
    it('手札を最初になくした人が、その局の勝ち。ほかの人は、残った札の点を受ける', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H'], ['KD', '8S'], ['QC', '4D', 'AS']], top: '9D' });
        expect(play(game, '9H')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.history).toEqual([{ winner: 0, blocked: false, points: [0, 60, 15] }]);
        expect(game.totals).toEqual([0, 60, 15]);
        expect(game.winners).toEqual([0]);
        expect(game.turn).toBe(null);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(false);
    });

    it('8で上がってもよい', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['8S'], ['KD']], top: '9D' });
        expect(play(game, '8S', 'H')).toBe(true);
        expect(game.winners).toEqual([0]);
    });

    it('3局戦：局が終わると新しく配り、1つ隣の席から始める。3局の合計が最も少ない人が勝ち', () => {
        const game = makeGame(5, 3, 3);
        const first = game.turn;
        setup(game, { hands: [['9H'], ['KD'], ['QC']], top: '9D', turn: first });
        game.players[first].hand = ['9H'];
        expect(play(game, '9H')).toBe(true);
        expect(game.phase).toBe('play');
        expect(game.round).toBe(1);
        expect(game.history.length).toBe(1);
        game.players.forEach(p => expect(p.hand.length).toBe(5));
        expect(game.turn).toBe((game.first + 1) % 3);
        expect(game.events.filter(e => e.type === 'deal').length).toBe(2);
        playOut(game);
        expect(game.isOver()).toBe(true);
        expect(game.history.length).toBe(3);
        const best = Math.min(...game.totals);
        expect(game.winners).toEqual(game.players.filter(p => game.totals[p.id] === best).map(p => p.id));
        expect(game.totals).toEqual(game.players.map((_, seat) => game.history.reduce((s, h) => s + h.points[seat], 0)));
    });

    it('合計が同じなら同着', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['2S', '3S'], ['2D', '3D']], top: '9H', drawPile: [] });
        game.settle(); // だれも出せず、引けない
        expect(game.isOver()).toBe(true);
        expect(game.winners).toEqual([0, 1]);
    });

    it('だれも出せなくなったら局は終わり。手札の点が最も少ない人を、その局の勝ちとする', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', 'KS'], ['3D'], ['2C', 'QS']], top: '9H', drawPile: [] });
        game.settle();
        expect(game.isOver()).toBe(true);
        expect(game.history[0].blocked).toBe(true);
        expect(game.history[0].winner).toBe(null);
        expect(game.history[0].points).toEqual([12, 3, 12]);
        expect(game.winners).toEqual([1]);
        expect(game.events.filter(e => e.type === 'skip').length).toBe(3);
    });

    it('出せる人がいれば、出せない人だけ飛ばす（山札も切り直す札もないとき）', () => {
        const game = makeGame(1, 3, 3);
        setup(game, { hands: [['2S', 'KS'], ['3D'], ['2H', 'QH']], top: '9H', drawPile: [], turn: 0 });
        game.settle();
        expect(game.turn).toBe(2);
        expect(game.events.filter(e => e.type === 'skip').map(e => e.seat)).toEqual([0, 1]);
    });
});

describe('ビュー', () => {
    it('自分の手札だけが入り、ほかの人の手札・山札の中身・シードは入らない', () => {
        const game = makeGame(4, 3);
        const view = createGameView(game, 1);
        const text = JSON.stringify(view);
        expect(view.hand).toEqual(game.players[1].hand);
        expect(view.drawCount).toBe(game.drawPile.length);
        expect(text).not.toContain('seed');
        expect(text).not.toContain('"hands"');
        const open = new Set([...game.players[1].hand, ...game.discardPile]);
        [...game.players[0].hand, ...game.players[2].hand, ...game.drawPile].filter(c => !open.has(c)).forEach(c => expect(text.includes(`"${c}"`)).toBe(false));
    });

    it('引いた札は、引いた本人にだけ届く。観戦者に手札はない', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: ['3H'] });
        draw(game);
        const own = createGameView(game, 0).events.findLast(e => e.type === 'draw');
        const other = createGameView(game, 1).events.findLast(e => e.type === 'draw');
        expect(own.card).toBe('3H');
        expect(other.card).toBe(null);
        expect(JSON.stringify(createGameView(game, 1))).not.toContain('3H');
        expect(createGameView(game, null).hand).toEqual([]);
    });

    it('出せる札は、自分の番にだけ入る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D' });
        expect(createGameView(game, 0).playable).toEqual(['9H']);
        expect(createGameView(game, 1).playable).toEqual([]);
    });
});

describe('記録からの再現', () => {
    it.each([[1, 2, 1], [2, 3, 3], [3, 4, 3], [4, 4, 1]])('操作の記録から、同じゲームを作り直せる（シード %i・%i人・%i局）', (seed, count, rounds) => {
        const game = makeGame(seed, count, rounds);
        playOut(game);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現でき、続きも同じになる', () => {
        const game = makeGame(9, 3, 3);
        for (let i = 0; i < 25; i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
        const copy = Game.replay(game.persist().players, game.persist().options, game.persist().commands);
        expect(snapshot(copy)).toBe(snapshot(game));
        playOut(game);
        playOut(copy);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('出せる札がないときだけ引いた以前の記録も、同じように再現できる', () => {
        const game = makeGame(11, 3, 3);
        playOut(game);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        // 以前の記録には、出せる札があるときの draw がない（CPU は、出せる札がなければ引く）
        expect(saved.commands.some(c => c.command.type === 'draw')).toBe(true);
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('出せる札があるのに引いた操作を含む記録も、再現できる', () => {
        const game = makeGame(12, 3, 1);
        let used = false;
        for (let i = 0; i < 400 && !game.isOver(); i++) {
            const seat = game.turn;
            if (!used && !game.drew && game.playable(seat).length > 0 && game.applyCommand(seat, { type: 'draw' })) { used = true; continue; }
            if (!runCpuStep(game, seat)) break;
        }
        expect(used).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const copy = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(copy)).toBe(snapshot(game));
    });

    it('通らない操作を含む記録は、再現で例外にする', () => {
        const game = makeGame(1, 3, 1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'pass' } }])).toThrow();
    });

    it('全員が CPU でも、いつも最後まで進み、全員の合計の点が決まる', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed, 2 + (seed % 3), seed % 2 ? 3 : 1);
            playOut(game);
            expect(game.isOver(), `シード ${seed}`).toBe(true);
            expect(game.winners.length).toBeGreaterThan(0);
        }
    });
});

describe('画面の知らせ', () => {
    it('出せない札を押したときは、場のスートと数字を言う', () => {
        expect(playableHint('7H', 'H')).toBe('出せるのは、ハートか7か8です');
        expect(playableHint('TS', 'S')).toBe('出せるのは、スペードか10か8です');
        expect(playableHint('8C', 'D')).toBe('出せるのは、ダイヤか8です');
    });

    it('引いても出せる札がないときだけ、番が移る知らせを出す', () => {
        const drawn = (hand) => ({ type: 'draw', hand, state: { top: '7H', suit: 'H' } });
        expect(drawnPasses(drawn(['2S', '3C']))).toBe(true);
        expect(drawnPasses(drawn(['2S', '7C']))).toBe(false);
        expect(drawnPasses(drawn(['2S', '8C']))).toBe(false);
    });
});
