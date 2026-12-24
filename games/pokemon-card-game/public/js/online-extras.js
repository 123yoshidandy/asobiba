/**
 * オンライン対戦のゲーム固有の部分：デッキを決める段階で、選んでおいたデッキを送る
 * 入口・ロビー・接続・CPU の手を間を置いて見せる処理は、共通部品の NetplayLobby が行う。ここは、対戦中のコントローラー（NetplayLobby が onStart で渡す）に足すだけ
 */

import { DECKS, expandDeck } from './decks.js';

export const CPU_STEP_DELAY_MS = 650; // CPU の手は CPU 対戦と同じ間隔で順に見せる

const attached = new WeakSet();

// 対戦のコントローラーに、デッキを送る処理を足す（同じコントローラーには1回だけ）
// getDeck()：送るカードIDの配列。getFormat()：そのデッキのフォーマット（'standard' か 'extra'）。決まりに合わず断られたら、構築済みデッキで送り直す（同じデッキで断られ続けないように）
export function attachOnlineExtras(controller, { getDeck, getFormat = () => 'standard' }) {
    if (attached.has(controller)) return;
    attached.add(controller);
    let sentFor = null;   // デッキを送った対戦の matchId
    let rejected = 0;     // その対戦でデッキを断られた回数
    let rejectedFor = null;

    const waitingForDeck = () => {
        const view = controller.view;
        return view?.phase === 'deck' && !view.spectator && !view.decksSubmitted?.[view.viewerId];
    };
    const sendIfNeeded = () => {
        const matchId = controller.lobby?.matchId;
        if (!waitingForDeck() || sentFor === matchId) return;
        if (rejectedFor !== matchId) {
            rejectedFor = matchId;
            rejected = 0;
        }
        const fallback = rejected >= 1;
        const spare = DECKS.find(deck => deck.format !== 'extra') ?? DECKS[0];
        const cards = fallback ? expandDeck(spare) : getDeck();
        const format = fallback ? (spare.format ?? 'standard') : getFormat();
        // 送れたときだけ「送った」と覚える（接続が切れていたら、つながり直して状態が届いたときに送る）
        if (controller.send({ type: 'deck', cards, ...(format === 'extra' ? { format } : {}) })) sentFor = matchId;
    };

    controller.on('update', sendIfNeeded);
    controller.on('error', ({ code } = {}) => {
        if (code === 'not_connected' || !waitingForDeck()) return; // 送れなかった知らせでは、送り直さない
        sentFor = null;
        rejected += 1;
        sendIfNeeded();
    });
    sendIfNeeded(); // onStart は最初のビューが届いたあとに呼ばれるので、その分もここで送る
}
