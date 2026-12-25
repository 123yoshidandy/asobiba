// packages/ui-parts 0.2.0 からコピーしたファイル。ここでは直さず、packages/ui-parts で直してから同期する
// くわしい設定：たたんだままでも、いつもと違う設定が見出しの横に分かるようにする。
// data-default に既定の表示を書いた要素を見る（data-name は、値だけでは分からないときの名前）
// 持ち時間の選択は clock-ui.js が開始ボタンの前に作る。details に data-move-clock があるゲームは、くわしい設定の中へ移す
const clockBox = document.querySelector('#screen-title details.more-settings[data-move-clock]');
const clock = clockBox && document.querySelector('#screen-title .clock-setting');
if (clock) {
    clockBox.querySelector('.more-body').append(clock);
    const group = clock.querySelector('#clock');
    group.dataset.default = 'なし';
    group.dataset.name = '持ち時間';
}

for (const box of document.querySelectorAll('details.more-settings')) {
    const note = box.querySelector('.more-note');
    // いまの対戦の形では使わない設定（隠している行）は数えない
    const shown = (el) => {
        for (let node = el; node !== box; node = node.parentElement) if (node.hidden) return false;
        const style = getComputedStyle(el);
        return style.visibility !== 'hidden' && style.display !== 'none';
    };
    const valueOf = (el) => {
        if (el.matches('.stepper')) return el.querySelector('.value').textContent.trim();
        const on = '[aria-checked="true"], [aria-pressed="true"]';
        const buttons = el.matches('button') ? (el.matches(on) ? [el] : []) : [...el.querySelectorAll(on)];
        return buttons.map(b => b.textContent.trim()).join('・');
    };
    const update = () => {
        const parts = [];
        for (const el of box.querySelectorAll('[data-default]')) {
            if (!shown(el)) continue;
            const value = valueOf(el);
            if (value === el.dataset.default) continue;
            const name = el.dataset.name;
            parts.push(name ? `${name} ${value || '変更'}` : value);
        }
        const text = parts.length ? `：${parts.join('・')}` : '';
        if (note.textContent !== text) note.textContent = text;
    };
    new MutationObserver(update).observe(box.closest('.setup'), {
        subtree: true, childList: true, characterData: true,
        attributes: true, attributeFilter: ['aria-checked', 'aria-pressed', 'class', 'hidden']
    });
    update();
}
