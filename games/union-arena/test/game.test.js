import { describe, it, expect } from 'vitest';
import { applyAction, createGame, RULES_VERSION, apFor, deckProblems, viewFor, energyOf } from '../public/js/game.js';
import { CARDS, DECK, newGame, started, answer, put } from './fixtures.js';

const toPhase = (state, phase) => {
    let next = state;
    while (next.phase !== phase) next = applyAction(next, next.turn, { type: 'next' });
    return next;
};
const give = (state, seat, id) => {
    const uid = state.nextUid++;
    state.players[seat].hand.push({ uid, id });
    return uid;
};

describe('デッキと準備', () => {
    it('50枚・同じ番号4枚まで・限られたトリガー4枚まで', () => {
        expect(deckProblems(CARDS, DECK)).toEqual([]);
        expect(deckProblems(CARDS, DECK.slice(1))).not.toEqual([]);
        expect(deckProblems(CARDS, [...DECK.slice(0, -1), 'plain'])).not.toEqual([]);
    });
    it('7枚引き、引き直しは先攻から。ライフは7枚', () => {
        const first = newGame();
        expect(first.pending.player).toBe(0);
        const state = answer(answer(first, { redraw: true }), {});
        expect(state.players.map((player) => player.life.length)).toEqual([7, 7]);
        expect(state.players[0].hand.length).toBe(7);
    });
    it('AP は先攻 1・2・3、後攻 2・2・3', () => {
        expect([1, 2, 3, 4].map((n) => apFor(0, 0, n))).toEqual([1, 2, 3, 3]);
        expect([1, 2, 3].map((n) => apFor(1, 0, n))).toEqual([2, 2, 3]);
    });
    it('同じ seed は同じ並び', () => {
        expect(newGame(5).players).toEqual(newGame(5).players);
    });
});

describe('使う・移動', () => {
    it('必要エナジーはエナジーラインで数え、埋まった列はリムーブして出す', () => {
        const state = toPhase(started(), 'main');
        const costly = give(state, 0, 'costly');
        expect(() => applyAction(state, 0, { type: 'play', uid: costly, zone: 'front' })).toThrow();
        const uids = [1, 2, 3, 4].map(() => put(state, 0, 'energy', 'plain'));
        expect(energyOf(state, 0).green).toBe(4);
        expect(() => applyAction(state, 0, { type: 'play', uid: costly, zone: 'energy' })).toThrow();
        const next = applyAction(state, 0, { type: 'play', uid: costly, zone: 'energy', replace: uids[0] });
        expect(next.players[0].removed.map((card) => card.uid)).toEqual([uids[0]]);
        expect(next.players[0].energy.at(-1).rested).toBe(true);
    });
    it('フロントから戻せるのはステップだけ', () => {
        const state = started();
        const plain = put(state, 0, 'front', 'plain');
        const scout = put(state, 0, 'front', 'scout');
        expect(() => applyAction(state, 0, { type: 'move', uids: [plain] })).toThrow();
        expect(applyAction(state, 0, { type: 'move', uids: [scout] }).players[0].energy.length).toBe(1);
    });
    it('レイドはアクティブになり、フロントへ移れる', () => {
        const state = toPhase(started(), 'main');
        const target = put(state, 0, 'energy', 'plain', { rested: true });
        const raider = give(state, 0, 'raider');
        const next = applyAction(state, 0, { type: 'play', uid: raider, raidOn: target, toFront: true });
        expect(next.players[0].front[0]).toMatchObject({ uid: raider, rested: false, under: [{ uid: target, id: 'plain' }] });
    });
});

