import { describe, it, expect } from 'vitest';
import Game, {
    DECK, MIN_PLAYERS, MAX_PLAYERS, deckFor, normalizeRounds, normalizeDeckSize, normalizeHandSize, normalizeSkipRank,
    pointsOf, handPoints, isPlayable, sortHand
} from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { runCpuStep, cpuActors } from '../public/js/cpu-player.js';
import { players, makeGame, setup, play, draw, pass, catchMau, snapshot } from './helpers.js';

const allCards = (game) => [...game.players.flatMap(p => p.hand), ...game.drawPile, ...game.discardPile];
const playOut = (game) => {
    for (let i = 0; i < 20000 && !game.isOver(); i++) runCpuStep(game, cpuActors(game)[0] ?? game.turn);
    return game;
};

describe('配る', () => {
    it.each([[2, 5], [3, 5], [4, 5]])('32枚：%i人に%i枚ずつ配り、32枚が1枚も欠けず重ならない', (count, size) => {
        const game = makeGame(7, count);
        game.players.forEach(p => expect(p.hand.length).toBe(size));
        expect(allCards(game).sort()).toEqual(deckFor(32).sort());
        expect(deckFor(32).length).toBe(32);
        expect(game.discardPile.length).toBe(1);
    });

    it('52枚・7枚も選べる', () => {
        const game = makeGame(7, 3, 3, { deckSize: 52, handSize: 7 });
        game.players.forEach(p => expect(p.hand.length).toBe(7));
        expect(allCards(game).sort()).toEqual([...DECK].sort());
    });

    it('場の最初の札は、J・7・休み札にならない（めくれたら山札の底へ戻す）', () => {
        for (let seed = 1; seed <= 200; seed++) {
            expect('J78').not.toContain(makeGame(seed).top[0]);
            expect('J7A').not.toContain(makeGame(seed, 3, 1, { skipRank: 'A' }).top[0]);
        }
    });

    it('人数は2〜4人。設定の知らない値は読み替える', () => {
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
        expect([1, '1', 3, '3', 2, undefined, 'x'].map(normalizeRounds)).toEqual([1, 1, 3, 3, 3, 3, 3]);
        expect([52, '52', 32, 'x', undefined].map(normalizeDeckSize)).toEqual([52, 52, 32, 32, 32]);
        expect([7, '7', 5, 6, undefined].map(normalizeHandSize)).toEqual([7, 7, 5, 5, 5]);
        expect(['A', '8', 'K', undefined].map(normalizeSkipRank)).toEqual(['A', '8', '8', '8']);
        expect(makeGame(1, 3, 1).options).toMatchObject({ rounds: 1, deckSize: 32, handSize: 5, skipRank: '8' });
    });

    it('同じシードなら同じ配り方になる', () => {
        expect(snapshot(makeGame(11))).toBe(snapshot(makeGame(11)));
        expect(snapshot(makeGame(11))).not.toBe(snapshot(makeGame(12)));
    });

    it('手札は、スート・数字の順に並んでいる', () => {
        const game = makeGame(3, 4, 3, { deckSize: 52 });
        game.players.forEach(p => expect(p.hand).toEqual(sortHand([...p.hand])));
    });
});

describe('得点', () => {
    it('Aは11点、Jは20点、10・Q・Kは10点、ほかはその数', () => {
        expect(['AS', '2H', '7D', '9C', 'TS', 'JH', 'QD', 'KC', '8S'].map(pointsOf)).toEqual([11, 2, 7, 9, 10, 20, 10, 10, 8]);
        expect(handPoints(['AS', 'JH', 'KD'])).toBe(41);
    });
});

