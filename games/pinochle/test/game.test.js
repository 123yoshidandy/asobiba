import { describe, it, expect } from 'vitest';
import Game, { DECK, trickWinner, beats, legalCards, availableMelds, meldTable, counterOf, normalizeGoal, sortCards } from '../public/js/game.js';
import { createGameView } from '../public/js/game-view.js';
import { players, makeGame, setup, playCards, snapshot } from './helpers.js';

describe('配り', () => {
    it('48枚（各2枚ずつ）を12枚ずつ配り、1枚めくって切り札を決める。山札は24枚', () => {
        const game = makeGame(3);
        expect(DECK.length).toBe(48);
        expect(game.players.every(p => p.hand.length === 12)).toBe(true);
        expect(game.stock.length).toBe(24);
        expect(game.stock.at(-1)).toBe(game.trumpCard);
        expect([...game.players.flatMap(p => p.hand), ...game.stock.slice(0, -1), game.trumpCard].sort()).toEqual([...DECK].sort());
        expect(game.trump).toBe(game.trumpCard[1]);
        expect(game.turn).toBe(1 - game.dealer);
        expect(() => new Game(players().slice(0, 1))).toThrow();
    });

    it('同じシードなら同じ配り。親は局ごとに替わる', () => {
        expect(snapshot(makeGame(5))).toBe(snapshot(makeGame(5)));
        expect(snapshot(makeGame(5))).not.toBe(snapshot(makeGame(6)));
        const game = makeGame(2);
        const first = game.dealer;
        game.deal();
        expect(game.dealer).toBe(1 - first);
    });

    it('めくった札が9なら、親にディクスの10点', () => {
        for (let seed = 1; seed < 200; seed++) {
            const game = makeGame(seed);
            if (game.trumpCard[0] === '9') {
                expect(game.players[game.dealer].bonus).toBe(10);
                return;
            }
        }
        throw new Error('9の配りが見つからない');
    });
});

describe('トリックと札の強さ', () => {
    it('強さは A > 10 > K > Q > J > 9。切り札は別のスートに勝つ。同じ札は先に出したほうが取る', () => {
        expect(beats('AS', 'TS', 'H')).toBe(true);
        expect(beats('TS', 'KS', 'H')).toBe(true);
        expect(beats('9H', 'AS', 'H')).toBe(true);
        expect(beats('AD', 'JS', 'H')).toBe(false);
        expect(trickWinner([{ seat: 0, card: 'AS' }, { seat: 1, card: 'AS' }], 'H')).toBe(0);
        expect(trickWinner([{ seat: 1, card: 'KS' }, { seat: 0, card: 'AS' }], 'H')).toBe(0);
    });

    it('点札：A=11・10=10・K=4・Q=3・J=2・9=0', () => {
        expect(['AS', 'TS', 'KS', 'QS', 'JS', '9S'].map(counterOf)).toEqual([11, 10, 4, 3, 2, 0]);
    });

    it('山札があるあいだはどの札も出せる。なくなったらマスト・フォローで、勝てるなら勝つ札', () => {
        const trick = [{ seat: 0, card: 'QS' }];
        expect(legalCards(['9S', 'KS', 'AD'], trick, 'H', false).sort()).toEqual(['9S', 'AD', 'KS']);
        expect(legalCards(['9S', 'KS', 'AD'], trick, 'H', true)).toEqual(['KS']);
        expect(legalCards(['9S', 'JS', 'AD'], trick, 'H', true).sort()).toEqual(['9S', 'JS']);
        expect(legalCards(['9H', 'AD', 'TH'], trick, 'H', true).sort()).toEqual(['9H', 'TH']);
        expect(legalCards(['9D', 'AD'], trick, 'H', true).sort()).toEqual(['9D', 'AD']);
    });

    it('出せない札は断り、状態を変えない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['9S', 'KS', 'AD'], ['QS', 'JH']], turn: 1, stock: [] });
        playCards(game, ['QS']);
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'play', card: 'AD' })).toBe(false);
        expect(game.applyCommand(0, { type: 'play', card: 'TS' })).toBe(false);
        expect(game.applyCommand(1, { type: 'play', card: 'JH' })).toBe(false);
        expect(snapshot(game)).toBe(before);
    });
});

