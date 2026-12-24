// packages/help-tabs 0.1.0 からコピーしたファイル。ここでは直さず、packages/help-tabs で直してから同期する
/**
 * 遊び方を、見出し（h3）ごとのタブに分ける部品
 *
 * 遊び方の節が並ぶ入れ物に data-help-tabs を付け、このファイルを読み込むだけでよい
 *   <div class="help-body" data-help-tabs> <h3>目的</h3><p>…</p> <h3>手番</h3><p>…</p> </div>
 * - 読み込んだときと、中身が入れ替わったとき（JS で innerHTML を入れるゲーム）にタブにする
 * - 節の始まりは、直下の h3 か、先頭が h3 の section・div。最初の節より前（h2 や前書き）は、タブの上にいつも見せる
 * - h3（か section）に data-tab="短い名前" を付けると、タブの名前になる。同じ名前が続けば1つのタブにまとめる
 * - 節が2つ未満なら何もしない。JS が動かなければ、元のまま全部読める
 * - ほかのシートと入れ物を共有するなら、入れ物に data-help-tabs-host を付け、遊び方の中身だけを data-help-tabs の div で包む（host()）
 */

const LABEL_KEY = 'helpTabsLabel';
let uid = 0;

// ===== 組み分け（DOM を使わないので node で試せる） =====

// items: 入れ物の子の並び。{ start: 節の始まりか, label: タブの名前（始まりのときだけ） }
// 返り値: { intro: 前置きの番号, groups: [{ label, items: 番号 }] }
export function groupItems(items) {
    const intro = [];
    const groups = [];
    items.forEach((item, index) => {
        const last = groups[groups.length - 1];
        if (item.start && !(last && last.label === item.label)) groups.push({ label: item.label, items: [index] });
        else if (last) last.items.push(index);
        else intro.push(index);
    });
    return { intro, groups };
}

// ===== 画面 =====

const text = el => el.textContent.replace(/\s+/g, ' ').trim();

// 子要素1つが節の始まりかどうかと、そのタブの名前
function describe(child) {
    if (child.tagName === 'H3') return { start: true, label: child.dataset.tab || text(child), heading: child };
    const first = child.firstElementChild;
    if ((child.tagName === 'SECTION' || child.tagName === 'DIV') && first?.tagName === 'H3') {
        return { start: true, label: child.dataset.tab || first.dataset.tab || text(first), heading: first };
    }
    return { start: false };
}