describe('出す', () => {
    const base = () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['QH', '9H', 'QS', '7C'], ['KD', '9S'], ['QC', '8D']], top: '9D' });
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
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['KD', '7C'], ['KS', '9S'], ['QC', '8D']], top: '9D' });
        expect(play(game, 'KD')).toBe(true);
    });

    it('出せない札・持っていない札・番でない人は断り、状態を変えない', () => {
        const game = base();
        const before = snapshot(game);
        expect(play(game, '7C')).toBe(false);
        expect(game.lastError).toBe('その札は出せません');
        expect(game.applyCommand(0, { type: 'play', card: 'KS', suit: null })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: 'KD', suit: null })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 5, suit: null })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(9, { type: 'draw' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });

    it('Jはいつでも出せて、次のスートを宣言する。宣言のないJは断る', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['JC', 'QS'], ['KD', '9S', 'KH'], ['QC', '8D']], top: '9D' });
        expect(play(game, 'JC')).toBe(false);
        expect(game.lastError).toBe('次のスートを選んでください');
        expect(play(game, 'JC', 'X')).toBe(false);
        expect(play(game, 'JC', 'H')).toBe(true);
        expect(game.top).toBe('JC');
        expect(game.suit).toBe('H');
        // 次の人は、宣言されたスート（ハート）かJだけ出せる。Jの数字には合わせられない
        expect(game.playable(1)).toEqual(['KH']);
        expect(isPlayable('KD', 'JC', 'H')).toBe(false);
    });

    it('JにJを重ねてもよい（宣言し直せる）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['JC', 'QS'], ['JH', '9S'], ['QC', '8D']], top: '9D' });
        play(game, 'JC', 'H');
        expect(play(game, 'JH', 'S')).toBe(true);
        expect(game.suit).toBe('S');
    });

    it('Jでない札の記録には、宣言のスートを残さない。マウは手札が1枚になるときだけ残す', () => {
        const game = base();
        game.applyCommand(0, { type: 'play', card: '9H', suit: 'S', mau: true });
        expect(game.commands.at(-1).command).toEqual({ type: 'play', card: '9H', suit: null, mau: false });
    });
});

describe('7（罰）', () => {
    const three = (extra = {}) => {
        const game = makeGame(1, 3, 1);
        setup(game, {
            hands: [['7S', '9H', 'KC'], ['7D', 'KD', '3S'], ['QC', '4D', 'AS']], top: '9S',
            drawPile: ['2H', '3H', '4H', '5H', '6H', '2C'], ...extra
        });
        return game;
    };

    it('7を出すと、次の人は7を返すか、重なった枚数を引くしかない', () => {
        const game = three();
        expect(play(game, '7S')).toBe(true);
        expect(game.pending).toBe(2);
        expect(game.turn).toBe(1);
        expect(game.playable(1)).toEqual(['7D']);
        const before = snapshot(game);
        expect(play(game, 'KD')).toBe(false);
        expect(game.lastError).toBe('7が重なっているので、7を出すか、山札から引きます');
        expect(snapshot(game)).toBe(before);
    });

    it('引くと、重なった枚数を引いて、番が移る（罰は消える）', () => {
        const game = three();
        play(game, '7S');
        expect(draw(game)).toBe(true); // 7を持っていても、引いてよい
        expect(game.players[1].hand.length).toBe(5);
        expect(game.pending).toBe(0);
        expect(game.turn).toBe(2);
        expect(game.drew).toBe(false);
        expect(game.events.findLast(e => e.type === 'draw')).toMatchObject({ seat: 1, penalty: true, cards: ['2C', '6H'] });
        // 罰を引いたあとの場の7には、ふつうに合わせられる（スペードのA）
        expect(game.playable(2)).toEqual(['AS']);
    });

    it('7を重ねると、4枚・6枚と増える。返せなくなった人がまとめて引く', () => {
        const game = three();
        play(game, '7S');
        expect(play(game, '7D')).toBe(true);
        expect(game.pending).toBe(4);
        expect(game.turn).toBe(2);
        expect(game.playable(2)).toEqual([]);
        expect(draw(game)).toBe(true);
        expect(game.players[2].hand.length).toBe(7);
        expect(game.pending).toBe(0);
        expect(game.turn).toBe(0);
    });

    it('Jも出せない（7が重なっているとき）', () => {
        const game = three({ hands: [['7S', '9H'], ['JD', '7D'], ['QC', '4D']] });
        play(game, '7S');
        expect(game.playable(1)).toEqual(['7D']);
        expect(play(game, 'JD', 'H')).toBe(false);
    });

    it('7を持っていないなら、引く。罰を引く札が足りなければ、引ける分だけ（切り直しも使う）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['7S', '9H'], ['KD', '3S'], ['QC', '4D']], top: '9S', drawPile: ['2H'], discards: ['AD', 'AH'] });
        play(game, '7S');
        expect(draw(game)).toBe(true);
        expect(game.players[1].hand.length).toBe(4);
        expect(game.events.some(e => e.type === 'reshuffle')).toBe(true);
    });

    it('引く札がなく、7も返せないなら、罰はなくなって次の人へ', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', 'KC'], ['KD', '3S'], ['QS', '4D']], top: '7S', pending: 2, turn: 1, drawPile: [] });
        game.settle();
        expect(game.pending).toBe(0);
        expect(game.turn).toBe(2);
        expect(game.events.filter(e => e.type === 'skip').map(e => e.seat)).toEqual([1]);
    });

    it('7で上がってもよい（罰は残らない）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['7S'], ['KD', '3S'], ['QC']], top: '9S' });
        expect(play(game, '7S')).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.pending).toBe(0);
    });

    it('7を出したことは、ビューに罰の枚数として届く', () => {
        const game = three();
        play(game, '7S');
        expect(createGameView(game, 1).pending).toBe(2);
        expect(createGameView(game, 1).playable).toEqual(['7D']);
    });
});

