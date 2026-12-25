// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
/**
 * 引き分けの申し出と投了の、画面側
 * ui は controller・view・hotseat(view)・nameOf(seat)・toast(message) を持つ
 */

const $ = (selector) => document.querySelector(selector);

const offered = (view) => !view.over && view.drawOffer !== undefined && view.drawOffer !== null;
const seated = (view) => view.you !== null && view.you !== undefined;

export function bindDrawOffer(ui) {
    $('#offer-draw').addEventListener('click', () => {
        const view = ui.view;
        if (!view || view.over) return;
        if (!view.canOfferDraw) {
            const reason = view.offerWait ? `断られたので、あと${view.offerWait}手指すまで提案できません` : '自分の番に提案できます';
            ui.toast(view.phase === 'setup' ? '並びを決めてから提案できます' : reason);
            return;
        }
        if (ui.controller?.send({ type: 'offerDraw' }) && !ui.hotseat(view)) ui.toast('引き分けを提案しました');
    });
    $('#resign').addEventListener('click', () => {
        const view = ui.view;
        if (!view || view.over) return;
        $('#resign-text').textContent = ui.hotseat(view) ? `${ui.nameOf(view.current)}が投了します。` : 'この対局を負けにします。';
        $('#confirm-resign').showModal();
    });
    $('#resign-yes').addEventListener('click', () => {
        $('#confirm-resign').close();
        ui.controller?.send({ type: 'resign' });
    });
    const answer = (accept) => {
        $('#draw-offer').close();
        ui.controller?.send({ type: accept ? 'acceptDraw' : 'declineDraw' });
    };
    $('#draw-accept').addEventListener('click', () => answer(true));
    $('#draw-decline').addEventListener('click', () => answer(false));
    // 提案への答えの窓は、閉じずに答えを待つ
    $('#draw-offer').addEventListener('cancel', (event) => event.preventDefault());
}

// 描くたびに呼ぶ：ボタンと、答えの窓
export function paintDrawOffer(ui, view) {
    const hidden = view.over || !seated(view);
    const offer = $('#offer-draw');
    offer.hidden = hidden;
    // 断られて待っている間と、並びを選んでいる間は、押すと理由が出る
    offer.disabled = !view.canOfferDraw && !view.offerWait && view.phase !== 'setup';
    $('#resign').hidden = hidden;
    if (view.over && $('#confirm-resign').open) $('#confirm-resign').close();
    // 1台で2人なら、この端末で相手が答える。そのほかは、答える席の人にだけ出す
    const answering = offered(view) && ui.controller?.lobby?.status !== 'ended'
        && (ui.hotseat(view) || (view.you === 1 - view.drawOffer && !view.players[view.you].isCPU));
    const dialog = $('#draw-offer');
    if (answering && !dialog.open) {
        $('#draw-offer-text').textContent = `${ui.nameOf(view.drawOffer)}が引き分けを提案しています。${ui.hotseat(view) ? `${ui.nameOf(1 - view.drawOffer)}が答えてください。` : ''}`;
        dialog.showModal();
    } else if (!answering && dialog.open) {
        dialog.close();
    }
}

// 申し出の間の状態の文（なければ空）
export function drawStatus(ui, view) {
    if (!offered(view)) return '';
    return !ui.hotseat(view) && view.you === view.drawOffer ? '引き分けの返事を待っています' : `${ui.nameOf(view.drawOffer)}が引き分けを提案しています`;
}

// 新しい出来事の知らせ。音を鳴らすものがあれば true
export function announceDrawOffer(ui, view, fresh) {
    const event = fresh.filter((e) => e.type === 'drawOffer' || e.type === 'drawDeclined').at(-1);
    if (!event || view.over) return false;
    if (event.type === 'drawDeclined') {
        if (ui.hotseat(view) || event.seat !== view.you) ui.toast(`${ui.nameOf(event.seat)}は引き分けを断りました`);
    } else if (!seated(view)) {
        ui.toast(`${ui.nameOf(event.seat)}が引き分けを提案しました`);
    }
    return !ui.hotseat(view) && event.seat !== view.you;
}