// 入れ物の中身をタブにする。すでにタブなら何もしない。タブにしたら true
// store: 選んだタブを覚えておく要素（入れ物が作り直されるときは、残るほうの要素を渡す）
export function tabify(container, store = container) {
    if (container.querySelector(':scope > .help-tabs-list')) return false;
    const children = [...container.children];
    const items = children.map(describe);
    const { groups } = groupItems(items);
    if (groups.length < 2) return false;
    injectStyle();

    const base = `help-tabs-${++uid}`;
    const list = document.createElement('div');
    list.className = 'help-tabs-list';
    list.setAttribute('role', 'tablist');
    list.setAttribute('aria-label', '遊び方の項目');
    container.append(list);

    const tabs = groups.map((group, i) => {
        const tab = document.createElement('button');
        tab.type = 'button';
        tab.className = 'help-tabs-tab';
        tab.id = `${base}-tab-${i}`;
        tab.textContent = group.label;
        tab.setAttribute('role', 'tab');
        tab.setAttribute('aria-controls', `${base}-panel-${i}`);
        list.append(tab);

        const panel = document.createElement('div');
        panel.className = 'help-tabs-panel';
        panel.id = `${base}-panel-${i}`;
        panel.tabIndex = 0;
        panel.setAttribute('role', 'tabpanel');
        panel.setAttribute('aria-labelledby', tab.id);
        group.items.forEach(index => {
            // タブと同じ文の見出しは、読み上げ用に残して見た目だけ隠す
            const { heading, label } = items[index];
            if (heading && text(heading) === label) heading.classList.add('help-tabs-sr');
            panel.append(children[index]);
        });
        container.append(panel);
        return tab;
    });

    const select = (index, { user = false, focus = false } = {}) => {
        tabs.forEach((tab, i) => {
            const on = i === index;
            tab.setAttribute('aria-selected', String(on));
            tab.tabIndex = on ? 0 : -1;
            document.getElementById(tab.getAttribute('aria-controls')).hidden = !on;
        });
        store.dataset[LABEL_KEY] = groups[index].label;
        if (focus) tabs[index].focus();
        // 下までスクロールしてから切り替えたとき、タブの並びを見える所へ戻す（見えていれば動かない）
        if (user) list.scrollIntoView({ block: 'nearest' });
    };

    list.addEventListener('click', event => {
        const index = tabs.indexOf(event.target.closest('.help-tabs-tab'));
        if (index >= 0) select(index, { user: true });
    });
    list.addEventListener('keydown', event => {
        const current = tabs.indexOf(document.activeElement);
        if (current < 0) return;
        const next = { ArrowRight: current + 1, ArrowLeft: current - 1, Home: 0, End: tabs.length - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        select((next + tabs.length) % tabs.length, { user: true, focus: true });
    });

    // 中身が入れ替わっても、前に選んでいたタブを開く
    const previous = groups.findIndex(group => group.label === store.dataset[LABEL_KEY]);
    select(Math.max(0, previous));
    return true;
}

// data-help-tabs の入れ物をタブにし、中身が入れ替わったらまたタブにする
export function watch(container) {
    const observer = new MutationObserver(() => {
        observer.disconnect();
        tabify(container);
        observer.observe(container, { childList: true });
    });
    tabify(container);
    observer.observe(container, { childList: true });
    return () => observer.disconnect();
}

// 遊び方もほかのシート（捨て札など）も、同じ入れ物に実行時に入れるゲーム向け
// 入れ物に data-help-tabs-host を付け、遊び方の中身だけを <div data-help-tabs>…</div> で包んで入れる。
// 中身が入れ替わるたびに、中の data-help-tabs の要素だけをタブにする（印のないシートはそのまま）
// 遊び方の要素は開くたびに作り直されるので、選んだタブは入れ物のほうに覚える
export function host(container, apply = tabify) {
    const run = () => container.querySelectorAll('[data-help-tabs]').forEach(el => apply(el, container));
    const observer = new MutationObserver(run);
    run();
    observer.observe(container, { childList: true });
    return () => observer.disconnect();
}

// 見た目はゲームの色の変数（--accent・--text・--muted・--panel-line・--line）に合わせる。なければ文字の色から作る
const STYLE = `
.help-tabs-list { display: flex; flex-wrap: wrap; gap: 2px 4px; margin: 4px 0 12px; padding: 0;
    border-bottom: 1px solid var(--panel-line, var(--line, rgba(128, 128, 128, 0.35))); }
.help-tabs-tab { appearance: none; margin: 0 0 -1px; padding: 6px 12px; min-height: 44px; border: 0;
    border-bottom: 3px solid transparent; border-radius: 6px 6px 0 0; background: none;
    font: inherit; font-size: 0.92em; line-height: 1.3; color: var(--muted, inherit); cursor: pointer; }
.help-tabs-tab[aria-selected="true"] { color: var(--text, inherit); font-weight: bold;
    border-bottom-color: var(--accent, currentColor); }
.help-tabs-tab:focus-visible, .help-tabs-panel:focus-visible { outline: 2px solid var(--accent, currentColor); outline-offset: -2px; }
.help-tabs-panel[hidden] { display: none; }
.help-tabs-panel > :first-child, .help-tabs-panel > .help-tabs-sr + *, .help-tabs-panel > :first-child > .help-tabs-sr + * { margin-top: 0; }
.help-tabs-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden;
    clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
`;

function injectStyle() {
    if (document.getElementById('help-tabs-style')) return;
    const style = document.createElement('style');
    style.id = 'help-tabs-style';
    style.textContent = STYLE;
    document.head.append(style);
}

// 画面のないところ（node のテスト）では何もしない
if (typeof document !== 'undefined') {
    document.querySelectorAll('[data-help-tabs]').forEach(watch);
    document.querySelectorAll('[data-help-tabs-host]').forEach(el => host(el));
}
