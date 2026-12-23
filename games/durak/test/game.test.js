import { describe, it, expect } from 'vitest';
import Game, { DECK, beats, power, transferBlock, MIN_PLAYERS, MAX_PLAYERS } from '../public/js/game.js';
import { createGameView, placeText, roundText, defendTap } from '../public/js/game-view.js';
import { runCpuStep, cpuActors, PROFILES } from '../public/js/cpu-player.js';
import { players, makeGame, setup, at, attack, defend, take, done, transfer, HANDS, snapshot } from './helpers.js';

describe('配る', () => {
    it.each([2, 3, 4])('%i人：36枚から6枚ずつ。残りは山札で、底の1枚が切り札', (count) => {
        const game = makeGame(3, count);
        expect(DECK).toHaveLength(36);
        game.players.forEach(p => expect(p.hand).toHaveLength(6));
        expect(game.stock).toHaveLength(36 - 6 * count);
        const all = [...game.players.flatMap(p => p.hand), ...game.stock];
        expect(new Set(all).size).toBe(36);
        expect(game.trumpCard).toBe(game.stock[0]);
        expect(game.trump).toBe(game.trumpCard[1]);
    });

    it('最初に攻めるのは、いちばん弱い切り札を持っている人。守るのは、その次の席', () => {
        for (let seed = 1; seed <= 30; seed++) {
            const game = makeGame(seed, 4);
            const trumps = game.players.map(p => p.hand.filter(c => c[1] === game.trump).map(c => power(c, game.trump)));
            const lowest = trumps.map(list => (list.length ? Math.min(...list) : Infinity));
            if (Math.min(...lowest) !== Infinity) expect(game.attacker).toBe(lowest.indexOf(Math.min(...lowest)));
            expect(game.defender).toBe((game.attacker + 1) % 4);
            expect(game.phase).toBe('attack');
            expect(game.cap).toBe(6);
        }
    });

    it('同じシードなら同じ配り。人数は2〜4人', () => {
        expect(snapshot(makeGame(5, 3))).toBe(snapshot(makeGame(5, 3)));
        expect(snapshot(makeGame(5, 3))).not.toBe(snapshot(makeGame(6, 3)));
        expect(MIN_PLAYERS).toBe(2);
        expect(MAX_PLAYERS).toBe(4);
        expect(() => new Game(players(1))).toThrow();
        expect(() => new Game(players(5))).toThrow();
    });

    it('手札は、切り札が右（同じスートは数字の順）', () => {
        const game = makeGame(9, 3);
        game.players.forEach(p => {
            const flags = p.hand.map(c => c[1] === game.trump);
            expect(flags).toEqual([...flags].sort((a, b) => a - b));
        });
    });
});

describe('札の強さ', () => {
    it('同じスートは強い札だけが受けられる。切り札は、切り札でない札を受けられる', () => {
        expect(beats('9H', '7H', 'S')).toBe(true);
        expect(beats('7H', '9H', 'S')).toBe(false);
        expect(beats('7H', '7H', 'S')).toBe(false);
        expect(beats('AD', '7H', 'S')).toBe(false);
        expect(beats('6S', 'AH', 'S')).toBe(true);
        expect(beats('6S', '7S', 'S')).toBe(false);
        expect(beats('8S', '7S', 'S')).toBe(true);
        expect(beats('AH', '6S', 'S')).toBe(false);
    });
});

describe('攻める', () => {
    const start = () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS });
        return game;
    };

    it('1枚、または同じ数字の札を何枚か出す。守る番になる', () => {
        const game = start();
        expect(attack(game, '7H', '7D')).toBe(true);
        expect(game.table).toEqual([{ attack: '7H', defense: null }, { attack: '7D', defense: null }]);
        expect(game.phase).toBe('defend');
        expect(game.players[0].hand).toHaveLength(4);
        expect(game.actors()).toEqual([1]);
    });

    it('最初は、違う数字の札を一緒には出せない。攻める人以外・守る番のときも出せない', () => {
        const game = start();
        const before = snapshot(game);
        expect(game.applyCommand(0, { type: 'attack', indices: [at(game, 0, '7H'), at(game, 0, 'TC')] })).toBe(false);
        expect(game.applyCommand(1, { type: 'attack', indices: [0] })).toBe(false);
        expect(game.applyCommand(0, { type: 'attack', indices: [] })).toBe(false);
        expect(game.applyCommand(0, { type: 'attack', indices: [0, 0] })).toBe(false);
        expect(game.applyCommand(0, { type: 'attack', indices: [99] })).toBe(false);
        expect(game.applyCommand(0, { type: 'proxy' })).toBe(false);
        expect(game.applyCommand(0, null)).toBe(false);
        expect(game.applyCommand(7, { type: 'take' })).toBe(false);
        expect(snapshot(game)).toBe(before);
        attack(game, '7H');
        expect(game.applyCommand(0, { type: 'attack', indices: [0] })).toBe(false); // 守る番
        expect(game.lastError).toBeTruthy();
    });

    it('出せる枚数は、守る人の手札の枚数まで', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H', '7D', '7C', '7S', '8H', '8D'], ['9H', 'JD'], ['8C', '9D', 'TD', 'JH', 'QH', 'KH']] });
        expect(game.cap).toBe(2);
        expect(attack(game, '7H', '7D', '7C')).toBe(false);
        expect(attack(game, '7H', '7D')).toBe(true);
    });
});