describe('休み札', () => {
    it('8を出すと、次の人は1回休み（2人のときは、もう一度自分の番）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['8S', '2S'], ['KD', '3S'], ['QC', '4D']], top: '9S' });
        expect(play(game, '8S')).toBe(true);
        expect(game.turn).toBe(2);
        expect(game.events.findLast(e => e.type === 'rest').seat).toBe(1);
        const two = makeGame(1, 2, 1);
        setup(two, { hands: [['8S', '2S'], ['KD', '3S']], top: '9S' });
        expect(play(two, '8S')).toBe(true);
        expect(two.turn).toBe(0);
    });

    it('休み札をAにすると、8はふつうの札、Aが休み札になる', () => {
        const game = makeGame(1, 3, 1, { skipRank: 'A' });
        setup(game, { hands: [['8S', 'AD', '2S'], ['KD', '3S'], ['QC', '4D']], top: '8D' });
        expect(play(game, '8S')).toBe(true);
        expect(game.turn).toBe(1);
        const other = makeGame(1, 3, 1, { skipRank: 'A' });
        setup(other, { hands: [['AS', '2S'], ['KD', '3S'], ['QC', '4D']], top: 'KS' });
        expect(play(other, 'AS')).toBe(true);
        expect(other.turn).toBe(2);
    });

    it('休み札で上がったときは、休みにならず、そのまま局が終わる', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['8S'], ['KD', '3S'], ['QC']], top: '9S' });
        expect(play(game, '8S')).toBe(true);
        expect(game.winners).toEqual([0]);
        expect(game.events.some(e => e.type === 'rest')).toBe(false);
    });
});

