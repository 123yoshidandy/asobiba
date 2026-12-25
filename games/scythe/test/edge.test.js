import { describe, it, expect } from 'vitest';
import { makeGame, clearUnits, put, hexAt, snapshot, MAP } from './helpers.js';

// 席0はノルディック（工業：支持・生産・移動・交易）、席1はサクソニー（技術）
const pair = () => makeGame([['nordic', 'industrial'], ['saxony', 'engineering']]);
// 区画を選んだあとの状態にする（section: 0 支持・1 生産・2 移動・3 交易）
function at(section, step = 'top') {
    const game = pair();
    game.section = section;
    game.step = step;
    return { game, p: game.players[0] };
}
// 断られて、状態が変わらないことを確かめる
function refused(game, seat, command) {
    const before = snapshot(game);
    expect(game.applyCommand(seat, command)).toBe(false);
    expect(snapshot(game)).toBe(before);
}
const plain = () => hexAt(2, 2);   // 農場などのふつうの陸地

describe('上段', () => {
    it('支持は金1で力2。金がなければできない', () => {
        const { game, p } = at(0);
        p.coins = 0;
        refused(game, 0, { type: 'bolster', choice: 'power' });
        p.coins = 1;
        const power = p.power;
        game.applyCommand(0, { type: 'bolster', choice: 'power' });
        expect([p.coins, p.power]).toEqual([0, power + 2]);
    });

    it('支持をアップグレードすると、力3かカード2枚', () => {
        const gain = (choice) => {
            const { game, p } = at(0);
            p.upgrades.top = [choice];
            const before = [p.power, p.cards.length];
            game.applyCommand(0, { type: 'bolster', choice });
            return [p.power - before[0], p.cards.length - before[1]];
        };
        expect(gain('power')).toEqual([3, 0]);
        expect(gain('cards')).toEqual([0, 2]);
    });

    it('交易の資源は、ちょうど2つを労働者のいる領地へ', () => {
        const { game, p } = at(3);
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        refused(game, 0, { type: 'trade', mode: 'res', res: { oil: 3 }, hex: plain() });
        refused(game, 0, { type: 'trade', mode: 'res', res: { oil: 1 }, hex: plain() });
        refused(game, 0, { type: 'trade', mode: 'res', res: { oil: 2 }, hex: hexAt(4, 2) });
        const coins = p.coins;
        game.applyCommand(0, { type: 'trade', mode: 'res', res: { oil: 1, wood: 1 }, hex: plain() });
        expect([game.res[plain()].oil, game.res[plain()].wood, p.coins]).toEqual([1, 1, coins - 1]);
    });

    it('生産の費用は、労働者4人で力1・6人で人気1・8人で金1', () => {
        const costs = [3, 4, 6, 8].map((n) => {
            const { game } = at(1);
            clearUnits(game, 0);
            for (let i = 0; i < n; i++) put(game, 0, 'worker', plain());
            return game.produceCost(0);
        });
        expect(costs[0]).toEqual({ power: 0, popularity: 0, coins: 0 });
        expect(costs[1]).toEqual({ power: 1, popularity: 0, coins: 0 });
        expect(costs[2]).toEqual({ power: 1, popularity: 1, coins: 0 });
        expect(costs[3]).toEqual({ power: 1, popularity: 1, coins: 1 });
    });

    it('生産は2か所まで。同じ領地を2回は選べない', () => {
        const { game } = at(1);
        clearUnits(game, 0);
        const hexes = [hexAt(2, 2), hexAt(4, 2), hexAt(6, 3)];
        hexes.forEach(h => put(game, 0, 'worker', h));
        refused(game, 0, { type: 'produce', hexes });
        refused(game, 0, { type: 'produce', hexes: [hexes[0], hexes[0]] });
    });
});

describe('下段', () => {
    it('アップグレードは同じ場所を2回できず、費用は下限より下がらない', () => {
        const { game, p } = at(0, 'bottom');
        game.res[plain()].oil = 9;
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        p.upgrades.top = ['power'];
        refused(game, 0, { type: 'upgrade', top: 'power', bottom: 0 });
        p.upgrades.bottom = [1, 0, 0, 0];
        refused(game, 0, { type: 'upgrade', top: 'cards', bottom: 0 });
        expect(game.applyCommand(0, { type: 'upgrade', top: 'cards', bottom: 1 })).toBe(true);
        expect(game.bottomCost(0, 1)).toBe(2);
    });

    it('展開は労働者のいる領地だけ。同じメックは2回出せない', () => {
        const { game, p } = at(1, 'bottom');
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        game.res[plain()].metal = 6;
        refused(game, 0, { type: 'deploy', mech: 0, hex: hexAt(4, 2) });
        p.mechs[1] = true;
        refused(game, 0, { type: 'deploy', mech: 1, hex: plain() });
        expect(game.applyCommand(0, { type: 'deploy', mech: 0, hex: plain() })).toBe(true);
        expect(game.res[plain()].metal).toBe(3);
    });

    it('建物は1つの領地に1つまでで、相手の建物がある領地にも建てられない', () => {
        const { game } = at(2, 'bottom');
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        game.res[plain()].wood = 6;
        game.structures.push({ seat: 1, type: 'mill', hex: plain() });
        refused(game, 0, { type: 'build', structure: 'mine', hex: plain() });
    });

    it('募集の恩恵は1種類ずつ。もらった恩恵はもう選べない', () => {
        const { game, p } = at(3, 'bottom');
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        game.res[plain()].food = 9;
        p.oneTime = ['coins'];
        refused(game, 0, { type: 'enlist', recruit: 0, bonus: 'coins' });
        const power = p.power;
        expect(game.applyCommand(0, { type: 'enlist', recruit: 0, bonus: 'power' })).toBe(true);
        expect(p.power).toBe(power + 2);
    });
});