describe('アタックと勝敗', () => {
    const duel = (mine, theirs) => {
        const state = toPhase(started(), 'attack');
        const attacker = put(state, 0, 'front', mine);
        const blocker = put(state, 1, 'front', theirs);
        return { state: applyAction(state, 0, { type: 'attack', uid: attacker }), attacker, blocker };
    };
    it('BP が同じならブロック側が退場', () => {
        const { state, blocker } = duel('plain', 'plain');
        const next = answer(state, { uid: blocker });
        expect(next.players[1].front).toEqual([]);
        expect(next.players[0].front.length).toBe(1);
    });
    it('アタック側が低ければ、どちらも残り、ダメージもない', () => {
        const { state, blocker } = duel('weak', 'plain');
        const next = answer(state, { uid: blocker });
        expect(next.players[1].front.length).toBe(1);
        expect(next.players[1].life.length).toBe(7);
    });
    it('インパクトは勝ったときにダメージ', () => {
        const { state, blocker } = duel('strong', 'plain');
        expect(answer(state, { uid: blocker }).pending).toMatchObject({ kind: 'life', player: 0, count: 1 });
    });
    it('最後のライフの FINAL で残る。使わなければ負け', () => {
        const state = toPhase(started(), 'attack');
        const attacker = put(state, 0, 'front', 'plain');
        state.players[1].life = [{ uid: 999, id: 'last' }];
        const hit = answer(answer(applyAction(state, 0, { type: 'attack', uid: attacker }), {}), { picks: [999] });
        expect(answer(hit, { use: true }).winner).toBeNull();
        expect(answer(hit, { use: false }).winner).toBe(0);
    });
    it('スタートで引けなければ負け', () => {
        const state = toPhase(started(), 'attack');
        state.players[1].deck = [];
        expect(applyAction(state, 0, { type: 'next' }).winner).toBe(0);
    });
});

describe('ゲット・ドロー・SPECIAL', () => {
    const reveal = (id) => {
        const state = toPhase(started(), 'attack');
        const attacker = put(state, 0, 'front', 'plain');
        state.players[1].life = [{ uid: 999, id }, { uid: 998, id: 'plain' }];
        return { attacker, state: answer(answer(applyAction(state, 0, { type: 'attack', uid: attacker }), {}), { picks: [999] }) };
    };
    it('ゲットは手札に、ドローは1枚引く', () => {
        const get = reveal('extra0').state;
        expect(answer(get, { use: true }).players[1].hand.map((card) => card.uid)).toContain(999);
        const drawn = reveal('extra1').state;
        expect(answer(drawn, { use: true }).players[1].hand.length).toBe(drawn.players[1].hand.length + 1);
    });
    it('SPECIAL は相手のフロント1体を退場させる', () => {
        const { state, attacker } = reveal('extra2');
        expect(answer(answer(state, { use: true }), { uid: attacker }).players[0].front).toEqual([]);
    });
});

describe('ビュー', () => {
    it('相手の手札・山札・ライフの中身と乱数を含まない', () => {
        const state = started();
        const view = viewFor(state, 0);
        expect(view.players[1].hand).toBeNull();
        expect(view.players[0].life.every((uid) => typeof uid === 'number')).toBe(true);
        expect(view.players[1]).not.toHaveProperty('deck');
        expect(view).not.toHaveProperty('rng');
        expect(view).not.toHaveProperty('seed');
        expect(viewFor(state, null).players[0].hand).toBeNull();
    });
});

describe('対局の版', () => {
    const dealt = (options) => {
        const opts = { cards: CARDS, decks: [DECK, DECK], seed: 5, ...options };
        return answer(answer(createGame(opts), {}), {});
    };

    it('版2の伏せた札の番号は、中身と結び付かない（版のない対局は今までどおり）', () => {
        const old = dealt({});
        const state = dealt({ rules: RULES_VERSION });
        const ids = (game) => game.players.map((player) => player.life.map((card) => card.id));
        expect(ids(state)).toEqual(ids(old));
        // デッキの番号は 1〜100。伏せた札はその外の番号になる
        expect(state.players.flatMap((player) => player.life).every((card) => card.uid > 100)).toBe(true);
        expect(old.players.flatMap((player) => player.life).every((card) => card.uid <= 100)).toBe(true);
        expect(ids(dealt({ rules: RULES_VERSION, salt: [1, 2, 3] }))).not.toEqual(ids(old));
    });
});