describe('守る・足す', () => {
    const start = () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS });
        attack(game, '7H');
        return game;
    };

    it('同じスートの強い札で受けられる。弱い札・ほかのスートの札は受けられない', () => {
        const game = start();
        const before = snapshot(game);
        expect(defend(game, 0, '6H')).toBe(false);
        expect(defend(game, 0, 'JD')).toBe(false);
        expect(defend(game, 5, '9H')).toBe(false);
        expect(game.applyCommand(0, { type: 'defend', slot: 0, index: 0 })).toBe(false); // 守る人ではない
        expect(snapshot(game)).toBe(before);
        expect(defend(game, 0, '9H')).toBe(true);
        expect(game.table[0]).toEqual({ attack: '7H', defense: '9H' });
        expect(game.players[1].hand).not.toContain('9H');
        expect(defend(game, 0, 'JD')).toBe(false); // もう受けた札
    });

    it('切り札で、切り札でない札を受けられる。切り札には、強い切り札だけ', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7S', '7D', 'TC', 'AD', '8D', '6D'], ['6S', '8S', 'QC', 'KC', '6H', '7C'], HANDS[2]], stock: ['9S', 'TS'] });
        attack(game, '7D');
        expect(defend(game, 0, '6S')).toBe(true);
        const other = makeGame(1, 3);
        setup(other, { hands: [['7S', '7D', 'TC', 'AD', '8D', '6D'], ['6S', '8S', 'QC', 'KC', '6H', '7C'], HANDS[2]], stock: ['9S', 'TS'] });
        attack(other, '7S');
        expect(defend(other, 0, '6S')).toBe(false);
        expect(defend(other, 0, '8S')).toBe(true);
    });

    it('全部受けたら、攻める人は場の数字（受けた札の数字も）を足せる', () => {
        const game = start();
        defend(game, 0, '9H');
        expect(game.phase).toBe('attack');
        expect(game.addable().map(i => game.players[0].hand[i])).toEqual(['7D']);
        expect(attack(game, '7D')).toBe(true);
        expect(game.phase).toBe('defend');
        expect(defend(game, 1, 'JD')).toBe(true);
    });

    it('足せる札は、場にある数字だけ。受けた札の数字の札も足せる', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H', '9C', 'TC', 'AD', '8D', '6D'], ['9H', 'JD', 'QC', 'KC', '6H', '7C'], HANDS[2]] });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(attack(game, 'TC')).toBe(false);
        expect(attack(game, '9C')).toBe(true); // 受けた札（9）と同じ数字
    });

    it('足す札が1枚もなければ、そのまま守りきって終わる（場の札は捨て札。守った人が次に攻める）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS, stock: ['6S', '7S', '8S', '9S', 'TS', 'JS'] });
        attack(game, '7H');
        defend(game, 0, '9H');
        attack(game, '7D');
        defend(game, 1, 'JD');
        expect(game.discard.sort()).toEqual(['7D', '7H', '9H', 'JD']);
        expect(game.table).toEqual([]);
        expect(game.attacker).toBe(1);
        expect(game.defender).toBe(2);
        expect(game.phase).toBe('attack');
        expect(game.rounds).toBe(1);
    });

    it('「おわり」で、足さずに終われる。何も出していないときは断る', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS });
        expect(done(game)).toBe(false);
        attack(game, '7H');
        expect(done(game)).toBe(false); // 守る番
        defend(game, 0, '9H');
        expect(done(game)).toBe(true);
        expect(game.attacker).toBe(1);
    });

    it('足せる枚数は、守る人の手札の枚数まで・最大6組', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7H', '7D', '7C', '8H', '8D', '8C'], ['9H', 'TD', 'JC', 'QH']] });
        expect(game.cap).toBe(4);
        attack(game, '7H');
        defend(game, 0, '9H');
        attack(game, '7D');
        defend(game, 1, 'TD');
        attack(game, '7C');
        defend(game, 2, 'JC');
        expect(game.addable()).toEqual([]); // 7 はもうない
        expect(game.attacker).toBe(1); // 足せないので終わった
    });
});