describe('役（メルド）', () => {
    const kinds = (hand, declared = [], trump = 'H') => availableMelds(hand, declared, trump).map(m => m.kind);

    it('得点表：マリッジ20・切り札のマリッジ40・ディクス10・ピノクル40・ラン150・ラウンドアバウト240 など', () => {
        const pts = Object.fromEntries(meldTable('H').map(m => [m.kind, m.points]));
        expect(pts).toMatchObject({ run: 150, royal: 40, dix: 10, pinochle: 40, double_pinochle: 300, aces: 100, kings: 80, queens: 60, jacks: 40, roundhouse: 240, marriage_S: 20, double_run: 1500, double_aces: 1000 });
    });

    it('手札で作れる役だけが出る', () => {
        expect(kinds(['KS', 'QS'])).toEqual(['marriage_S']);
        expect(kinds(['KH', 'QH'])).toEqual(['royal']);
        expect(kinds(['QS', 'JD'])).toEqual(['pinochle']);
        expect(kinds(['9H'])).toEqual(['dix']);
        expect(kinds(['AH', 'TH', 'KH', 'QH', 'JH'])).toEqual(['run', 'royal']);
        expect(kinds(['AS', 'AH', 'AC', 'AD'])).toEqual(['aces']);
        expect(kinds(['KS', 'QS', 'KH', 'QH', 'KC', 'QC', 'KD', 'QD'])[0]).toBe('roundhouse');
        expect(kinds(['QS', 'QS', 'JD', 'JD'])).toEqual(['double_pinochle', 'pinochle']);
        expect(kinds(['AS', 'KC'])).toEqual([]);
    });

    it('宣言した役は、もう出せない。ダブルを宣言したら単独は出せない。ディクスは9の数だけ', () => {
        expect(kinds(['KS', 'QS'], ['marriage_S'])).toEqual([]);
        expect(kinds(['QS', 'QS', 'JD', 'JD'], ['double_pinochle'])).toEqual([]);
        expect(kinds(['9H', '9H'], ['dix'])).toEqual(['dix']);
        expect(kinds(['9H', '9H'], ['dix', 'dix'])).toEqual([]);
    });

    it('点の高い順に並ぶ。役に使った札は別の種類の役にも使える', () => {
        const list = availableMelds(['KH', 'QH', 'KS', 'QS', 'AH', 'TH', 'JH'], [], 'H');
        expect(list.map(m => m.kind)).toEqual(['run', 'royal', 'marriage_S']);
        expect(list[0].cards.sort()).toEqual(['AH', 'JH', 'KH', 'QH', 'TH']);
    });

    it('トリックを取った人が、山札があるあいだだけ役を1つ宣言でき、そのあと取った人から引く', () => {
        const g2 = makeGame(1);
        setup(g2, { hands: [['KS', 'QS', 'AD'], ['9S', 'JD', '9C']], turn: 0, stock: ['AS', 'AD', 'JC', 'JC'] });
        playCards(g2, ['AD', '9C']);
        expect(g2.phase).toBe('meld');
        expect(g2.turn).toBe(0);
        expect(g2.meldOptions(0).map(m => m.kind)).toEqual(['marriage_S']);
        expect(g2.applyCommand(1, { type: 'meld', kind: 'marriage_S' })).toBe(false);
        expect(g2.applyCommand(0, { type: 'meld', kind: 'royal' })).toBe(false);
        expect(g2.applyCommand(0, { type: 'meld', kind: 'marriage_S' })).toBe(true);
        expect(g2.players[0].bonus).toBe(20);
        expect(g2.players[0].known.sort()).toEqual(['KS', 'QS']);
        expect(g2.players[0].hand).toContain('AS'); // 取った人が先に引く
        expect(g2.players[1].hand).toContain('AD');
        expect(g2.phase).toBe('play');
        expect(g2.turn).toBe(0);
        expect(g2.stock.length).toBe(2);
    });

    it('役がなければ宣言の場面は飛ばして、そのまま引く。山札がなくなったら宣言できない', () => {
        const game = makeGame(1);
        setup(game, { hands: [['AD', '9S', '9S'], ['9C', '9D', '9D']], turn: 0, stock: ['AS', 'AC'] });
        playCards(game, ['AD', '9C']);
        expect(game.phase).toBe('play');
        expect(game.players[0].hand.length).toBe(3);
        const g2 = makeGame(1);
        setup(g2, { hands: [['KS', 'QS', 'AD'], ['9S', 'JD', '9C']], turn: 0, stock: [] });
        playCards(g2, ['AD', 'JD']);
        expect(g2.phase).toBe('play');
        expect(g2.applyCommand(0, { type: 'meld', kind: 'marriage_S' })).toBe(false);
    });
});

