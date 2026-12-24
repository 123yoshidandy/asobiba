// 入口のページの設定のダイアログ（右上の歯車）。マークアップとスタイルは build-site.mjs が HTML に書き出す
// 設定：ログイン（今の状態と、ログイン・記録・ログアウト。ログアウト以外の実際の処理は stats.js のボタンを押す）、名前を変える（記録の引き継ぎ）、横並びの欄の表示、サウンドの初期値、BGM と効果音の大きさ
// 値は settings-model.js が localStorage に保存する（変えたらすぐ効く。page.js が欄を、各ゲームの音のエンジンが初期値を読む）
import { currentUser, flushResults, login, normalizeName, pendingResults, resolveStatsUrl } from './user-stats.js';
import { renameAccount, sharedSettings, SHELVES, SOUND_VOLUMES } from './settings-model.js';
import './backup-view.js';

const $ = (id) => document.getElementById(id);
const open = $('settings-open');
const dialog = $('settings-dialog');
const settings = sharedSettings();

const shelfInputs = SHELVES.map(({ id }) => ({ id, input: document.querySelector(`input[data-shelf="${id}"]`) }));
const rememberInput = document.querySelector('input[data-remember-filters]');
const cardInfoInput = document.querySelector('input[data-card-info]');
const soundInputs = [...document.querySelectorAll('input[name="sound-default"]')];

// BGM と効果音の大きさ：サウンドの初期値のすぐ下に足す（小・中・大を1行に並べる）
const volumeSection = (name, legend, note = '') => {
    const section = document.createElement('fieldset');
    section.className = 'settings-section';
    section.innerHTML = `
    <legend>${legend}</legend>
    <div style="display: flex; gap: 12px">${SOUND_VOLUMES.map(({ id, label }) => `
        <label class="settings-row" style="flex: 1; border-bottom: 0"><input type="radio" name="${name}" value="${id}">${label}</label>`).join('')}
    </div>${note ? `
    <p class="settings-note">${note}</p>` : ''}`;
    return section;
};
soundInputs[0].closest('fieldset').after(
    volumeSection('bgmVolume', 'BGM の大きさ'),
    volumeSection('effectsVolume', '効果音の大きさ', 'どのゲームにも効きます。開いているゲームには、次に開いたときから効きます')
);
const volumeInputs = [...document.querySelectorAll('input[name="bgmVolume"], input[name="effectsVolume"]')];

// 「名前を変える」：ログインのすぐ下に、入力欄とボタンを足す（ログインしているときだけ表示。マークアップは settings.js が作る）
const renameSection = document.createElement('section');
renameSection.className = 'settings-section';
renameSection.hidden = true;
renameSection.setAttribute('aria-labelledby', 'settings-rename-title');
renameSection.innerHTML = `
    <h3 id="settings-rename-title">名前を変える（記録を引き継ぐ）</h3>
    <p class="settings-note">いまの記録（成績・お気に入り・遊んだ履歴）を、新しい名前へ移します。ほかの端末は、新しい名前でログインし直してください。相手ごとの成績は、相手の側では前の名前のまま残ります。</p>
    <form class="settings-account" id="settings-rename-form" autocomplete="off">
        <input type="text" id="settings-rename-name" maxlength="12" placeholder="新しい名前（12文字まで）" aria-label="新しい名前" enterkeyhint="done" style="flex: 1 1 10em; min-width: 0; min-height: 44px; font-size: 16px">
        <button type="submit" id="settings-rename-submit" class="tool primary">名前を変える</button>
    </form>
    <p class="settings-note" id="settings-rename-message" role="status" aria-live="polite" hidden></p>`;
$('settings-account-title').closest('section').after(renameSection);
const renameName = $('settings-rename-name');
const renameMessage = $('settings-rename-message');
const showRename = (text) => {
    renameMessage.textContent = text;
    renameMessage.hidden = !text;
};