describe('引き取る', () => {
    it('受けられなければ、場の札を全部引き取る。守った人は飛ばされ、次の人が攻める', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS, stock: ['6S', '7S', '8S', '9S', 'TS', 'JS'] });
        attack(game, '7H', '7D');
        defend(game, 0, '9H');
        expect(take(game)).toBe(true);
        expect(game.players[1].hand).toHaveLength(6 - 1 + 2 + 1); // 受けた9H・出された7H・7D…手札は 6→5→7
        expect(game.players[1].hand).toEqual(expect.arrayContaining(['7H', '7D', '9H']));
        expect(game.known[1].sort()).toEqual(['7D', '7H', '9H']);
        expect(game.discard).toEqual([]);
        expect(game.attacker).toBe(2);
        expect(game.defender).toBe(0);
    });

    it('攻める人は、先に山札から引く。守る人が最後（切り札は、山札の最後に引かれる）', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS, stock: ['6S', '7S', '8S', '9S'] });
        attack(game, '7H');
        take(game);
        // 攻めた人（席0）の手札は 5 枚。1枚引く（山札の上は 9S）。席1は7枚で引かない。席2は6枚
        expect(game.players[0].hand).toHaveLength(6);
        expect(game.players[0].hand).toContain('9S');
        expect(game.stock).toEqual(['6S', '7S', '8S']);
    });

    it('切り札の1枚を引いた人は、その札を持っているとわかる（known）', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7H', '7D', 'TC', 'AD', '8D', '6D'], ['9H', 'JD', 'QC', 'KC', '6H', '7C']], stock: ['QS'] });
        attack(game, '7H');
        defend(game, 0, '9H');
        done(game);
        // 攻めた席0が先に引く。山札は1枚（切り札）
        expect(game.players[0].hand).toContain('QS');
        expect(game.known[0]).toEqual(['QS']);
        expect(game.stock).toEqual([]);
    });
});

describe('終わり', () => {
    it('山札がなくなったあと、手札がなくなった人は上がり。最後に残った人が負け', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7H', '8D'], ['9H']], stock: [], trump: 'S' });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(game.isOver()).toBe(true);
        expect(game.out).toEqual([1]);
        expect(game.loser).toBe(0);
        expect(game.winners).toEqual([1]);
        expect(game.applyCommand(0, { type: 'done' })).toBe(false);
        expect(game.lastError).toBeTruthy();
    });

    it('最後の札が同時になくなったら、引き分け', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7H'], ['9H']], stock: [], trump: 'S' });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(game.isOver()).toBe(true);
        expect(game.loser).toBe(null);
        expect(game.winners).toEqual([0, 1]);
    });

    it('3人：1人が上がっても、残りの2人で続く', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H'], ['9H', 'JD'], ['8H', '9D']], stock: [], trump: 'S' });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(game.out).toEqual([0]);
        expect(game.isOver()).toBe(false);
        expect(game.attacker).toBe(1);
        expect(game.defender).toBe(2);
    });

    it('引き取って、山札がなければ手札は減らない。攻める人が上がったあとは、次の人へ', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H'], ['QD', 'JD'], ['8H', '9D']], stock: [], trump: 'S' });
        attack(game, '7H');
        take(game);
        expect(game.out).toEqual([0]);
        expect(game.attacker).toBe(2);
        expect(game.defender).toBe(1);
    });
});

