import { describe, it, expect } from 'vitest';
import { newGame, toSummer, vine, order, setHand, choose, place, snapshot } from './helpers.js';

// 夏の最初の手番（席0）。手札とブドウ園を空にする
function summer(n = 2) {
    const game = toSummer(newGame(n));
    setHand(game, 0, []);
    Object.assign(game.players[0], { lira: 10, vp: 0, structures: [] });
    return { game, p: () => game.players[0] };
}
function winter(n = 2) {
    const t = summer(n);
    t.game.season = 'winter';
    return t;
}
// 断られて、状態が変わらないことを確かめる
function refused(game, seat, command) {
    const before = snapshot(game);
    expect(game.applyCommand(seat, command)).toBe(false);
    expect(snapshot(game)).toBe(before);
}
const labels = (game) => game.pending.options.map(o => o.label);

describe('春の段のおまけ', () => {
    it('6段目は1点。選ばれた段は、次の人が選べない', () => {
        const game = newGame(2);
        const vp = game.players[0].vp;
        game.applyCommand(0, { type: 'wake', row: 5 });
        expect(game.players[0].vp).toBe(vp + 1);
        refused(game, 1, { type: 'wake', row: 5 });
        refused(game, 1, { type: 'wake', row: 7 });
    });

    it('7段目の臨時の人は、その年だけ1人多く置ける', () => {
        const game = newGame(2);
        game.applyCommand(0, { type: 'wake', row: 6 });
        expect(game.availableWorkers(game.players[0])).toBe(3);
        expect(game.availableWorkers(game.players[1])).toBe(2);
    });
});

describe('見学と建物', () => {
    it('見学は2リラ、最初の枠なら3リラ', () => {
        const { game, p } = summer(3);
        place(game, 0, 'tour');
        expect(p().lira).toBe(13);
        const lira = game.players[1].lira;
        place(game, 1, 'tour');
        expect(game.players[1].lira).toBe(lira + 2);
        expect(game.spaces.tour.slots).toEqual([0, 1]);
    });

    it('試飲室の1点は、ワインがあるときに1年に1回だけ', () => {
        const { game, p } = summer(3);
        p().structures = ['tasting'];
        place(game, 0, 'tour');
        expect(p().vp).toBe(0);
        p().cellar.red = [1];
        game.pushTasks(0, [{ op: 'tasting' }, { op: 'tasting' }]);
        game.advance();
        expect(p().vp).toBe(1);
    });

    it('大きな地下室は、中の地下室を建てるまで建てられない', () => {
        const { game, p } = summer();
        p().lira = 20;
        const ids = () => game.buildOptions(0).map(o => o.id);
        expect(ids()).not.toContain('large');
        p().structures = ['medium'];
        expect(ids()).toContain('large');
        expect(ids()).not.toContain('medium');
    });

    it('お金が足りなければ建てる場所に置けない。最初の枠は1リラ引き', () => {
        const { game, p } = summer();
        p().lira = 0;
        refused(game, 0, { type: 'place', action: 'build' });
        p().lira = 1;
        place(game, 0, 'build');
        expect(labels(game)).toEqual(['ブドウ棚（1リラ）', 'くびき（1リラ）']);
    });
});

describe('売り買い', () => {
    it('ブドウの値段は、価値1〜3が1リラ・4〜6が2リラ・7〜9が3リラ', () => {
        const prices = [1, 3, 4, 6, 7, 9].map((value) => {
            const { game, p } = summer();
            p().crush.red = [value];
            place(game, 0, 'sell');
            choose(game, `赤ブドウ${value}`);
            return p().lira - 10;
        });
        expect(prices).toEqual([1, 1, 2, 2, 3, 3]);
    });

    it('ブドウのある畑は売れない。空の畑は値段ぶんのリラで売れて、植えられなくなる', () => {
        const { game, p } = summer();
        p().fields[0].vines.push(vine('sangiovese'));
        place(game, 0, 'sell');
        expect(labels(game).filter(l => l.startsWith('5の畑'))).toHaveLength(0);
        choose(game, '7の畑');
        expect(p().lira).toBe(17);
        expect(p().fields[2].sold).toBe(true);
        setHand(game, 0, [vine('malvasia')]);
        expect(game.plantOptions(0).map(o => o.field).sort()).toEqual([0, 1]);
    });

    it('売った畑は、同じ値段を払えるときだけ買い戻せる', () => {
        const { game, p } = summer();
        p().fields[1].sold = true;
        p().lira = 5;
        expect(game.sellOptions(0, false).some(o => o.buyField === 1)).toBe(false);
        p().lira = 6;
        place(game, 0, 'sell');
        choose(game, '買い戻す');
        expect([p().lira, p().fields[1].sold]).toEqual([0, false]);
    });
});

