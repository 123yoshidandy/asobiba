import { describe, it, expect } from 'vitest';
import {
    createGame, applyCommand, cardAt, isExposed, removeError, legalCommands, canDraw, redealsLeft, isStuck, undo, replay,
    slotRow, slotCol, slotIndex, coveredBy, valueOf, normalizeRedeals, redealLimit, mixSeed, seedFromText, SLOTS, ROWS
} from '../public/js/game.js';
import { makeGame, bottomRow, c } from './helpers.js';

describe('配る', () => {
    it('7段28枚のピラミッドと、24枚の山札。52枚がすべて別の札', () => {
        const game = createGame({ seed: 7 });
        expect(game.pyramid).toHaveLength(SLOTS);
        expect(SLOTS).toBe(28);
        expect(game.stock).toHaveLength(24);
        expect(game.waste).toEqual([]);
        expect(new Set([...game.pyramid, ...game.stock]).size).toBe(52);
        expect(game.won).toBe(false);
    });

    it('同じシードからは同じ配置になる', () => {
        expect(createGame({ seed: 99, redeals: 3 })).toEqual(createGame({ seed: 99, redeals: 3 }));
        expect(createGame({ seed: 99 }).pyramid).not.toEqual(createGame({ seed: 100 }).pyramid);
    });

    it('めくり直しの回数は、1・2・3・0（無制限）。それ以外は2回', () => {
        expect([1, 2, 3, 0, '3', 9, null, undefined, 'x', ''].map(normalizeRedeals)).toEqual([1, 2, 3, 0, 3, 2, 2, 2, 2, 2]);
        expect(redealLimit(0)).toBe(Infinity);
        expect(redealLimit(3)).toBe(3);
    });

    it('シードの混ぜ方は、同じ入力から同じ値になる', () => {
        expect(mixSeed(5, 1)).toBe(mixSeed(5, 1));
        expect(mixSeed(5, 1)).not.toBe(mixSeed(5, 2));
        expect(seedFromText('a')).toBe(seedFromText('a'));
    });
});

describe('ピラミッドの形', () => {
    it('段・列と番号が行き来できる', () => {
        for (let i = 0; i < SLOTS; i++) expect(slotIndex(slotRow(i), slotCol(i))).toBe(i);
        expect([slotRow(0), slotRow(1), slotRow(2), slotRow(27)]).toEqual([0, 1, 1, 6]);
        expect(slotRow(27) + 1).toBe(ROWS);
    });

    it('札は、すぐ下の2枚に隠される（一番下の段は隠されない）', () => {
        expect(coveredBy(0)).toEqual([1, 2]);
        expect(coveredBy(1)).toEqual([3, 4]);
        expect(coveredBy(2)).toEqual([4, 5]);
        expect(coveredBy(21)).toEqual([]);
        expect(coveredBy(27)).toEqual([]);
    });

    it('最初に使えるのは、一番下の段の7枚だけ', () => {
        const game = createGame({ seed: 1 });
        const exposed = game.pyramid.map((_, i) => i).filter(i => isExposed(game, i));
        expect(exposed).toEqual([21, 22, 23, 24, 25, 26, 27]);
    });

    it('下の2枚を取ると、上の札が使える', () => {
        // 0：K は、1・2 に隠れている。1：D6 と 2：H7 を取ると、K が出てくる
        const game = makeGame({ pyramid: 'SK D6 H7' });
        expect(isExposed(game, 0)).toBe(false);
        expect(cardAt(game, 'p0')).toBeNull();
        expect(applyCommand(game, { type: 'remove', a: 'p1', b: 'p2' }).ok).toBe(true);
        expect(isExposed(game, 0)).toBe(true);
        expect(cardAt(game, 'p0')).toBe(c('SK'));
    });

    it('下の2枚の片方だけを取っても、まだ隠れている', () => {
        const game = makeGame({ pyramid: 'SA D6 H7 C5 C4 C3 D8' });
        // 1（D6）は 3・4（C5・C4）に、2（H7）は 4・5（C4・C3）に隠れている。3 と 4 を取る
        expect(isExposed(game, 1)).toBe(false);
        game.pyramid[3] = -1;
        expect(isExposed(game, 1)).toBe(false);
        game.pyramid[4] = -1;
        expect(isExposed(game, 1)).toBe(true);
        expect(isExposed(game, 2)).toBe(false);
    });
});