describe('受け流し', () => {
    const start = (transferSetting = 'on', hands = HANDS) => {
        const game = makeGame(1, 3, transferSetting);
        setup(game, { hands });
        attack(game, '7H');
        return game;
    };

    it('なしの設定では、受け流せない', () => {
        const game = start('off', [HANDS[0], ['7D', ...HANDS[1].slice(1)], HANDS[2]]);
        expect(transfer(game, '7D')).toBe(false);
        expect(game.lastError).toBeTruthy();
    });

    it('同じ数字の札を出して、次の人に回す。回した人は攻める側になる', () => {
        const game = start('on', [HANDS[0], ['7D', ...HANDS[1].slice(1)], HANDS[2]]);
        expect(transfer(game, '7D')).toBe(true);
        expect(game.table.map(s => s.attack)).toEqual(['7H', '7D']);
        expect(game.attacker).toBe(1);
        expect(game.defender).toBe(2);
        expect(game.phase).toBe('defend');
        expect(game.cap).toBe(6);
    });

    it('違う数字の札・1枚でも受けたあと・次の人の手札が足りないときは、受け流せない', () => {
        const hands = [HANDS[0], ['7D', '9H', 'QC', 'KC', '6H', '7C'], HANDS[2]];
        let game = start('on', hands);
        expect(transfer(game, '9H')).toBe(false);
        game = makeGame(1, 3, 'on');
        setup(game, { hands: [['7H', '7S', 'TC', 'AD', '8D', '6D'], ['7D', '9H', 'QC', 'KC', '6H', '7C'], HANDS[2]], stock: ['6S', '8S'] });
        attack(game, '7H', '7S');
        expect(transfer(game, '7D')).toBe(true); // 次の人は6枚。場は3枚になる
        game = makeGame(1, 3, 'on');
        setup(game, { hands: [HANDS[0], ['7D', '9H', 'QC', 'KC', '6H', '7C'], ['8H', '9D']] });
        attack(game, '7H');
        expect(transfer(game, '7D')).toBe(true); // 次の人は2枚。場は2枚になる
        game = makeGame(1, 3, 'on');
        setup(game, { hands: [HANDS[0], ['7D', '9H', 'QC', 'KC', '6H', '7C'], ['8H']] });
        attack(game, '7H');
        expect(transfer(game, '7D')).toBe(false); // 次の人は1枚。場が2枚になると受けきれない
    });

    it('1枚受けたあとは、受け流せない。2人だけのときも', () => {
        const game = start('on', [HANDS[0], ['7D', '9H', 'QC', 'KC', '6H', '7C'], HANDS[2]]);
        defend(game, 0, '9H');
        attack(game, '7D' === game.players[0].hand[0] ? '7D' : '7D');
        expect(game.phase).toBe('defend');
        expect(transfer(game, '7C')).toBe(false);
        const two = makeGame(1, 2, 'on');
        setup(two, { hands: [HANDS[0], ['7D', '9H', 'QC', 'KC', '6H', '7C']] });
        attack(two, '7H');
        expect(transfer(two, '7D')).toBe(false);
    });
});

describe('記録からの再現', () => {
    // CPU 同士で最後まで進める
    const playOut = (seed, count, transferSetting) => {
        const game = new Game(players(count, true), { seed, transfer: transferSetting });
        for (let i = 0; i < 3000 && !game.isOver(); i++) {
            const seat = cpuActors(game)[0];
            const profile = ['easy', 'normal', 'strong'][i % 3];
            expect(runCpuStep(game, seat, PROFILES[profile])).toBe(true);
        }
        return game;
    };

    it.each([[1, 2, 'off'], [2, 3, 'on'], [3, 4, 'on'], [4, 3, 'off']])('同じ記録から、同じ状態に戻る（シード%i・%i人・受け流し%s）', (seed, count, transferSetting) => {
        const game = playOut(seed, count, transferSetting);
        expect(game.isOver()).toBe(true);
        const saved = JSON.parse(JSON.stringify(game.persist()));
        const again = Game.replay(saved.players, saved.options, saved.commands);
        expect(snapshot(again)).toBe(snapshot(game));
    });

    it('途中までの記録からも再現できる', () => {
        const game = new Game(players(3, true), { seed: 8 });
        for (let i = 0; i < 20; i++) runCpuStep(game, cpuActors(game)[0]);
        const saved = game.persist();
        expect(snapshot(Game.replay(saved.players, saved.options, saved.commands))).toBe(snapshot(game));
    });

    it('余計な項目は記録しない', () => {
        const game = makeGame(1, 3);
        game.applyCommand(game.attacker, { type: 'attack', indices: [0], extra: 'x', at: 5 });
        expect(game.commands.at(-1).command).toEqual({ type: 'attack', indices: [0] });
    });

    it('記録がおかしければ、再現で例外', () => {
        const game = makeGame(1, 3);
        const saved = game.persist();
        expect(() => Game.replay(saved.players, saved.options, [{ playerId: 0, command: { type: 'take' } }])).toThrow();
    });
});

