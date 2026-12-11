import { paintPlayIllustration } from './panel-art.js';
import { SETTING_OPTIONS, loadSettings, saveSettings } from './settings.js';
import { initSound } from './music.js';
import { showHelp } from './help.js';
import * as Motion from './motion/motion.js';

let titleElement;
let callbacks;
let started = false;

// タイトル画面を表示する（何度でも呼べる）。
// 「CPU対戦」で onSolo(settings)、「オンライン対戦」で onOnline(settings) を呼ぶ
export function showTitle({ onSolo, onOnline }) {
    callbacks = { solo: onSolo, online: onOnline };
    started = false;
    const settings = loadSettings();

    const fieldset = (option) => `
        <fieldset class="setting">
            <legend>${option.label}</legend>
            ${option.choices.map(choice => `
                <label>
                    <input type="radio" name="${option.key}" value="${choice.value}"
                        ${settings[option.key] === choice.value ? 'checked' : ''}>
                    <span>${choice.label}</span>
                </label>
            `).join('')}
        </fieldset>
    `;
    // 難易度は1行、サウンド（BGM と効果音をまとめて ON/OFF）はその下
    const [difficulty, ...toggles] = SETTING_OPTIONS;
    const settingGroups = `${fieldset(difficulty)}<div class="setting-row">${toggles.map(fieldset).join('')}</div>`;

    titleElement = document.createElement('div');
    titleElement.id = 'screen-title';
    titleElement.innerHTML = `
        <div class="title-content">
            <h1 class="title-text">パネルでポン</h1>
            <figure class="title-illustration">
                <canvas aria-label="パネルを指で横に動かし、同じ色を3つそろえて消すところ"></canvas>
                <figcaption>同じ色を縦か横に3つ以上並べると消える</figcaption>
            </figure>
            <div class="settings">${settingGroups}</div>
            <div class="start-buttons">
                <button type="button" class="start-button" data-mode="solo">CPU対戦</button>
                <button type="button" class="start-button online" data-mode="online">オンライン対戦</button>
            </div>
            <div class="title-links">
                <button type="button" id="open-help-title" class="icon-btn" data-action="help" aria-label="遊び方・操作方法" title="遊び方・操作方法"><svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.8 2.8 0 0 1 5.5.8c0 1.8-2.7 2.2-2.7 3.7"/><path d="M12 16.5h.01"/></svg></button>
                <a class="icon-btn portal-link" href="../" aria-label="ゲーム一覧" title="ゲーム一覧"><svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg></a>
                <a class="icon-btn feedback-link" href="../feedback/?game=panel-de-pon" target="_blank" rel="noopener" aria-label="要望・不具合" title="要望・不具合"><svg class="ico" viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M20 2H4c-1.1 0-1.99.9-1.99 2L2 22l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-7 12h-2v-2h2v2zm0-4h-2V6h2v4z"/></svg></a>
            </div>
        </div>
    `;
    document.body.appendChild(titleElement);
    paintPlayIllustration(titleElement.querySelector('.title-illustration canvas'));

    for (const button of titleElement.querySelectorAll('.start-button')) {
        button.addEventListener('click', () => start(button.dataset.mode));
    }
    titleElement.querySelector('[data-action=help]').addEventListener('click', () => showHelp());
}

function readSettings() {
    const settings = {};
    for (const option of SETTING_OPTIONS) {
        settings[option.key] = titleElement.querySelector(`input[name="${option.key}"]:checked`).value;
    }
    settings.bgm = settings.sound;
    return settings;
}

// mode は 'solo'（CPU 対戦） | 'online'（オンライン対戦）
function start(mode) {
    // フェードアウト中に再び押されても二重に開始しない
    if (started) return;
    started = true;
    initSound(); // ユーザー操作の処理中でないと音を鳴らせるようにならない
    const settings = readSettings();
    saveSettings(settings);

    // フェードアウトしてから開始（長さは CSS の transition と同じく、動きの速さに合わせる）
    const element = titleElement;
    element.style.pointerEvents = 'none';
    element.style.opacity = '0';
    setTimeout(() => {
        element.remove();
        callbacks[mode](settings);
    }, Motion.ms(500));
}