describe('取る', () => {
    it('数の合計が13になる2枚を取れる（A は1、J は11、Q は12）', () => {
        const game = bottomRow('H6 C7 H5 D8 SA DQ');
        expect(removeError(game, { a: 'p21', b: 'p22' })).toBeNull(); // 6＋7
        expect(removeError(game, { a: 'p23', b: 'p24' })).toBeNull(); // 5＋8
        expect(removeError(game, { a: 'p25', b: 'p26' })).toBeNull(); // A＋Q
        expect(removeError(game, { a: 'p21', b: 'p23' })).toMatch(/13/); // 6＋5
        expect(valueOf(c('SA'))).toBe(1);
        expect(valueOf(c('HJ'))).toBe(11);
        expect(valueOf(c('DQ'))).toBe(12);
        expect(valueOf(c('CK'))).toBe(13);
    });

    it('K は1枚だけで取れる。K に組む札はない', () => {
        const game = makeGame({ pyramid: 'SK' });
        expect(removeError(game, { a: 'p0' })).toBeNull();
        const other = makeGame({ pyramid: 'SA' });
        expect(removeError(other, { a: 'p0' })).toBeTruthy();
        const both = makeGame({ pyramid: '- SK SA' });
        expect(removeError(both, { a: 'p1', b: 'p2' })).toBeTruthy();
    });

    it('隠れている札・同じ札・ない場所は取れない', () => {
        const game = makeGame({ pyramid: 'SK D6 H7' });
        expect(removeError(game, { a: 'p0' })).toBeTruthy(); // 隠れている K
        expect(removeError(game, { a: 'p1', b: 'p1' })).toBeTruthy();
        expect(removeError(game, { a: 'p1', b: 'w' })).toBeTruthy(); // めくった札がない
        expect(removeError(game, { a: 'p9' })).toBeTruthy(); // 取られた場所
        expect(removeError(game, { a: 'x1' })).toBeTruthy();
        expect(applyCommand(game, { type: 'remove', a: 'p0' }).ok).toBe(false);
        expect(game.commands).toEqual([]);
    });

    it('めくった札の一番上は、ピラミッドの札と組にできる。めくった札どうしは組にできない', () => {
        const game = makeGame({ pyramid: 'SK D6 H7', waste: 'C7 C6' });
        expect(cardAt(game, 'w')).toBe(c('C6'));
        expect(removeError(game, { a: 'w', b: 'p2' })).toBeNull(); // 6＋7
        expect(removeError(game, { a: 'w', b: 'p1' })).toBeTruthy(); // 6＋6
        const result = applyCommand(game, { type: 'remove', a: 'w', b: 'p2' });
        expect(result.ok).toBe(true);
        expect(result.events[0]).toMatchObject({ type: 'remove', cards: [c('C6'), c('H7')], places: ['w', 'p2'] });
        expect(game.waste).toEqual([c('C7')]);
        expect(game.pyramid[2]).toBe(-1);
    });

    it('めくった札の K は、そのまま取れる', () => {
        const game = makeGame({ pyramid: 'SA', waste: 'HK' });
        expect(applyCommand(game, { type: 'remove', a: 'w' }).ok).toBe(true);
        expect(game.waste).toEqual([]);
    });

    it('ピラミッドを全部取ると上がり', () => {
        const game = makeGame({ pyramid: 'SK D6 H7' });
        expect(applyCommand(game, { type: 'remove', a: 'p1', b: 'p2' }).events.some(e => e.type === 'win')).toBe(false);
        const result = applyCommand(game, { type: 'remove', a: 'p0' });
        expect(result.events.at(-1)).toEqual({ type: 'win' });
        expect(game.won).toBe(true);
        expect(legalCommands(game)).toEqual([]);
        expect(applyCommand(game, { type: 'draw' }).ok).toBe(false);
    });
});

