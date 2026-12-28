import { describe, it, expect } from 'vitest';
import { createGame, applyAction, bpOf, blockers, energyOf, keywordsOf, legalActions, viewFor } from '../public/js/game.js';
import { CARDS, DECKS } from '../public/js/cards/index.js';
import { answer, put } from './fixtures.js';

const H = (no) => `UA03ST/HTR-1-${no}`;
const G = (no) => `UA01ST/CGH-1-${no}`;
const next = (state) => applyAction(state, state.turn, { type: 'next' });

// 実在のデッキで、先攻のメインまで進めた局面。エナジーと AP は足りるようにする
function mainPhase({ energy = 0, id = H('103') } = {}) {
    let state = createGame({ seed: 3, cards: CARDS, decks: DECKS.map((deck) => deck.cards) });
    state = next(next(answer(answer(state, {}), {})));
    for (let i = 0; i < energy; i++) put(state, 0, 'energy', id);
    state.players[0].ap = 3;
    return state;
}
const give = (state, id) => {
    const uid = state.nextUid++;
    state.players[0].hand.push({ uid, id });
    return uid;
};
const play = (state, id, data = {}) => applyAction(state, 0, { type: 'play', uid: give(state, id), ...data });
const find = (state, uid) => state.players.flatMap((player) => [...player.front, ...player.energy]).find((card) => card.uid === uid);

describe('常時の効果', () => {
    it('ネテロはアクティブのあいだだけ、くじら島はゴンがいるあいだだけ、発生エナジーが増える', () => {
        const state = mainPhase();
        const netero = put(state, 0, 'energy', H('085'));
        expect(energyOf(state, 0).green).toBe(2);
        find(state, netero).rested = true;
        expect(energyOf(state, 0).green).toBe(1);
        put(state, 0, 'energy', H('108'));
        expect(energyOf(state, 0).green).toBe(2);
        put(state, 0, 'front', H('075'));
        expect(energyOf(state, 0).green).toBe(3);
    });
    it('クラピカは発生エナジー6以上で BP+1000、ゴン（101）は BP4000以上でインパクト', () => {
        const state = mainPhase({ energy: 5 });
        const kurapika = find(state, put(state, 0, 'front', H('072')));
        expect(bpOf(state, kurapika)).toBe(3000);
        state.players[0].energy.pop();
        put(state, 0, 'energy', H('105'));
        expect(bpOf(state, kurapika)).toBe(4000);
        const gon = find(state, put(state, 0, 'front', H('101')));
        expect(keywordsOf(state, gon).impact).toBeUndefined();
        gon.boost = 1000;
        expect(keywordsOf(state, gon).impact).toBe(1);
    });
});

describe('起動メイン', () => {
    it('サトツはレストにしてエナジーを増やし、メインの終わりに退場する', () => {
        const state = mainPhase();
        const uid = put(state, 0, 'energy', H('079'));
        const used = applyAction(state, 0, { type: 'activate', uid });
        expect(energyOf(used, 0).green).toBe(2);
        expect(() => applyAction(used, 0, { type: 'activate', uid })).toThrow();
        expect(next(used).players[0].outside.map((card) => card.uid)).toContain(uid);
    });
    it('トレーラーはアクティブで出て、今いる黒の騎士団だけ BP+500', () => {
        const state = mainPhase({ energy: 2, id: G('104') });
        const played = play(state, G('108'), { zone: 'energy' });
        const trailer = played.players[0].energy.at(-1);
        expect(trailer.rested).toBe(false);
        const used = applyAction(played, 0, { type: 'activate', uid: trailer.uid });
        expect(bpOf(used, used.players[0].energy[0])).toBe(2500);
        const later = play(used, G('104'), { zone: 'front' });
        expect(bpOf(later, later.players[0].front[0])).toBe(2000);
    });
});

