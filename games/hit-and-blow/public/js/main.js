/**
 * 画面（タイトル・プレイ中・結果）と入力
 * 画面はビューだけを見て描く。操作はコントローラーの send() に送る（ローカルもオンラインも同じ形）
 */

import LocalGameController from './game-controller.js';
import { COLOR_NAMES, LEVELS, LENGTHS, MAX_COLORS, codeError, configOf, customOf, normalizeLevel } from './game.js';
import { feedbackHtml, guessRowHtml, holeHtml, pegHtml } from './view-parts.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult, currentUser } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import * as storage from './storage.js';
import { renderHelpPictures } from './help-pictures.js';
import { notifyBrokenSave } from './safe-storage.js';

const RESULT_DELAY_MS = 900;   // 最後の行を見せてから、結果を出すまで
const MESSAGE_MS = 2600;       // 断りなどの一時の表示

const $ = selector => document.querySelector(selector);
const escapeHtml = text => String(text).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function loadSettings() {
    const saved = storage.load('settings', {});
    return {
        mode: saved.mode === 'duel' ? 'duel' : 'solo', level: normalizeLevel(saved.level), lie: saved.lie === true,
        // 0・'auto' は難しさどおり
        length: LENGTHS.includes(saved.length) ? saved.length : 0,
        repeat: ['on', 'off'].includes(saved.repeat) ? saved.repeat : 'auto'
    };
}

const app = {
    scene: 'title',
    controller: null,
    view: null,
    settings: loadSettings(),
    input: [],          // 入れている途中の並び（空きは null）
    cursor: 0,          // 次に色が入る枠
    memoMode: false,
    memo: [],           // 色ごとのメモ（0：なし・1：使わない・2：使う）
    hint: null,         // ヒントで示された並び
    lieTurn: 2,         // 出題のときに選ぶ、嘘をつく回（0 はつかない）
    pass: false,        // 1台で交代するとき、画面を隠している
    flash: null,        // 一時の表示
    flashTimer: null,
    resultTimer: null
};

const hotSeat = () => Boolean(app.controller) && !app.controller.isOnline && app.view?.mode === 'duel';
const nameOf = (view, seat) => view.players[seat]?.name ?? '';
const watching = (view) => view?.viewer === null; // オンラインで観戦している
const describe = (config) => `${config.colors}色・${config.length}個・${config.repeat ? '同じ色あり' : '同じ色なし'}・${config.tries}回`;
const emptyMemo = () => Array(MAX_COLORS).fill(0);

// ===== 画面の切り替え =====

function showScene(scene) {
    app.scene = scene;
    $('#screen-title').hidden = scene !== 'title';
    $('#screen-game').hidden = scene !== 'game';
    if (scene === 'title') renderTitle();
}

function renderTitle() {
    for (const button of document.querySelectorAll('#mode-select button')) {
        button.classList.toggle('on', button.dataset.value === app.settings.mode);
    }
    for (const button of document.querySelectorAll('#level-select button')) {
        button.classList.toggle('on', button.dataset.value === app.settings.level);
    }
    for (const button of document.querySelectorAll('#lie-select button')) {
        button.classList.toggle('on', (button.dataset.value === 'on') === app.settings.lie);
    }
    for (const [id, value] of [['#length-select', app.settings.length], ['#repeat-select', app.settings.repeat]]) {
        for (const button of document.querySelectorAll(`${id} button`)) {
            const on = button.dataset.value === String(value);
            button.classList.toggle('on', on);
            button.setAttribute('aria-pressed', String(on));
        }
    }
    $('#level-desc').textContent = describe(configOf(app.settings.level, customSettings())) + (app.settings.lie ? '・答えの嘘が1回まで' : '');
    $('#resume-button').hidden = !LocalGameController.peekSaved();
    $('#start-button').className = $('#resume-button').hidden ? 'btn btn-primary' : 'btn btn-secondary'; // 途中の対局があるときは「続きから」が主
    $('#online-button').hidden = !online.available;
    renderTitleArt();
}

// タイトルの絵：実際のゲームと同じ駒と、計算したヒントの行
function renderTitleArt() {
    const rows = [
        { code: [0, 1, 2, 3], hit: 1, blow: 2 },
        { code: [3, 1, 0, 4], hit: 2, blow: 1 },
        { code: [3, 1, 0, 2], hit: 4, blow: 0 }
    ];
    $('#title-art').innerHTML = `<div class="art-board">${rows.map((guess, i) => guessRowHtml(guess, { solved: guess.hit === 4, index: i + 1 })).join('')}</div>`;
}

