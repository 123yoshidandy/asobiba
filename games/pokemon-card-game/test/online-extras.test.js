import { describe, it, expect } from 'vitest';
import { attachOnlineExtras } from '../public/js/online-extras.js';
import { DECKS, expandDeck } from '../public/js/decks.js';

// 共通部品のコントローラーのうち、ここが使う部分だけをまねる（on で update・error を受け、send は送った操作を覚える）
function fakeController({ phase = 'deck', submitted = false, matchId = 1, canSend = true } = {}) {
    const listeners = { update: [], error: [] };
    const controller = {
        view: { phase, viewerId: 0, decksSubmitted: [submitted, false] },
        lobby: { matchId },
        sent: [],
        canSend,
        on: (type, listener) => listeners[type].push(listener),
        send(command) {
            if (!controller.canSend) return false;
            controller.sent.push(command);
            return true;
        }
    };
    const emit = (type, payload) => listeners[type].forEach(listener => listener(payload));
    return { controller, emit };
}

const myDeck = ['SV6-120'];

describe('online-extras（デッキを決める段階で、選んでおいたデッキを送る）', () => {
    it('足した時点で、デッキを決める段階なら送る', () => {
        const { controller } = fakeController();
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        expect(controller.sent).toEqual([{ type: 'deck', cards: myDeck }]);
    });

    it('同じ対戦には1回だけ送る（ビューが何度届いても）', () => {
        const { controller, emit } = fakeController();
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        emit('update');
        emit('update');
        expect(controller.sent).toHaveLength(1);
    });

    it('同じコントローラーには1回だけ足す（再戦で onStart が何度来ても、二重に送らない）', () => {
        const { controller } = fakeController();
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        expect(controller.sent).toHaveLength(1);
    });

    it('すでに決めた・デッキを決める段階でないときは送らない', () => {
        const done = fakeController({ submitted: true });
        attachOnlineExtras(done.controller, { getDeck: () => myDeck });
        const playing = fakeController({ phase: 'main' });
        attachOnlineExtras(playing.controller, { getDeck: () => myDeck });
        expect(done.controller.sent).toEqual([]);
        expect(playing.controller.sent).toEqual([]);
    });

    it('送れなかったとき（つながっていない）は覚えず、つながり直して届いたビューで送る', () => {
        const { controller, emit } = fakeController({ canSend: false });
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        emit('error', { code: 'not_connected', message: '切れています' }); // 送れなかった知らせでは、送り直さない（無限に呼び合わない）
        expect(controller.sent).toEqual([]);
        controller.canSend = true;
        emit('update');
        expect(controller.sent).toEqual([{ type: 'deck', cards: myDeck }]);
    });

    it('デッキを断られたら、構築済みデッキで送り直す。さらに断られても同じ構築済みデッキ', () => {
        const { controller, emit } = fakeController();
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        emit('error', { code: 'bad_command', message: '60枚にしてください' });
        expect(controller.sent[1]).toEqual({ type: 'deck', cards: expandDeck(DECKS[0]) });
        emit('error', { code: 'bad_command', message: 'もう一度' });
        expect(controller.sent[2]).toEqual({ type: 'deck', cards: expandDeck(DECKS[0]) });
    });

    it('デッキを決める段階でないときの断りでは、送り直さない', () => {
        const { controller, emit } = fakeController({ phase: 'main' });
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        emit('error', { code: 'bad_command', message: '今はできません' });
        expect(controller.sent).toEqual([]);
    });

    it('新しい対戦（matchId が変わる）では、また送る', () => {
        const { controller, emit } = fakeController();
        attachOnlineExtras(controller, { getDeck: () => myDeck });
        controller.lobby = { matchId: 2 };
        controller.view = { phase: 'deck', viewerId: 0, decksSubmitted: [false, false] };
        emit('update');
        expect(controller.sent).toHaveLength(2);
    });
});
