// 入口のページの設定のダイアログ（右上の歯車）。マークアップとスタイルは build-site.mjs が HTML に書き出す
// 設定：ログイン（今の状態と、ログイン・記録・ログアウト。実際の処理は stats.js のボタンを押す）、横並びの欄の表示、サウンドの初期値
// 値は settings-model.js が localStorage に保存する（変えたらすぐ効く。page.js が欄を、各ゲームの音のエンジンが初期値を読む）
import { currentUser } from './user-stats.js';
import { sharedSettings, SHELVES } from './settings-model.js';

const $ = (id) => document.getElementById(id);
const open = $('settings-open');
const dialog = $('settings-dialog');
const settings = sharedSettings();

const shelfInputs = SHELVES.map(({ id }) => ({ id, input: document.querySelector(`input[data-shelf="${id}"]`) }));
const soundInputs = [...document.querySelectorAll('input[name="sound-default"]')];

const renderAccount = () => {
    const user = currentUser();
    $('settings-account-state').textContent = user ? `${user} さんでログイン中` : 'ログインしていません';
    $('settings-login').hidden = Boolean(user);
    $('settings-stats').hidden = !user;
    $('settings-logout').hidden = !user;
};

const renderSettings = () => {
    const value = settings.get();
    for (const { id, input } of shelfInputs) input.checked = value.shelves[id];
    for (const input of soundInputs) input.checked = input.value === value.soundDefault;
};

for (const { id, input } of shelfInputs) {
    input.addEventListener('change', () => settings.set({ shelves: { [id]: input.checked } }));
}
for (const input of soundInputs) {
    input.addEventListener('change', () => { if (input.checked) settings.set({ soundDefault: input.value }); });
}
// 変わったら、一覧の欄（page.js）に知らせる（同じタブの localStorage の変更は storage では届かない）
settings.subscribe(() => document.dispatchEvent(new CustomEvent('portal-settings')));

// ログイン・記録・ログアウトの実際の処理は stats.js のボタンに任せる（名前の入力のダイアログなどが、そのまま使える）
// 別のダイアログを開くときは、設定を閉じてから押す（閉じたときの焦点は、押したボタンの側が決める）
const through = (id) => () => {
    dialog.close();
    $(id).click();
};
$('settings-login').addEventListener('click', through('login-open'));
$('settings-stats').addEventListener('click', through('stats-open'));
$('settings-logout').addEventListener('click', () => $('logout').click());
// ログイン・ログアウト（stats.js が知らせる）、ほかのタブでの名前の変更
document.addEventListener('portal-account', renderAccount);
window.addEventListener('storage', (event) => {
    if (event.key?.startsWith('netplay.')) renderAccount();
    else if (event.key === 'asobiba.settings' || event.key === 'asobiba.default-sound') renderSettings();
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