function startGame(setup) {
    beginGame(new LocalGameController(setup, {
        onUpdate: () => update(),
        onError: (message) => {
            music.play('error');
            flash(message);
        }
    }));
}

// ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(controller) {
    clearTimeout(app.resultTimer);
    if (app.controller !== controller) app.controller?.stop();
    app.controller = controller;
    app.view = null;
    app.input = [];
    app.cursor = 0;
    app.hint = null;
    app.memoMode = false;
    app.memo = Array.isArray(controller.memo) && controller.memo.length === MAX_COLORS ? controller.memo.slice() : emptyMemo();
    app.pass = false;
    closeDialogs();
    showScene('game');
    update();
}

function closeDialogs() {
    for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
}

// タイトルで選んだ個数と同じ色（難しさと違うものだけ）
function customSettings() {
    const { level, length, repeat } = app.settings;
    return customOf(level, { length, repeat: { on: true, off: false }[repeat] });
}

function newSetup() {
    const { level, lie } = app.settings;
    const custom = customSettings();
    if (app.settings.mode === 'duel') return { players: [{ name: 'プレイヤーA' }, { name: 'プレイヤーB' }], level, lie, ...custom };
    return { players: [{ name: currentUser() || 'あなた' }], level, lie, ...custom };
}

function goHome() {
    clearTimeout(app.resultTimer);
    // オンライン対戦は、確かめてから部屋を出る
    if (app.controller?.isOnline) return online.confirmLeave();
    app.controller?.stop();
    app.controller = null;
    closeDialogs();
    showScene('title');
}

// ===== オンライン対戦（入口とロビーは netplay-lobby.js の画面） =====

const online = new NetplayLobby({
    title: 'ヒット&ブロー',
    game: GAME,
    serverUrl: getServerUrl(),
    allowCpu: false,
    minPlayers: 2,
    maxPlayers: 2,
    settings: [
        { key: 'level', label: '難しさ', options: Object.entries(LEVELS).map(([value, c]) => ({ value, label: c.label })) },
        { key: 'lie', label: '1回だけ嘘', options: [{ value: false, label: 'なし' }, { value: true, label: 'あり' }] },
        { key: 'length', label: '個数', options: [{ value: 0, label: '難しさどおり' }, ...LENGTHS.map(n => ({ value: n, label: `${n}個` }))] },
        { key: 'repeat', label: '同じ色', options: [{ value: 'auto', label: '難しさどおり' }, { value: 'on', label: 'あり' }, { value: 'off', label: 'なし' }] }
    ],
    onStart: (controller) => beginGame(controller),
    onUpdate: () => update(),
    onError: (message) => {
        music.play('error');
        flash(message);
    },
    onExit: () => {
        app.controller = null;
        clearTimeout(app.resultTimer);
        closeDialogs();
        showScene('title');
    }
});

// ===== 更新 =====

function update() {
    if (!app.controller) return;
    const previous = app.view;
    const view = app.controller.getView();
    app.view = view;

    const legChanged = previous && view.legIndex !== previous.legIndex;
    if (legChanged) {
        app.input = [];
        app.cursor = 0;
        app.hint = null;
        app.memo = emptyMemo();
        app.controller.setMemo?.(app.memo);
        showLegEnd(previous, view);
    } else if (previous && view.commandCount !== previous.commandCount) {
        app.hint = null;
    }
    if (hotSeat() && view.phase !== 'end' && (!previous || legChanged || view.current !== previous.current)) showPass(view);

    render(view);

    if (previous && !watching(view) && view.current === view.viewer && previous.current !== view.viewer && !hotSeat() && view.phase !== 'end') music.play('turn');
    if (view.phase === 'end' && !(previous && previous.phase === 'end')) onEnd(view);
}

// ===== 描画 =====