describe('山札', () => {
    it('1枚めくると、めくった札の一番上になる', () => {
        const game = makeGame({ pyramid: 'SA', stock: 'D2 C3' });
        const result = applyCommand(game, { type: 'draw' });
        expect(result.events).toEqual([{ type: 'draw', card: c('C3') }]);
        expect(game.stock).toEqual([c('D2')]);
        expect(game.waste).toEqual([c('C3')]);
        expect(game.commands).toEqual([{ type: 'draw' }]);
    });

    it('山札がなくなったら、めくった札を、めくった順のまま山札に戻す', () => {
        const game = makeGame({ pyramid: 'SA', stock: 'D2 C3' });
        applyCommand(game, { type: 'draw' });
        applyCommand(game, { type: 'draw' });
        expect(game.waste).toEqual([c('C3'), c('D2')]);
        const result = applyCommand(game, { type: 'draw' });
        expect(result.events).toEqual([{ type: 'recycle' }]);
        expect(game.recycled).toBe(1);
        expect(game.waste).toEqual([]);
        applyCommand(game, { type: 'draw' });
        expect(cardAt(game, 'w')).toBe(c('C3')); // 最初にめくった札から、また出てくる
    });

    it('戻せる回数を使い切ると、それ以上めくれない', () => {
        const game = makeGame({ redeals: 1, pyramid: 'SA', stock: 'D2' });
        expect(redealsLeft(game)).toBe(1);
        applyCommand(game, { type: 'draw' });
        expect(canDraw(game)).toBe(true); // 戻せる
        applyCommand(game, { type: 'draw' });
        expect(redealsLeft(game)).toBe(0);
        applyCommand(game, { type: 'draw' });
        expect(canDraw(game)).toBe(false); // 山札に戻したあとは、1周めくれる
        expect(game.recycled).toBe(1);
        const again = makeGame({ redeals: 1, pyramid: 'SA', stock: '', waste: 'D2', recycled: 1 });
        expect(canDraw(again)).toBe(false);
        expect(applyCommand(again, { type: 'draw' })).toEqual({ ok: false, error: 'めくる札がありません' });
    });

    it('回数の制限なしなら、何度でも戻せる', () => {
        const game = makeGame({ redeals: 0, pyramid: 'SA', stock: 'D2' });
        expect(redealsLeft(game)).toBe(Infinity);
        for (let i = 0; i < 30; i++) expect(applyCommand(game, { type: 'draw' }).ok).toBe(true);
    });

    it('山札もめくった札もなければ、めくれない', () => {
        expect(canDraw(makeGame({ pyramid: 'SA' }))).toBe(false);
    });
});

describe('操作の一覧と行き詰まり', () => {
    it('取れる組・K の1枚取り・めくるが並ぶ', () => {
        const game = bottomRow('H6 C7 HK DA', { stock: 'D2' });
        const commands = legalCommands(game);
        expect(commands).toContainEqual({ type: 'remove', a: 'p21', b: 'p22' });
        expect(commands).toContainEqual({ type: 'remove', a: 'p23' });
        expect(commands).toContainEqual({ type: 'draw' });
        expect(commands).toHaveLength(3);
        for (const command of commands) expect(applyCommand(structuredClone(game), command).ok).toBe(true);
    });

    it('取れる組がなく、めくれない局面は、行き詰まり', () => {
        const stuck = makeGame({ pyramid: 'S2 H3 D4' });
        expect(isStuck(stuck)).toBe(true);
        expect(isStuck(makeGame({ pyramid: 'S2 H3 D4', stock: 'DK' }))).toBe(false);
        expect(isStuck(makeGame({ pyramid: 'SK' }))).toBe(false);
    });
});

describe('めくり直しが無制限の行き詰まり', () => {
    it('何周めくっても取れる組がなければ、行き詰まり', () => {
        const dead = { redeals: 0, pyramid: 'S2 H3 D4', stock: 'C2', waste: 'C3' };
        expect(isStuck(makeGame(dead))).toBe(true);
        expect(isStuck(makeGame({ ...dead, redeals: 3 }))).toBe(false);
    });

    it('組になる札か K が、山札かめくった札にあれば、行き詰まりにしない', () => {
        expect(isStuck(makeGame({ redeals: 0, pyramid: 'S2 H3 D4', stock: 'CT C2' }))).toBe(false);
        expect(isStuck(makeGame({ redeals: 0, pyramid: 'S2 H3 D4', waste: 'CK C2' }))).toBe(false);
    });
});

describe('元に戻す', () => {
    it('最後の操作を除いた局面に戻る', () => {
        const game = createGame({ seed: 42 });
        applyCommand(game, { type: 'draw' });
        applyCommand(game, { type: 'draw' });
        const before = undo(game);
        expect(before.commands).toEqual([{ type: 'draw' }]);
        expect(before).toEqual(replay({ seed: 42, redeals: 2, commands: [{ type: 'draw' }] }));
        expect(undo(createGame({ seed: 42 }))).toBeNull();
    });

    it('山札に戻した手も、取った手も、戻せる', () => {
        const game = createGame({ seed: 5, redeals: 3 });
        for (let i = 0; i < 25; i++) applyCommand(game, { type: 'draw' });
        expect(game.recycled).toBe(1);
        const back = undo(game);
        expect(back.recycled).toBe(0);
        expect(back.waste).toHaveLength(24);
    });
});