$('settings-rename-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const from = currentUser();
    const to = normalizeName(renameName.value);
    if (!from) return;
    if (!to) { showRename('新しい名前を入れてください'); return; }
    if (to === from) { showRename('いまの名前と同じです'); return; }
    if (!confirm(`いまの記録を「${to}」へ移します。よろしいですか？\nほかの端末は、新しい名前でログインし直してください。`)) return;
    const submit = $('settings-rename-submit');
    submit.disabled = true;
    showRename('記録を移しています…');
    const result = await renameAccount({ from, to, url: resolveStatsUrl(), fetchImpl: globalThis.fetch?.bind(globalThis), flush: flushResults, pending: pendingResults });
    submit.disabled = false;
    if (!result.ok) { showRename(result.message); return; }
    login(result.name);
    renameName.value = '';
    showRename(result.moved ? `名前を「${result.name}」に変えて、記録を移しました` : `名前を「${result.name}」に変えました（移す記録はありませんでした）`);
    // stats.js が、記録の画面・お気に入りを新しい名前で読み直す
    document.dispatchEvent(new CustomEvent('portal-renamed'));
    renderAccount();
});

const renderAccount = () => {
    const user = currentUser();
    renameSection.hidden = !user;
    $('settings-account-state').textContent = user ? `${user} さんでログイン中` : 'ログインしていません';
    $('settings-login').hidden = Boolean(user);
    $('settings-stats').hidden = !user;
    $('settings-logout').hidden = !user;
};

const renderSettings = () => {
    const value = settings.get();
    for (const { id, input } of shelfInputs) input.checked = value.shelves[id];
    for (const input of soundInputs) input.checked = input.value === value.soundDefault;
    for (const input of volumeInputs) input.checked = input.value === value[input.name];
    if (rememberInput) rememberInput.checked = value.rememberFilters;
    if (cardInfoInput) cardInfoInput.checked = value.cardInfo;
};

for (const { id, input } of shelfInputs) {
    input.addEventListener('change', () => settings.set({ shelves: { [id]: input.checked } }));
}
rememberInput?.addEventListener('change', () => settings.set({ rememberFilters: rememberInput.checked }));
cardInfoInput?.addEventListener('change', () => settings.set({ cardInfo: cardInfoInput.checked }));
for (const input of soundInputs) {
    input.addEventListener('change', () => { if (input.checked) settings.set({ soundDefault: input.value }); });
}
for (const input of volumeInputs) {
    input.addEventListener('change', () => { if (input.checked) settings.set({ [input.name]: input.value }); });
}
// 変わったら、一覧の欄（page.js）に知らせる（同じタブの localStorage の変更は storage では届かない）
settings.subscribe(() => document.dispatchEvent(new CustomEvent('portal-settings')));

// ログイン・記録の実際の処理は stats.js のボタンに任せる（名前の入力のダイアログなどが、そのまま使える）。ログアウトは stats.js がこのダイアログのボタンに直接つなぐ
// 別のダイアログを開くときは、設定を閉じてから押す（閉じたときの焦点は、押したボタンの側が決める）
const through = (id) => () => {
    dialog.close();
    $(id).click();
};
$('settings-login').addEventListener('click', through('login-open'));
$('settings-stats').addEventListener('click', through('stats-open'));
// ログイン・ログアウト（stats.js が知らせる）、ほかのタブでの名前の変更
document.addEventListener('portal-account', renderAccount);
window.addEventListener('storage', (event) => {
    if (event.key?.startsWith('netplay.')) renderAccount();
    else if (['asobiba.settings', 'asobiba.default-sound', 'asobiba.volume-bgm', 'asobiba.volume-effects'].includes(event.key)) renderSettings();
});

open.addEventListener('click', () => {
    renderAccount();
    renderSettings();
    dialog.showModal();
    $('settings-close').focus();
});
// 閉じたら、開いた歯車のボタンに焦点を戻す（ログインなど、ほかのダイアログへ移るときは戻さない）
dialog.addEventListener('close', () => {
    if (!document.querySelector('dialog[open]')) open.focus();
});
$('settings-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (event) => { if (event.target === dialog) dialog.close(); });

renderAccount();
renderSettings();