function render(view) {
    const config = view.config;
    const mine = view.current === view.viewer;
    const ended = view.phase === 'end';
    const guessing = view.phase === 'guess';
    const solo = view.mode === 'solo';

    // 上の帯：回数と、出題か回答か
    $('#status').textContent = ended ? '終了'
        : solo ? `${view.leg.guesses.length} / ${config.tries} 回`
            : `${view.legIndex + 1}回戦 ${guessing ? `${view.leg.guesses.length} / ${config.tries} 回` : '出題'}`;
    $('#hint').hidden = !solo || ended;
    // 観戦者には、操作のボタンを出さない
    $('#memo-toggle').hidden = watching(view);
    for (const button of document.querySelectorAll('[data-action="again"]')) button.hidden = watching(view);
    $('#memo-toggle').setAttribute('aria-pressed', String(app.memoMode));

    renderHistory(view);

    const acting = mine && !ended;
    const choosingLie = acting && view.lie && view.phase === 'setCode';
    $('#lie-row').hidden = !choosingLie;
    if (choosingLie) renderLieTurn(config);
    $('#input-line').hidden = !acting;
    $('#palette').hidden = !acting;
    if (acting) {
        renderInput(view);
        renderPalette(view);
    }

    // 答え：出題した人には（回答中も）見せる。終わったら全員に。ヒントを出したときは、その並びを同じ場所に出す
    const secret = view.leg.secret;
    const secretRow = $('#secret-row');
    const shown = acting ? app.hint?.code : secret;
    const label = acting ? 'ヒント' : ended ? '答え' : '出題した並び';
    secretRow.hidden = !shown;
    if (shown) secretRow.innerHTML = `<span class="secret-label">${label}</span><span class="hpegs">${shown.map(color => pegHtml(color)).join('')}</span>`;

    $('#message').textContent = app.flash ?? defaultMessage(view, acting);
    $('#end-bar').hidden = !ended;
}

function renderLieTurn(config) {
    if (app.lieTurn > config.tries) app.lieTurn = 2;
    $('#lie-turn').innerHTML = Array.from({ length: config.tries + 1 }, (_, n) =>
        `<option value="${n}"${n === app.lieTurn ? ' selected' : ''}>${n === 0 ? 'つかない' : `${n}回目`}</option>`).join('');
}

// 回が終わったあとに、どこが嘘だったかを伝える文（嘘なしの対局は空）
function lieText(view, leg) {
    if (!view.lie) return '';
    const i = leg.guesses.findIndex(g => g.truth);
    if (i >= 0) {
        const { hit, blow } = leg.guesses[i].truth;
        return `${i + 1}回目の答えが嘘でした（本当はヒット${hit}・ブロー${blow}）`;
    }
    return leg.lieAt === 0 ? '嘘はつきませんでした' : '嘘の回の前に終わったので、嘘はありませんでした';
}

function defaultMessage(view, acting) {
    if (view.phase === 'end') return '';
    if (acting) {
        if (app.memoMode) return 'メモ：色を押して、使わない・使うの印を付けます';
        if (view.phase === 'setCode') return '答えにする並びを決めてください';
        if (view.lie) return '答えのどれか1回は、嘘かもしれません';
        return view.mode === 'duel' ? `${nameOf(view, view.leg.maker)}さんの並びを当てます` : '';
    }
    if (watching(view)) return `観戦中：${nameOf(view, view.current)}さんが${view.phase === 'setCode' ? '出題しています' : '考えています'}`;
    if (view.phase === 'setCode') return `${nameOf(view, view.leg.maker)}さんが出題しています`;
    // 出題した人には、選んだ嘘の回を示す
    const lie = view.leg.lieAt ? `（嘘は${view.leg.lieAt}回目）` : '';
    return `${nameOf(view, view.leg.guesser)}さんが考えています${lie}`;
}

function flash(text) {
    app.flash = text;
    clearTimeout(app.flashTimer);
    app.flashTimer = setTimeout(() => {
        app.flash = null;
        if (app.view) $('#message').textContent = defaultMessage(app.view, app.view.current === app.view.viewer && app.view.phase !== 'end');
    }, MESSAGE_MS);
    if (app.view) $('#message').textContent = text;
}

function renderHistory(view) {
    const { config } = view;
    const history = $('#history');
    history.style.setProperty('--rows', config.tries);
    history.style.setProperty('--len', config.length);
    const last = view.leg.guesses.length - 1;
    const rows = [];
    for (let i = 0; i < config.tries; i++) {
        const guess = view.leg.guesses[i];
        if (guess) {
            rows.push(guessRowHtml(guess, { solved: guess.hit === config.length, fresh: i === last, index: i + 1, list: true }));
        } else {
            const holes = Array.from({ length: config.length }, () => holeHtml()).join('');
            rows.push(`<div class="hrow empty" role="listitem"><span class="hnum">${i + 1}</span><span class="hpegs">${holes}</span><span class="fb"></span></div>`);
        }
    }
    history.innerHTML = rows.join('');
}