describe('雇う・収穫・醸造', () => {
    it('人を雇うのは4リラ、最初の枠なら3リラ。6人いると置けない', () => {
        const { game, p } = winter(3);
        place(game, 0, 'train');
        expect([p().lira, p().workers]).toEqual([7, 3]);
        game.players[1].lira = 4;
        place(game, 1, 'train');
        expect([game.players[1].lira, game.players[1].workers]).toEqual([0, 3]);
        game.players[2].lira = 20;
        game.players[2].workers = 5;
        refused(game, 2, { type: 'place', action: 'train' });
    });

    it('1リラの場所は何人でも置ける。おまけはない', () => {
        const { game, p } = winter(3);
        place(game, 0, 'lira');
        place(game, 1, 'lira');
        expect(place(game, 2, 'lira')).toBe(true);
        expect(p().lira).toBe(11);
    });

    it('収穫してもブドウの木は畑に残る。売った畑と空の畑は収穫できない', () => {
        const { game, p } = winter();
        p().fields[0].vines.push(vine('pinot'));
        p().fields[1].sold = true;
        place(game, 0, 'harvest');
        expect(labels(game).filter(l => l.includes('の畑'))).toHaveLength(1);
        choose(game, '5の畑');
        expect(p().crush).toEqual({ red: [1], white: [1] });
        expect(p().fields[0].vines).toHaveLength(1);
    });

    it('スパークリングは赤2つと白1つを使う', () => {
        const { game, p } = winter();
        p().structures = ['medium', 'large'];
        p().crush = { red: [3, 2], white: [2] };
        place(game, 0, 'make');
        choose(game, 'スパークリング');
        expect(p().cellar.sparkling).toEqual([7]);
        expect(p().crush).toEqual({ red: [], white: [] });
    });

    it('合計6では、スパークリングを造れない', () => {
        const { game, p } = winter();
        p().structures = ['medium', 'large'];
        p().crush = { red: [2, 1], white: [3] };
        expect(game.makeOptions(0).some(o => o.kind === 'sparkling')).toBe(false);
    });
});

describe('注文と手札', () => {
    it('価値が足りないワインしかなければ、注文の場所に置けない', () => {
        const { game, p } = winter();
        setHand(game, 0, [order('r3 w3')]);
        p().cellar = { red: [3], white: [2], blush: [], sparkling: [] };
        refused(game, 0, { type: 'place', action: 'fill' });
    });

    it('同じ色を2本求める注文には、2本のワインが要る', () => {
        const { game, p } = winter();
        setHand(game, 0, [order('r4 r2')]);
        p().cellar.red = [6];
        expect(game.fillOptions(0)).toHaveLength(0);
        p().cellar.red = [6, 2];
        expect(game.fillOptions(0)).toHaveLength(1);
    });

    it('残りの収入は5まで', () => {
        const { game, p } = winter(3);
        setHand(game, 0, [order('r2 w2')]);
        p().cellar = { red: [2], white: [2], blush: [], sparkling: [] };
        p().residual = 4;
        place(game, 0, 'fill');
        choose(game, '注文');
        expect(p().residual).toBe(5);
        expect(p().cellar.red).toHaveLength(0);
    });

    it('くびきは、建てた人だけの場所。建てていない人は置けない', () => {
        const { game, p } = summer();
        p().fields[0].vines.push(vine('sangiovese'));
        refused(game, 0, { type: 'place', action: 'yoke' });
        p().structures = ['yoke'];
        expect(place(game, 0, 'yoke')).toBe(true);
    });

    it('年の終わりの手札は7枚まで。超えた分を捨てる', () => {
        const { game, p } = winter();
        setHand(game, 0, game.decks.vine.slice(0, 9));
        game.applyCommand(0, { type: 'pass' });
        game.applyCommand(1, { type: 'pass' });
        expect(game.pending.seat).toBe(0);
        game.applyCommand(0, { type: 'choose', index: 0 });
        expect(game.year).toBe(1);
        game.applyCommand(0, { type: 'choose', index: 0 });
        expect(p().hand).toHaveLength(7);
        expect(game.year).toBe(2);
    });
});
