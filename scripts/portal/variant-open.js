// 一覧の検索で遊び方を選んで開いたとき（URL の #asobi=名前）、タイトル画面でその遊び方を選んだ状態にする
// build-site.mjs が、遊び方を持つゲームの index.html にだけ足す。知らない名前や、選べるものがないときは、何もしない

const HASH_KEY = 'asobi';
// 招待 URL（?room=）で開いたときは、何も変えない
export const requestedVariant = ({ search, hash }) => (new URLSearchParams(search).has('room') ? null : new URLSearchParams(hash.slice(1)).get(HASH_KEY));

// 選ばれた状態か（ゲームによって、aria・チェック・class の印が違う）
export const isChosen = (el) => {
    if (el.tagName === 'OPTION') return el.closest('select')?.value === el.value;
    return el.checked === true || el.getAttribute('aria-checked') === 'true' || el.getAttribute('aria-pressed') === 'true'
        || ['on', 'active', 'selected'].some((name) => el.classList.contains(name));
};

// 選ばれていなければ選ぶ（スイッチは、押し直すと切れるので、入っていたら押さない）
export const choose = (el) => {
    if (el.disabled || isChosen(el)) return;
    if (el.tagName === 'OPTION') {
        const select = el.closest('select');
        if (!select) return;
        select.value = el.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
        return;
    }
    el.click();
};

// choices は { 名前: セレクタ、または順に押すセレクタの配列 }。知らない名前は何もしない
export const openVariant = (doc, name, choices, { wait = setTimeout, tries = 10 } = {}) => {
    if (!Object.hasOwn(choices, name)) return;
    const [selector, ...rest] = [choices[name]].flat();
    const target = doc.querySelector(selector);
    if (!target) {
        // JS が作る選択肢は、少し待ってから現れる
        if (tries > 1) wait(() => openVariant(doc, name, choices, { wait, tries: tries - 1 }), 200);
        return;
    }
    choose(target);
    if (rest.length > 0) openVariant(doc, name, { [name]: rest }, { wait, tries });
};

if (typeof document !== 'undefined') {
    const data = document.getElementById('asobi-choices');
    const name = data && requestedVariant(location);
    if (name) {
        // 読み直したときに、選び直した設定を上書きしないように、URL から外す
        history.replaceState(history.state, '', `${location.pathname}${location.search}`);
        const run = () => openVariant(document, name, JSON.parse(data.textContent));
        if (document.readyState === 'complete') run();
        else addEventListener('load', run, { once: true });
    }
}