function renderInput(view) {
    const { config } = view;
    while (app.input.length < config.length) app.input.push(null);
    app.input.length = config.length;
    $('#guess-row').style.setProperty('--len', config.length);
    $('#guess-row').innerHTML = app.input.map((color, i) => {
        const peg = color === null ? holeHtml() : pegHtml(color);
        return `<button type="button" class="slot${i === app.cursor ? ' cursor' : ''}" data-slot="${i}" aria-label="${i + 1}番目${color === null ? '（空き）' : `：${COLOR_NAMES[color]}`}">${peg}</button>`;
    }).join('');
    const full = app.input.every(color => color !== null);
    $('#submit').disabled = !full;
    $('#submit').textContent = view.phase === 'setCode' ? '出題' : '決定';
    $('#erase').disabled = app.input.every(color => color === null);
}

function renderPalette(view) {
    const { config } = view;
    const recommended = app.hint ? app.hint.code[app.cursor] : null;
    $('#palette').classList.toggle('memo-mode', app.memoMode);
    $('#palette').style.setProperty('--ncolors', config.colors);
    $('#palette').innerHTML = Array.from({ length: config.colors }, (_, color) => {
        const used = !config.repeat && app.input.includes(color);
        const cls = ['pal', app.memo[color] === 1 ? 'memo-no' : '', app.memo[color] === 2 ? 'memo-yes' : '', used ? 'used' : '', recommended === color ? 'recommended' : ''].filter(Boolean).join(' ');
        return pegHtml(color, { tag: 'button', cls, attrs: `data-color="${color}"` });
    }).join('');
}

// ===== 入力 =====

function nextEmpty(from) {
    for (let step = 1; step <= app.input.length; step++) {
        const i = (from + step) % app.input.length;
        if (app.input[i] === null) return i;
    }
    return null;
}

function pickColor(color) {
    const view = app.view;
    if (!view || view.current !== view.viewer || view.phase === 'end') return;
    if (app.memoMode) {
        app.memo[color] = (app.memo[color] + 1) % 3;
        app.controller.setMemo?.(app.memo);
        music.play('select');
        renderPalette(view);
        return;
    }
    if (app.input.every(c => c !== null)) {
        music.play('error');
        flash('枠がそろっています。「決定」か、外したい枠を押してください');
        return;
    }
    if (!view.config.repeat && app.input.includes(color)) {
        music.play('error');
        flash('同じ色は使えません');
        return;
    }
    const slot = app.input[app.cursor] === null ? app.cursor : nextEmpty(app.cursor);
    app.input[slot] = color;
    const next = nextEmpty(slot);
    app.cursor = next ?? slot;
    music.play('select');
    renderInput(view);
    renderPalette(view);
}

function pickSlot(index) {
    const view = app.view;
    if (!view || view.current !== view.viewer || view.phase === 'end') return;
    if (app.input[index] !== null) {
        app.input[index] = null;
        music.play('cancel');
    } else {
        music.play('select');
    }
    app.cursor = index;
    renderInput(view);
    renderPalette(view);
}

function erase() {
    const view = app.view;
    if (!view) return;
    for (let i = app.input.length - 1; i >= 0; i--) {
        if (app.input[i] !== null) {
            app.input[i] = null;
            app.cursor = i;
            music.play('cancel');
            break;
        }
    }
    renderInput(view);
    renderPalette(view);
}

function submit() {
    const view = app.view;
    if (!view || view.current !== view.viewer || view.phase === 'end') return;
    const error = codeError(app.input, view.config);
    if (error) {
        music.play('error');
        flash(error);
        return;
    }
    const type = view.phase === 'setCode' ? 'setCode' : 'guess';
    const code = app.input.slice();
    app.input = [];
    app.cursor = 0;
    const command = type === 'setCode' && view.lie ? { type, code, lie: app.lieTurn } : { type, code };
    if (app.controller.send(command)) {
        if (type === 'setCode') app.lieTurn = 2;
        app.hint = null;
        music.play('place');
    } else if (!app.controller.isOnline) {
        app.input = code;
        renderInput(app.view);
    }
}

