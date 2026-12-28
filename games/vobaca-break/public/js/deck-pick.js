/**
 * オンライン対戦で、持ち込むデッキを選ぶ画面（ビューの wait が 'deck' の間だけ出す）
 * 使い方：const picker = createDeckPicker({ store, send, openEditor, leave }); 画面を描くたびに picker.sync(view)
 * 組む画面（openEditor）を閉じたら、refresh() を呼ぶ。対戦の画面を離れるときは close()
 */

import { deckChoices, deckCommand } from './deck-choice.js';

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));

export const needsDeck = (view) => Boolean(view) && view.wait === 'deck' && view.you !== null && view.actors.includes(view.you);

export function createDeckPicker({ store, send, openEditor, leave }) {
    let dialog = null;
    let leaving = false;   // 退出を1回押した（もう一度押すと退出する）

    function build() {
        dialog = document.createElement('dialog');
        dialog.className = 'deck-pick';
        document.body.append(dialog);
        dialog.addEventListener('cancel', event => event.preventDefault());
        dialog.addEventListener('click', (event) => {
            const el = event.target.closest('button');
            if (!el || el.disabled) return;
            // つなぎ直しなどの知らせもこの窓の中に出るので、自分のボタンだけを見る
            const { pick, value } = el.dataset;
            if (pick === 'build') return openEditor();
            if (pick === 'leave') {
                if (leaving) return leave();
                leaving = true;
                return render();
            }
            if (value === undefined) return undefined;
            leaving = false;
            const command = deckCommand(value, store);
            if (!command) return render();
            dialog.close();
            return send(command);
        });
    }

    function render() {
        const rows = deckChoices(store, { random: false }).map(choice => `<button type="button" class="btn secondary" data-value="${escapeHtml(choice.value)}" ${choice.disabled ? 'disabled' : ''}>
            <span class="ellipsis">${escapeHtml(choice.label)}</span>${choice.reason ? `<small>${escapeHtml(choice.reason)}</small>` : ''}</button>`).join('');
        dialog.innerHTML = `<h2 tabindex="-1" autofocus>使うデッキを選ぶ</h2><p class="dk-guide">中身は相手に見えません（名前だけ見えます）</p>
            <div class="dk-pick-list">${rows}</div>
            <div class="dk-new"><button type="button" class="btn primary dk-btn" data-pick="build">デッキを組む</button><button type="button" class="btn ${leaving ? 'danger' : 'secondary'} dk-btn" data-pick="leave">${leaving ? '退出する（負け）' : '退出'}</button></div>`;
    }

    const close = () => { if (dialog?.open) dialog.close(); };

    return {
        sync(view) {
            if (!needsDeck(view)) return close();
            if (!dialog) build();
            if (!dialog.open) {
                leaving = false;
                render();
                dialog.showModal();
            }
            return undefined;
        },
        refresh() {
            if (dialog?.open) render();
        },
        close
    };
}