describe('引く・パス', () => {
    it('出せる札があるときは、引けない', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2C'], ['KD'], ['QC']], top: '9D' });
        const before = snapshot(game);
        expect(draw(game)).toBe(false);
        expect(game.lastError).toBe('出せる札があるときは、山札から引けません');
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
        expect(game.lastError).toBe('出せる札があるときは、パスできません');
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

describe('マウ', () => {
    const base = (extra = {}) => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2H'], ['KH', '3S'], ['QC', '4D']], top: '9D', drawPile: ['5C', '6C', '7C', '8C'], ...extra });
        return game;
    };

    it('手札が1枚になる札を、マウと言って出したら、指摘されない', () => {
        const game = base();
        expect(play(game, '9H', null, true)).toBe(true);
        expect(game.called[0]).toBe(true);
        expect(game.mauMissed).toBe(null);
        expect(createGameView(game, 1).catchable).toBe(false);
        expect(createGameView(game, 1).players[0].called).toBe(true);
        expect(catchMau(game)).toBe(false);
        expect(game.lastError).toBe('指摘できる人がいません');
        expect(game.commands[0].command.mau).toBe(true);
    });

    it('言い忘れたら、次の人が指摘できて、言い忘れた人は2枚引く。番は続く', () => {
        const game = base();
        expect(play(game, '9H')).toBe(true);
        expect(game.mauMissed).toBe(0);
        expect(createGameView(game, 1).catchable).toBe(true);
        expect(createGameView(game, 2).catchable).toBe(false); // 番でない人は指摘できない
        expect(catchMau(game)).toBe(true);
        expect(game.players[0].hand.length).toBe(3);
        expect(game.mauMissed).toBe(null);
        expect(game.turn).toBe(1);
        expect(game.events.findLast(e => e.type === 'catch')).toMatchObject({ seat: 1, target: 0, cards: ['8C', '7C'] });
        expect(catchMau(game)).toBe(false); // 続けて指摘はできない
        expect(play(game, 'KH')).toBe(true);
    });

    it('次の人が出すか引くかしたあとは、もう指摘できない', () => {
        const game = base({ hands: [['9H', '2H'], ['KH', '3S', '5S'], ['QC', '4D']] });
        play(game, '9H');
        expect(play(game, 'KH')).toBe(true);
        expect(game.mauMissed).toBe(null);
        expect(catchMau(game)).toBe(false);
        const other = base({ hands: [['9H', '2H'], ['2S', '3S'], ['QC', '4D']] });
        play(other, '9H');
        expect(draw(other)).toBe(true);
        expect(other.mauMissed).toBe(null);
    });

    it('指摘されるのは、手札が1枚になったときだけ（3枚以上のときの mau は記録しない）', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2H', '4H'], ['KH', '3S'], ['QC', '4D']], top: '9D' });
        play(game, '9H', null, true);
        expect(game.mauMissed).toBe(null);
        expect(game.called[0]).toBe(false);
        expect(game.commands[0].command.mau).toBe(false);
    });

    it('2人で、休み札を出して自分の番に戻ったときは、自分の言い忘れを指摘されない', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['8S', '2S'], ['KD', '3S']], top: '9S' });
        play(game, '8S');
        expect(game.turn).toBe(0);
        expect(game.mauMissed).toBe(null);
    });

    it('指摘で引いたら、マウの宣言はなくなる', () => {
        const game = base();
        play(game, '9H');
        catchMau(game);
        expect(game.called[0]).toBe(false);
    });
});