function showHint() {
    const view = app.view;
    if (!view || view.mode !== 'solo' || view.phase === 'end') return;
    const move = app.controller.hint?.();
    if (!move) return;
    app.hint = move;
    music.play('notify');
    render(view);
}

function toggleMemo() {
    app.memoMode = !app.memoMode;
    music.play('select');
    if (app.view) render(app.view);
}

// ===== 1台で交代するときの画面隠し =====

function showPass(view) {
    app.pass = true;
    const maker = nameOf(view, view.leg.maker);
    const guesser = nameOf(view, view.leg.guesser);
    if (view.phase === 'setCode') {
        $('#pass-title').textContent = `${maker}さんが出題します`;
        $('#pass-text').textContent = `${guesser}さんは画面を見ないでください`;
    } else {
        $('#pass-title').textContent = `${guesser}さんの番です`;
        $('#pass-text').textContent = `${maker}さんは、端末を${guesser}さんに渡してください`;
    }
    $('#pass').hidden = false;
}

function hidePass() {
    app.pass = false;
    $('#pass').hidden = true;
    music.play('select');
}

// ===== 回の終わり・結果 =====

function showLegEnd(previous, view) {
    const leg = view.legs[previous.legIndex];
    const guesser = nameOf(view, leg.guesser);
    const text = leg.solved ? `${leg.guesses.length}回で当てました` : '当てられませんでした';
    openNote(`${previous.legIndex + 1}回戦 終了`,
        `<p>${escapeHtml(guesser)}さんは、${text}。</p>` +
        // 観戦者には、答えは終局まで届かない
        (leg.secret ? `<div class="answer"><span class="secret-label">答え</span><span class="hpegs">${leg.secret.map(c => pegHtml(c)).join('')}</span></div>` +
            (view.lie ? `<p>${lieText(view, leg)}。</p>` : '') : '') + `<p>次は、出題と回答を交代します。</p>`);
    music.play(leg.solved ? 'gain' : 'notify');
}

function openNote(title, html) {
    $('#note-title').textContent = title;
    $('#note-body').innerHTML = html;
    const dialog = $('#note');
    if (!dialog.open) dialog.showModal();
}

function onEnd(view) {
    const result = view.result;
    const mineWon = result.winners.includes(view.viewer);
    const solo = view.mode === 'solo';
    music.play(solo ? (mineWon ? 'win' : 'lose') : (hotSeat() || watching(view) || mineWon ? 'win' : 'lose'));
    if (solo && !app.controller.isOnline) recordLocalResult(view);
    clearTimeout(app.resultTimer);
    const controller = app.controller;
    app.resultTimer = setTimeout(() => {
        if (app.controller !== controller || app.view?.phase !== 'end') return;
        if ($('#note').open) $('#note').close(); // 「1回戦 終了」を読んだまま、相手が先に決着させたとき
        showResult();
    }, RESULT_DELAY_MS);
}

// 最少の回数は、嘘あり・変えた個数・変えた同じ色を分けて覚える
const bestKey = (view) => {
    const { length, repeat } = view.custom ?? {};
    return `${view.level}${view.lie ? '-lie' : ''}${length ? `-len${length}` : ''}${repeat === undefined ? '' : repeat ? '-same' : '-unique'}`;
};

// 1人用の結果を、ログインしている人の記録に送る。2人対戦（1台）は誰の記録か分からないので送らない。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）。最少の回数は、難しさごとに端末に覚える
function recordLocalResult(view) {
    const controller = app.controller;
    const won = view.result.winners.includes(0);
    recordResult({ game: GAME, id: `${GAME}-${controller.setup.seed}`, outcome: won ? 'win' : 'loss' });
    const best = storage.load('best', {});
    const tries = view.result.tries[0];
    if (won && (!best[bestKey(view)] || tries < best[bestKey(view)])) {
        best[bestKey(view)] = tries;
        storage.save('best', best);
    }
}