describe('戦闘の前の能力とカードの数', () => {
    const fight = (setup) => {
        const game = pair();
        setup(game);
        game.startCombat(plain(), 0, 1);
        return game;
    };

    it('砲撃は力1を払って相手の力を2減らす。力が0なら使わない', () => {
        const game = fight((g) => { g.players[0].mechs[2] = true; g.players[0].power = 3; g.players[1].power = 5; });
        expect([game.players[0].power, game.players[1].power]).toEqual([2, 3]);
        const none = fight((g) => { g.players[0].mechs[2] = true; g.players[0].power = 0; g.players[1].power = 5; });
        expect(none.players[1].power).toBe(5);
    });

    it('労働者だけでは戦闘カードを使えない。指導者とメックの数だけ使える', () => {
        const game = pair();
        clearUnits(game, 0);
        put(game, 0, 'worker', plain());
        expect(game.cardAllowance(0, plain())).toBe(0);
        put(game, 0, 'char', plain());
        put(game, 0, 'mech', plain());
        expect(game.cardAllowance(0, plain())).toBe(2);
    });

    it('守りが勝っても、仕掛けた側の人気は下がらない', () => {
        const game = pair();
        game.units = [];
        put(game, 0, 'char', plain());
        put(game, 1, 'mech', plain());
        put(game, 1, 'worker', plain());
        game.players[0].power = 0;
        game.players[1].power = 3;
        const popularity = game.players[0].popularity;
        game.startCombat(plain(), 0, 1);
        game.applyCommand(0, { type: 'combat', power: 0, cards: [] });
        game.applyCommand(1, { type: 'combat', power: 1, cards: [] });
        expect(game.players[0].popularity).toBe(popularity);
        expect(game.units.find(u => u.seat === 0).hex).toBe(MAP.homes.nordic);
        expect(game.players[1].combatStars).toBe(1);
    });
});

describe('遭遇と工場', () => {
    const encounter = (faction) => {
        const game = makeGame([[faction, 'industrial'], ['saxony', 'engineering']]);
        game.step = 'encounter';
        game.section = 2;
        game.resumeTo = 'bottom';
        game.encounter = { card: 0, hex: plain() };
        return game;
    };

    it('ポラニアは遭遇で2つ選べる。ほかの勢力は1つ', () => {
        refused(encounter('nordic'), 0, { type: 'encounter', options: [0, 1] });
        const game = encounter('polania');
        const popularity = game.players[0].popularity;
        expect(game.applyCommand(0, { type: 'encounter', options: [0, 1] })).toBe(true);
        expect(game.players[0].popularity).toBe(popularity + 2);
        expect(game.res[plain()].food).toBe(2);
    });

    it('遭遇の費用が払えない選択肢は選べない', () => {
        const game = encounter('nordic');
        game.players[0].coins = 1;
        refused(game, 0, { type: 'encounter', options: [1] });
    });

    it('工場では見せられたカードだけをもらえる', () => {
        const game = pair();
        game.step = 'factory';
        game.section = 2;
        game.resumeTo = 'bottom';
        game.factoryOffer = [1, 2, 3];
        refused(game, 0, { type: 'factory', card: 4 });
        game.applyCommand(0, { type: 'factory', card: 2 });
        expect(game.players[0].factoryCard).toBe(2);
    });
});

describe('星と勝敗', () => {
    it('労働者8人・力16・人気18で、星が3つ', () => {
        const game = pair();
        const p = game.players[0];
        clearUnits(game, 0);
        for (let i = 0; i < 8; i++) put(game, 0, 'worker', plain());
        p.power = 16;
        p.popularity = 18;
        game.checkStars();
        expect(p.starCount).toBe(3);
    });

    it('一度置いた星は、力が下がっても残る', () => {
        const game = pair();
        const p = game.players[0];
        p.power = 16;
        game.checkStars();
        p.power = 0;
        game.checkStars();
        expect(p.starCount).toBe(1);
    });

    it('合計が同じなら分け合う', () => {
        const game = pair();
        game.units = [];
        game.structures = [];
        game.players.forEach(p => { p.coins = 10; p.stars = {}; p.starCount = 0; });
        game.endGame('確認');
        expect([...game.winners].sort()).toEqual([0, 1]);
    });
});