describe('ビュー（見えてよい情報だけ）', () => {
    it('手札は本人の分だけ。観戦者には入らない。山札の並びとシードは入らない', () => {
        const game = makeGame(4, 3);
        game.players.forEach(viewer => {
            const view = createGameView(game, viewer.id);
            expect(view.hand).toEqual(viewer.hand);
            const text = JSON.stringify(view);
            game.players.filter(p => p.id !== viewer.id).forEach(p => p.hand.forEach(card => {
                expect(text.includes(`"${card}"`), `${card} が ${viewer.id} 番のビューに見えている`).toBe(viewer.hand.includes(card) || game.trumpCard === card);
            }));
            expect(text).not.toContain('seed');
            expect(view.stockCount).toBe(game.stock.length);
            expect(view.trumpInStock).toBe(game.trumpCard);
        });
        const spectator = createGameView(game, null);
        expect(spectator.hand).toEqual([]);
        expect(spectator.you).toBe(null);
    });

    it('場の札・捨て札は全員に見える。イベントの手札も本人の分だけ', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS });
        attack(game, '7H');
        defend(game, 0, '9H');
        const view = createGameView(game, 2);
        expect(view.table).toEqual([{ attack: '7H', defense: '9H' }]);
        view.events.forEach(event => expect(event.hand).toEqual(event.seq === game.events.at(-1).seq ? game.players[2].hand : event.hand));
        expect(JSON.stringify(view.events)).not.toContain('hands');
        expect(JSON.parse(JSON.stringify(view))).toEqual(view);
    });
});

describe('上がった順位', () => {
    it('同じ攻めの終わりに上がった人は、同じ順位', () => {
        const game = makeGame(1, 3);
        setup(game, { hands: [['7H'], ['9H'], ['8H', '9D']], stock: [] });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(game.loser).toBe(2);
        expect(game.places).toEqual([1, 1, null]);
        const view = createGameView(game, 0);
        expect([0, 1, 2].map(seat => placeText(view, seat))).toEqual(['1位', '1位', '']);
    });

    it('引き分けは順位を付けない', () => {
        const game = makeGame(1, 2);
        setup(game, { hands: [['7H'], ['9H']], stock: [] });
        attack(game, '7H');
        defend(game, 0, '9H');
        expect(game.loser).toBe(null);
        const view = createGameView(game, 0);
        expect([0, 1].map(seat => placeText(view, seat))).toEqual(['上がり', '上がり']);
    });

    it('順位の項目がないビューは、上がった順で数える', () => {
        expect(placeText({ out: [2, 0], phase: 'attack', loser: null }, 0)).toBe('2位');
    });
});

describe('受け流せない理由', () => {
    const base = { transfer: 'on', table: [{ attack: '7H', defense: null }], counts: [5, 6, 6], attacker: 0, defender: 1 };

    it('受け流せるときは null、できないときは理由', () => {
        expect(transferBlock(base)).toBe(null);
        expect(transferBlock({ ...base, transfer: 'off' })).toContain('なし');
        expect(transferBlock({ ...base, table: [{ attack: '7H', defense: '9H' }] })).toContain('受けたあと');
        expect(transferBlock({ ...base, counts: [5, 6, 0] })).toContain('2人');
        expect(transferBlock({ ...base, counts: [5, 6, 1] })).toContain('手札が足りない');
    });
});

describe('画面の文と押し方', () => {
    it('攻めの終わりの文と、引き取りの記録に、札の名前が出る', () => {
        expect(roundText('P1', true, ['7H', 'TS'])).toBe('P1が2枚を引き取った（♥7 ♠10）');
        expect(roundText('P1', false, ['7H', '9H'])).toContain('守りきった');
        const game = makeGame(1, 3);
        setup(game, { hands: HANDS });
        attack(game, '7H');
        take(game);
        expect(game.logs.at(-1)).toContain('♥7（1枚）を引き取る');
    });

    it('受ける先が1つの札は、2回目の押しで受ける', () => {
        expect(defendTap({ selected: false, targets: 1, transfer: false })).toBe('select');
        expect(defendTap({ selected: true, targets: 1, transfer: false })).toBe('defend');
        expect(defendTap({ selected: true, targets: 2, transfer: false })).toBe('cancel');
        expect(defendTap({ selected: true, targets: 1, transfer: true })).toBe('cancel');
        expect(defendTap({ selected: false, targets: 0, transfer: false })).toBe('reject');
    });
});
