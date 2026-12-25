import { describe, it, expect } from 'vitest';
import { newGame, toSummer, vine, visitor, order, setHand } from './helpers.js';
import { CARDS, STRUCTURE } from '../public/js/cards.js';
import { readFileSync } from 'node:fs';
import Game from '../public/js/game.js';

const tasksOf = (name, option = 0) => CARDS[visitor(name)].options[option].tasks;
const ready = () => toSummer(newGame(2, 3));

// 席0の持ち物を決める（畑は空、建物と手札はなし）
function seat0() {
    const game = ready();
    const p = game.players[0];
    p.structures = [];
    p.crush = { red: [], white: [] };
    p.cellar = { red: [], white: [], blush: [], sparkling: [] };
    p.fields.forEach(f => { f.vines = []; f.harvested = false; f.sold = false; });
    p.vp = 0;
    p.lira = 0;
    setHand(game, 0, []);
    return { game, p };
}

describe('点の下限と上限', () => {
    it('−5 より下がらず、25 を超えない。内訳も実際に増減した分だけ', () => {
        const { game, p } = seat0();
        game.addVp(p, -9, 'visitor');
        expect([p.vp, p.vpFrom.visitor]).toEqual([-5, -5]);
        game.addVp(p, 40, 'order');
        expect([p.vp, p.vpFrom.order]).toEqual([25, 30]);
    });

    it('−5 を下回る支払いがある効果は選べない', () => {
        const { game, p } = seat0();
        p.vp = -2;
        expect(game.tasksFeasible(0, tasksOf('無免許の仲買人', 0))).toBe(true);
        p.vp = -3;
        expect(game.tasksFeasible(0, tasksOf('無免許の仲買人', 0))).toBe(false);
    });
});

describe('くびきと雇った人', () => {
    it('くびきは1年に1回。夏に使えば冬は使えない', () => {
        const { game, p } = seat0();
        p.structures = ['yoke'];
        p.fields[0].vines = [vine('sangiovese')];
        expect(game.placeError(0, 'yoke', false)).toBe(null);
        p.yokeUsed = 'summer';
        game.season = 'winter';
        expect(game.placeError(0, 'yoke', false)).toBe('くびきは今年もう使っています');
        expect(STRUCTURE.yoke.text).toContain('1年に1回');
    });

    it('雇った人は、その年は置けない。大きいワーカーを含めて6人まで', () => {
        const { game, p } = seat0();
        p.lira = 20;
        const before = game.availableWorkers(p);
        game.pushTasks(0, [{ op: 'train', cost: 4 }]);
        game.exec(game.queue.shift());
        expect([p.workers, p.lira, game.availableWorkers(p)]).toEqual([3, 16, before]);
        p.workers = 5;
        game.exec({ op: 'train', cost: 4, seat: 0 });
        expect([p.workers, p.lira]).toEqual([5, 16]);
    });
});

describe('前の手順で行えるようになる訪問者', () => {
    it('ブドウがなくても、収穫できる畑があれば「収穫して造る」を出せる', () => {
        const { game, p } = seat0();
        const id = visitor('何でも屋');
        expect(game.visitorPlayable(0, id)).toBe(false);
        p.fields[0].vines = [vine('sangiovese')];
        expect(game.tasksFeasible(0, tasksOf('何でも屋', 0))).toBe(true);
        expect(p.crush).toEqual({ red: [], white: [] });
    });

    it('地下室の赤が埋まっていれば、収穫しても造れないので出せない', () => {
        const { game, p } = seat0();
        p.fields[0].vines = [vine('sangiovese')];
        p.cellar.red = [1];
        expect(game.tasksFeasible(0, tasksOf('何でも屋', 0))).toBe(false);
    });

    it('建てれば植えられるブドウがあれば「建てて植える」を出せる', () => {
        const { game, p } = seat0();
        setHand(game, 0, [vine('syrah')]);
        p.lira = 2;
        const both = tasksOf('請負人', 2);
        expect(game.tasksFeasible(0, both)).toBe(true);
        expect(p.structures).toEqual([]);
        p.lira = 1;
        expect(game.tasksFeasible(0, both)).toBe(false);
    });

    it('熟成すれば届けられる注文があれば「熟成して届ける」を出せる', () => {
        const { game, p } = seat0();
        setHand(game, 0, [order('r5')]);
        p.structures = ['medium'];
        p.cellar.red = [4];
        expect(game.tasksFeasible(0, tasksOf('名ワイン職人', 1))).toBe(true);
        p.cellar.red = [3];
        expect(game.tasksFeasible(0, tasksOf('名ワイン職人', 1))).toBe(false);
    });
});