describe('出たとき・使ったとき', () => {
    it('トンパの BP−1000 は、今の BP が1500以上の相手だけに付き、選ばないこともできる', () => {
        const state = mainPhase({ energy: 1 });
        const foe = put(state, 1, 'energy', H('075'), { boost: -500 });
        const other = put(state, 1, 'front', H('075'));
        const asked = play(state, H('083'), { zone: 'front' });
        // BP1000 に下がっている札は選べない
        expect(asked.pending.options).toEqual([other]);
        expect(answer(asked, { skip: true }).players[1].front).toHaveLength(1);
        const hit = answer(asked, { uid: other });
        expect(bpOf(hit, find(hit, other))).toBe(500);
        expect(() => answer(asked, { uid: foe })).toThrow();
    });
    it('レオリオ（090）は軽い味方を戻し、いなければ自分が戻る', () => {
        const alone = play(mainPhase({ energy: 1, id: H('108') }), H('090'), { zone: 'front' });
        expect(alone.players[0].front).toEqual([]);
        expect(alone.players[0].hand.at(-1).id).toBe(H('090'));
        const state = mainPhase({ energy: 1 });
        const [ally] = state.players[0].energy;
        const back = answer(play(state, H('090'), { zone: 'front' }), { uid: ally.uid });
        expect(back.players[0].hand.map((card) => card.uid)).toContain(ally.uid);
    });
    it('釣り竿は、ゴンがいれば退場、いなければ手札に戻す', () => {
        const run = (ally) => {
            const state = mainPhase({ energy: 3 });
            put(state, 0, 'front', ally);
            const foe = put(state, 1, 'front', H('075'));
            return answer(play(state, H('097')), { uid: foe }).players[1];
        };
        expect(run(H('075')).outside).toHaveLength(1);
        const bounced = run(H('103'));
        expect(bounced.outside).toHaveLength(0);
        expect(bounced.hand).toHaveLength(8);
    });
    it('キルアは、自分のほかのキャラの最大 BP までを退場させる', () => {
        const state = mainPhase({ energy: 4 });
        put(state, 0, 'energy', H('103'));
        put(state, 1, 'front', H('105'));
        expect(play(structuredClone(state), H('106'), { zone: 'front' }).pending).toBeNull();
    });
    it('ジンの写真は5枚見て、ゴンを加えたら1枚引く。残りは山札の下へ', () => {
        const state = mainPhase({ energy: 2 });
        state.players[0].deck.unshift({ uid: 9001, id: H('075') });
        const asked = play(state, H('109'));
        expect(asked.pending).toMatchObject({ kind: 'look', count: 1 });
        expect(asked.pending.cards).toHaveLength(5);
        expect(viewFor(asked, 1).pending).not.toHaveProperty('cards');
        const taken = answer(asked, { picks: [9001] });
        expect(taken.players[0].hand).toHaveLength(asked.players[0].hand.length + 2);
        expect(taken.players[0].deck.at(-1).uid).toBe(asked.pending.cards[4].uid);
        expect(answer(asked, { picks: [] }).players[0].hand).toHaveLength(asked.players[0].hand.length);
    });
    it('ラクシャータは KMF だけを加え、加えたら手札を1枚場外へ', () => {
        const state = mainPhase({ energy: 1, id: G('104') });
        state.players[0].deck.unshift({ uid: 9001, id: G('107') }, { uid: 9002, id: G('002') });
        const asked = play(state, G('105'), { zone: 'front' });
        expect(asked.pending.options).toContain(9001);
        expect(asked.pending.options).not.toContain(9002);
        const drop = answer(asked, { picks: [9001] });
        expect(drop.pending).toMatchObject({ kind: 'drop', count: 1 });
        expect(answer(drop, { picks: [9001] }).players[0].outside.at(-1).uid).toBe(9001);
    });
    it('ディートハルトは山札の上を見て、下に置ける', () => {
        const asked = play(mainPhase(), G('011'), { zone: 'front' });
        const [top] = asked.pending.cards;
        expect(answer(asked, { bottom: true }).players[0].deck.at(-1).uid).toBe(top.uid);
        expect(answer(asked, { bottom: false }).players[0].deck[0].uid).toBe(top.uid);
    });
    it('C.C.（102）は場外の紫のキャラだけを拾える', () => {
        const state = mainPhase({ energy: 4, id: G('104') });
        state.players[0].outside.push({ uid: 9001, id: G('002') }, { uid: 9002, id: G('033') });
        const asked = play(state, G('102'), { zone: 'front' });
        expect(asked.pending.options).toEqual([9001]);
        expect(answer(asked, { uid: 9001 }).players[0].hand.map((card) => card.uid)).toContain(9001);
    });
    it('合衆国日本は AP を2枚まで戻す', () => {
        const state = mainPhase({ energy: 3, id: G('104') });
        state.players[0].apRested = 2;
        expect(play(state, G('029')).players[0].apRested).toBe(1);
    });
    it('チェックメイトは、ルルーシュがいればインパクトも付く', () => {
        const run = (ally) => {
            const state = mainPhase({ energy: 2, id: G('104') });
            const uid = put(state, 0, 'front', ally);
            const done = answer(play(state, G('033')), { uid });
            return [bpOf(done, find(done, uid)) - CARDS[ally].bp, keywordsOf(done, find(done, uid)).impactPlus ?? 0];
        };
        expect(run(G('015'))).toEqual([2000, 1]);
        expect(run(G('101'))).toEqual([2000, 0]);
    });
});

describe('アタックに関わる効果', () => {
    it('ルルーシュ（015）の効果を受けたキャラは、BP2000以下にブロックされない', () => {
        let state = mainPhase({ energy: 3, id: G('104') });
        const attacker = put(state, 0, 'front', G('101'));
        const small = put(state, 1, 'front', H('103'));
        const big = put(state, 1, 'front', H('105'));
        state = answer(play(state, G('015'), { zone: 'front' }), { uid: attacker });
        state = applyAction(next(state), 0, { type: 'attack', uid: attacker });
        expect(blockers(state, 1).map((card) => card.uid)).toEqual([big]);
        expect(legalActions(state, 1).some((action) => action.uid === small)).toBe(false);
        expect(() => answer(state, { uid: small })).toThrow();
    });
    it('紅蓮弐式はカレンにレイドし、3000以下を退場させてインパクトを得る。番の終わりに消える', () => {
        const state = mainPhase({ energy: 3, id: G('101') });
        const foe = put(state, 1, 'front', H('105'));
        const uid = give(state, G('107'));
        const target = state.players[0].energy[0].uid;
        expect(legalActions(state, 0)).toContainEqual({ type: 'play', uid, raidOn: target, toFront: true });
        const done = answer(applyAction(state, 0, { type: 'play', uid, raidOn: target, toFront: true }), { uid: foe });
        expect(done.players[1].front).toEqual([]);
        expect(keywordsOf(done, find(done, uid)).impact).toBe(1);
        let after = next(next(done));
        if (after.pending) after = answer(after, { picks: after.players[0].hand.slice(0, after.pending.count).map((card) => card.uid) });
        expect(keywordsOf(after, find(after, uid)).impact).toBeUndefined();
    });
    it('ヒソカはブロックされなければ2ダメージ', () => {
        const state = next(mainPhase());
        const uid = put(state, 0, 'front', H('107'));
        expect(answer(applyAction(state, 0, { type: 'attack', uid }), {}).pending).toMatchObject({ kind: 'life', count: 2 });
    });
});