describe('得点と終わり', () => {
    it('最後のトリックの10点、取った札の点札、役の点が配りの得点。1局で終わる設定ならその合計で決まる', () => {
        const game = makeGame(1, { goal: 'h1' });
        setup(game, { hands: [['AS'], ['9S']], turn: 0, stock: [], trickNo: 24 });
        game.players[0].melds = [{ kind: 'x', name: 'x', points: 40, cards: [] }];
        game.players[0].bonus = 40;
        game.players[1].taken = ['KS', 'QS'];
        playCards(game, ['AS', '9S']);
        expect(game.isOver()).toBe(true);
        expect(game.scores).toEqual([11 + 40 + 10, 7]);
        expect(game.winners).toEqual([0]);
    });

    it('同点なら続ける。1000点は、先に着いても配りの終わりで決まる', () => {
        const game = makeGame(1, { goal: 'h1' });
        game.scores = [0, 0];
        setup(game, { hands: [['9S'], ['9D']], turn: 0, stock: [], trickNo: 24 });
        game.players[0].bonus = 0;
        playCards(game, ['9S', '9D']);
        // 先に出した席0が取り、最後のトリックの10点で同点にはならない
        expect(game.isOver()).toBe(true);
        expect(normalizeGoal('x')).toBe('p1000');
        const g = makeGame(2, { goal: 'p1000' });
        g.scores = [995, 0];
        expect(g.goalReached()).toBe(false);
    });
});

describe('ビュー', () => {
    it('自分の手札と見せた札だけ。相手の手札は届かない。めくった札と山札の枚数は届く', () => {
        const game = makeGame(4);
        const view = createGameView(game, 0);
        expect(view.hand.length).toBe(12);
        expect(view.stockCount).toBe(24);
        expect(view.trumpCard).toBe(game.trumpCard);
        expect(view.players[1].count).toBe(12);
        expect(JSON.stringify(view)).not.toContain(JSON.stringify(sortCards(game.players[1].hand, game.trump)));
        expect(view.events.every(e => !e.hands)).toBe(true);
    });
});

describe('記録からの再現', () => {
    it('操作の記録から同じゲームを作り直せる', () => {
        const game = makeGame(9, { goal: 'h1' });
        for (let i = 0; i < 40 && !game.isOver(); i++) {
            const seat = game.actors()[0];
            const cmd = game.phase === 'meld' ? { type: 'meld', kind: game.meldOptions(seat)[0].kind } : { type: 'play', card: game.legalFor(seat)[0] };
            expect(game.applyCommand(seat, cmd), game.lastError).toBe(true);
        }
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });
});

describe('画面に見せる項目と記録', () => {
    it('めくった札が9かどうかを upDix で全員に見せる', () => {
        for (let seed = 1; seed < 200; seed++) {
            const game = makeGame(seed);
            expect(createGameView(game, 0).upDix).toBe(game.trumpCard[0] === '9');
            expect(createGameView(game, null).upDix).toBe(game.upDix);
            if (game.upDix) return;
        }
        throw new Error('9の配りが見つからない');
    });

    it('取ったトリックの札と席を記録に残す。引いた札は残さない', () => {
        const game = makeGame(1);
        setup(game, { trump: 'H', hands: [['AS', '9C'], ['KS', '9D']], turn: 0, stock: ['AD', 'TD'] });
        const before = game.logs.length;
        playCards(game, ['AS', 'KS']);
        expect(game.logs.slice(before)).toEqual(['P1 スペードのA、P2 スペードのK → P1が取った']);
    });
});