describe('局の終わり', () => {
    it('手札を最初になくした人が、その局の勝ち。ほかの人は、残った札の点を受ける', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H'], ['KD', '8S'], ['QC', '4D', 'AS']], top: '9D' });
        expect(play(game, '9H')).toBe(true);
        expect(game.isOver()).toBe(true);
        expect(game.history).toEqual([{ winner: 0, blocked: false, points: [0, 18, 25] }]);
        expect(game.totals).toEqual([0, 18, 25]);
        expect(game.winners).toEqual([0]);
        expect(game.turn).toBe(null);
        expect(game.actors()).toEqual([]);
        expect(game.applyCommand(1, { type: 'draw' })).toBe(false);
    });

    it('Jで上がってもよい', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['JS'], ['KD']], top: '9D' });
        expect(play(game, 'JS', 'H')).toBe(true);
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

    it('引いた札は、引いた本人にだけ届く（罰で引く札も）。観戦者に手札はない', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['2S', '6C'], ['KD'], ['QC']], top: '9D', drawPile: ['3H'] });
        draw(game);
        const own = createGameView(game, 0).events.findLast(e => e.type === 'draw');
        const other = createGameView(game, 1).events.findLast(e => e.type === 'draw');
        expect(own.cards).toEqual(['3H']);
        expect(other.cards).toEqual([null]);
        expect(JSON.stringify(createGameView(game, 1))).not.toContain('3H');
        expect(createGameView(game, null).hand).toEqual([]);
        const penalty = makeGame(1, 3, 1);
        setup(penalty, { hands: [['7S', '9H'], ['KD', '3S'], ['QC', '4D']], top: '9S', drawPile: ['2H', '3H', '4H'] });
        play(penalty, '7S');
        draw(penalty);
        expect(createGameView(penalty, 1).events.findLast(e => e.type === 'draw').cards).toEqual(['4H', '3H']);
        expect(createGameView(penalty, 2).events.findLast(e => e.type === 'draw').cards).toEqual([null, null]);
    });

    it('マウの指摘で引く札は、引く人にだけ届く', () => {
        const game = makeGame(1, 3, 1);
        setup(game, { hands: [['9H', '2H'], ['KH', '3S'], ['QC', '4D']], top: '9D', drawPile: ['5C', '6C', '7C'] });
        play(game, '9H');
        catchMau(game);
        expect(createGameView(game, 0).events.findLast(e => e.type === 'catch').cards).toEqual(['7C', '6C']);
        expect(createGameView(game, 1).events.findLast(e => e.type === 'catch').cards).toEqual([null, null]);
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

    it('52枚・7枚・休み札A でも、記録から再現できる', () => {
        const game = makeGame(6, 4, 3, { deckSize: 52, handSize: 7, skipRank: 'A' });
        playOut(game);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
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

    it('通らない操作を含む記録は、再現で例外にする', () => {
        const game = makeGame(1, 3, 1);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'pass' } }])).toThrow();
    });

    it('全員が CPU でも、いつも最後まで進み、全員の合計の点が決まる（札・配る枚数・休み札の組み合わせ）', () => {
        for (let seed = 1; seed <= 40; seed++) {
            const game = makeGame(seed, 2 + (seed % 3), seed % 2 ? 3 : 1, {
                deckSize: seed % 4 < 2 ? 32 : 52, handSize: seed % 3 === 0 ? 7 : 5, skipRank: seed % 5 < 2 ? 'A' : '8'
            });
            playOut(game);
            expect(game.isOver(), `シード ${seed}`).toBe(true);
            expect(game.winners.length).toBeGreaterThan(0);
        }
    });
});

describe('指摘で山札が尽きる', () => {
    it('手番の人に打てる手がなければ、次へ進む', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['8S'], ['9H']], top: 'KC', drawPile: ['8D', '9D'], turn: 1 });
        game.mauMissed = 0;
        expect(catchMau(game)).toBe(true);
        expect(game.drawable()).toBe(false);
        expect(game.isOver() || game.playable(game.turn).length > 0).toBe(true);
    });

    it('手があれば、手番は変わらない', () => {
        const game = makeGame(1, 2, 1);
        setup(game, { hands: [['8S'], ['9C']], top: 'KC', drawPile: ['8D', '9D'], turn: 1 });
        game.mauMissed = 0;
        expect(catchMau(game)).toBe(true);
        expect(game.turn).toBe(1);
    });

    it('seed 29・4人・32枚・7枚配りの対局が、止まらずに進む', () => {
        const game = new Game(players(4), { seed: 29, deckSize: 32, handSize: 7, rounds: 1 });
        let r = 29;
        for (let i = 0; i < 2000 && !game.isOver(); i++) {
            const seat = game.turn;
            const cards = game.playable(seat);
            r = (r * 1103515245 + 12345) % 2147483648;
            let command;
            if (game.catchable(seat)) command = { type: 'catch' };
            else if (cards.length) command = { type: 'play', card: cards[(r >> 16) % cards.length], suit: ['S', 'H', 'C', 'D'][(r >> 20) % 4], mau: false };
            else if (game.drew) command = { type: 'pass' };
            else command = { type: 'draw' };
            expect(game.applyCommand(seat, command), game.lastError).toBe(true);
        }
    });
});