function showResult() {
    const view = app.view;
    if (!view?.result) return;
    const result = view.result;
    const solo = view.mode === 'solo';
    const answers = view.legs.filter(leg => leg.secret).map((leg, i) => `<div class="answer"><span class="secret-label">${solo ? '答え' : `${i + 1}回戦の答え`}</span><span class="hpegs">${leg.secret.map(c => pegHtml(c)).join('')}</span></div>` +
        (view.lie ? `<p class="sheet-sub">${lieText(view, leg)}</p>` : '')).join('');
    let title;
    let body;
    if (solo) {
        const won = result.winners.includes(0);
        title = won ? '正解' : '残念';
        const best = storage.load('best', {})[bestKey(view)];
        body = won
            ? `<p>${result.tries[0]}回で当てました。</p>${best ? `<p class="sheet-sub">${LEVELS[view.level].label}の最少は ${best}回です。</p>` : ''}`
            : `<p>${view.config.tries}回では当てられませんでした。</p>`;
    } else {
        const names = result.winners.map(seat => nameOf(view, seat));
        const draw = result.winners.length === 2;
        if (hotSeat() || watching(view)) title = draw ? '引き分け' : `${names[0]}さんの勝ち`;
        else title = draw ? '引き分け' : (result.winners.includes(view.viewer) ? '勝ち' : '負け');
        const lines = view.players.map((player, seat) => {
            const tries = result.tries[seat];
            return `<li><span>${escapeHtml(player.name)}</span><b>${tries === null ? '—' : (tries > view.config.tries ? '当てられず' : `${tries}回`)}</b></li>`;
        }).join('');
        body = `${result.abandoned ? '<p>相手が部屋を出ました。</p>' : ''}<ul class="tries-list">${lines}</ul>`;
    }
    $('#result-title').textContent = title;
    $('#result-body').innerHTML = `${body}${answers}`;
    const dialog = $('#result-dialog');
    if (!dialog.open) dialog.showModal();
}

function playAgain() {
    closeDialogs();
    if (app.controller?.isOnline) {
        online.rematch();
        return;
    }
    // タイトルの選びではなく、今の対局の人数と難しさで始める
    startGame(app.controller?.rematchSetup(app.settings.level) ?? newSetup());
}

// ===== 操作 =====

document.addEventListener('click', (event) => {
    const target = event.target;
    const color = target.closest('#palette [data-color]');
    if (color) return pickColor(Number(color.dataset.color));
    const slot = target.closest('#guess-row [data-slot]');
    if (slot) return pickSlot(Number(slot.dataset.slot));
    if (target.closest('#erase')) return erase();
    if (target.closest('#submit')) return submit();
    if (target.closest('#pass-ok')) return hidePass();

    const choice = target.closest('#mode-select button, #level-select button, #lie-select button, #length-select button, #repeat-select button');
    if (choice) {
        const group = { 'mode-select': 'mode', 'level-select': 'level', 'lie-select': 'lie', 'length-select': 'length', 'repeat-select': 'repeat' }[choice.parentElement.id];
        const value = choice.dataset.value;
        app.settings[group] = group === 'level' ? normalizeLevel(value) : group === 'lie' ? value === 'on' : group === 'length' ? Number(value) : value;
        storage.save('settings', app.settings);
        music.play('select');
        return renderTitle();
    }
    if (target.closest('#start-button')) {
        music.play('select');
        return startGame(newSetup());
    }
    if (target.closest('#resume-button')) {
        const saved = LocalGameController.loadSaved();
        if (saved) startGame(saved);
        else {
            notifyBrokenSave();
            renderTitle();
        }
        return;
    }
    if (target.closest('#online-button')) return online.open();

    const action = target.closest('[data-action]')?.dataset.action;
    if (!action) return;
    switch (action) {
        case 'help':
            app.controller?.pause();
            music.play('select');
            $('#help').showModal();
            break;
        case 'close-help':
            $('#help').close();
            break;
        case 'close-note':
            $('#note').close();
            break;
        case 'home':
            goHome();
            break;
        case 'hint':
            showHint();
            break;
        case 'memo':
            toggleMemo();
            break;
        case 'again':
            playAgain();
            break;
        case 'result':
            showResult();
            break;
        default:
    }
});

document.addEventListener('change', (event) => {
    if (event.target.id === 'lie-turn') app.lieTurn = Number(event.target.value);
});

// 遊び方を閉じたら（Esc でも）元の画面に戻す
$('#help').addEventListener('close', () => app.controller?.resume());

// ===== 起動 =====

preventZoom();
registerServiceWorker();
renderHelpPictures(document);
showScene('title');
online.boot();

// 確かめる口（ヘッドレス Chrome での確認用）
window.__app = { app, online, startGame, pickColor, submit };