describe('収穫・醸造・熟成', () => {
    it('ブドウは9が上限で、埋まっていれば下の価値に置く', () => {
        const { game, p } = seat0();
        game.placeGrape(p, 'red', 12);
        game.placeGrape(p, 'red', 9);
        expect(p.crush.red).toEqual([9, 8]);
    });

    it('ブラッシュは合計4以上、スパークリングは7以上で地下室が要る', () => {
        const { game, p } = seat0();
        p.crush = { red: [1, 2], white: [2] };
        const kinds = () => [...new Set(game.makeOptions(0).map(o => o.kind))];
        expect(kinds()).toEqual(['red', 'white']);
        p.structures = ['medium'];
        expect(kinds()).toEqual(['red', 'white', 'blush']);
        p.structures = ['medium', 'large'];
        expect(kinds()).toEqual(['red', 'white', 'blush']);
        p.crush = { red: [2, 3], white: [2] };
        expect(kinds()).toContain('sparkling');
    });

    it('年の熟成は地下室の上限で止まり、上が埋まっていれば上がらない', () => {
        const { game, p } = seat0();
        p.cellar = { red: [3, 2], white: [1], blush: [], sparkling: [] };
        game.ageCellar(p);
        expect(p.cellar.red).toEqual([3, 2]);
        expect(p.cellar.white).toEqual([2]);
    });
});

describe('終わり', () => {
    it('同点なら、リラ、次にワインの価値の合計、次にブドウの価値の合計', () => {
        const { game, p } = seat0();
        const q = game.players[1];
        Object.assign(q, { vp: 0, lira: 0, crush: { red: [3], white: [] }, cellar: { red: [], white: [], blush: [], sparkling: [] } });
        game.endGame();
        expect(game.winners).toEqual([1]);
        p.cellar.red = [1];
        game.endGame();
        expect(game.winners).toEqual([0]);
    });

    it('山札が尽きたら捨て札を混ぜて引き、両方なければ引けない', () => {
        const { game, p } = seat0();
        game.decks.order = [];
        game.discards.order = [order('r5')];
        game.drawCards(0, 'order', 2);
        expect(p.hand).toEqual([order('r5')]);
        expect([game.decks.order, game.discards.order]).toEqual([[], []]);
    });
});

describe('版のない記録', () => {
    const { saved, expected } = JSON.parse(readFileSync(new URL('./fixtures/rules1-save.json', import.meta.url), 'utf8'));
    const summary = (game) => ({ year: game.year, season: game.season, vp: game.players.map(p => p.vp), lira: game.players.map(p => p.lira), hands: game.players.map(p => p.hand), pending: game.pending?.options.map(x => x.label) ?? null });

    it('公開中の版で作った記録は、前の決まりで同じ局面になる', () => {
        const game = Game.replay(saved.players, saved.options, saved.commands);
        expect(game.options.rules).toBeUndefined();
        expect(summary(game)).toEqual(expected);
    });

    it('新しい対局は版2で、記録にも版が残る', () => {
        const game = new Game(saved.players, { seed: saved.options.seed });
        expect(game.persist().options.rules).toBe(2);
        expect(Game.replay(saved.players, game.persist().options, []).options.rules).toBe(2);
    });
});
