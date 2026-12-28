/**
 * 画面の進行：タイトル → ゲーム → 結果
 * ゲームの状態はコントローラーのビューだけを見て描く（オンライン対戦のコントローラーに差し替えられるように）
 */

import LocalGameController, { CPU_STEP_DELAY_MS } from './game-controller.js';
import BoardView, { PLAYER_COLORS, dieSvg } from './board-view.js';
import Game, { PAIRINGS, COLUMNS, COLUMN_LENGTH, MIN_PLAYERS, MAX_PLAYERS, blockReason, simulate } from './game.js';
import { createSaveSlot, notifyBrokenSave, saveStartSettings, loadStartSettings, guardStart } from './safe-storage.js';
import { createSeed } from './random.js';
import { normalizeLevel } from './cpu-player.js';
import { helpMarkup } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { recordResult, outcomeFromWinners, currentUser } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { mountLevelNote } from './cpu-levels.js';

mountLevelNote(globalThis.document?.querySelector?.('#cpu-level'));

const $ = id => document.getElementById(id);
const KEYS = { settings: 'cantstop.settings.v1', save: 'cantstop.save.v1' };
const START_KEY = `${KEYS.settings}.start`;
const CPU_NAMES = ['CPU1', 'CPU2', 'CPU3'];
const BLOCK_TEXT = { claimed: '取得済み', top: '頂上', runners: '3列使用中' };
const AUTO_DELAY_MS = 650;      // できることが 1 つだけのとき、自動で行うまでの間
const RESULT_DELAY_MS = 1400;
// 確かめるときだけ、URL の ?cpuDelay=ミリ秒 で CPU の間隔を縮められる
const CPU_DELAY = Number(new URLSearchParams(location.search).get('cpuDelay')) || undefined;

const store = {
    load(key) {
        try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
    },
    save(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* 保存できなくても遊べる */ }
    },
    remove(key) {
        try { localStorage.removeItem(key); } catch { /* 同上 */ }
    }
};

// 「続きから」の保存。保存するのはコントローラーの saveData()。再生できない保存は load() がよける
const saveSlot = createSaveSlot(KEYS.save, {
    replay: saved => Game.replay(saved.players, saved.options, saved.commands),
    isOver: local => local.game.isOver(),
    persist: local => local.saveData()
});

const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let settings = { count: 2, level: 'normal', ...store.load(KEYS.settings) };
settings.level = normalizeLevel(settings.level);
let scene = 'title';
let controller = null;
let view = null;
let seenSeq = 0;
let lastMove = null;      // 直前に進んだ組（ダイスを組に分けて見せる）
let rolling = false;      // 振ったばかり（ダイスを転がす演出）
let autoTimer = null;
let resultTimer = null;
let bannerTimer = null;
let hint = null;          // ヒント { key: 記録の長さ, command }（同じ場面の間だけ、描き直しても印を付ける）
let boardView = null;

// ---------- 画面の切り替え ----------

function showScene(name) {
    scene = name;
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
    if (name === 'title') renderTitle();
}

function renderTitle() {
    document.querySelectorAll('#player-count button').forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.count) === settings.count)));
    document.querySelectorAll('#cpu-level button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.level === settings.level)));
    $('resume').hidden = !saveSlot.peek();
    $('start').className = $('resume').hidden ? 'primary' : 'secondary'; // 途中の対局があるときは「続きから」が主
    $('online-button').hidden = !online.available;
}

// タイトルの絵：ゲームの途中の盤面（実際にありうる状態）
function drawTitleArt() {
    const progress = (entries) => Object.fromEntries(COLUMNS.map(c => [c, entries[c] ?? 0]));
    const claimed = Object.fromEntries(COLUMNS.map(c => [c, null]));
    claimed[4] = 0;
    const art = new BoardView($('title-art'));
    art.render({
        current: 1, claimed, runners: { 6: 8, 7: 9, 9: 6 },
        players: [
            { id: 0, progress: progress({ 4: COLUMN_LENGTH[4], 6: 3, 8: 6, 10: 2 }) },
            { id: 1, progress: progress({ 6: 5, 7: 6, 9: 4, 11: 2 }) },
            { id: 2, progress: progress({ 5: 5, 7: 8, 8: 3 }) }
        ]
    });
}

// ---------- ゲームの開始 ----------

// 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
function playAgain() {
    const used = loadStartSettings(START_KEY);
    const chosen = settings;
    if (used) {
        settings = { ...chosen, ...used };
        settings.level = normalizeLevel(settings.level);
    }
    try {
        startGame(newSetup());
    } finally {
        settings = chosen;
    }
}

function newSetup() {
    saveStartSettings(START_KEY, settings);
    const players = [{ name: currentUser() || 'あなた', isCPU: false }];
    for (let i = 1; i < settings.count; i++) players.push({ name: CPU_NAMES[i - 1], isCPU: true });
    return { players, options: { seed: createSeed() }, level: settings.level };
}

function startGame(setup) {
    let local;
    try {
        local = new LocalGameController({ ...setup, cpuDelay: CPU_DELAY }, { onUpdate, onError });
    } catch (error) {
        // 保存した記録が読めないときは、新しく始める
        console.warn(error);
        saveSlot.clear();
        local = new LocalGameController({ ...newSetup(), cpuDelay: CPU_DELAY }, { onUpdate, onError });
    }
    beginGame(local);
}

// ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
function beginGame(next) {
    if (controller !== next) controller?.stop();
    resultTimer?.();
    autoTimer?.();
    if ($('result-dialog').open) $('result-dialog').close();
    hideBanner();
    controller = next;
    hint = null;
    view = controller.getView();
    seenSeq = view.eventSeq;
    lastMove = [...view.events].reverse().find(e => e.type === 'move') ?? null;
    showScene('game');
    render();
    if (view.phase === 'end') {
        recordLocalResult();
        showResultSoon(0);
    }
    saveProgress();
}

// オンライン対戦は保存しない（部屋の記録はサーバーにある）
function saveProgress() {
    if (!controller || controller.isOnline) return;
    saveSlot.save(controller);
}

function goHome() {
    // オンライン対戦は、確かめてから部屋を出る（抜けた席は CPU が引き継ぐ）
    if (controller?.isOnline) return online.confirmLeave();
    controller?.stop();
    controller = null;
    resultTimer?.();
    autoTimer?.();
    hideBanner();
    showScene('title');
}

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const online = new NetplayLobby({
    title: 'キャント・ストップ',
    game: 'cant-stop',
    serverUrl: getServerUrl(),
    cpuStepDelayMs: CPU_STEP_DELAY_MS,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    settings: [{ key: 'cpuLevel', label: 'CPU の強さ', options: [{ value: 'easy', label: 'やさしい' }, { value: 'normal', label: 'ふつう' }, { value: 'strong', label: 'つよい' }] }],
    onStart: (next) => beginGame(next),
    onUpdate: () => onUpdate(),
    onError: (message) => onError(message),
    onExit: () => {
        controller = null;
        resultTimer?.();
        autoTimer?.();
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
        hideBanner();
        showScene('title');
    }
});

// ---------- 更新 ----------

function onUpdate() {
    if (!controller) return;
    const before = view;
    view = controller.getView();
    const fresh = view.events.filter(e => e.seq > seenSeq);
    seenSeq = view.eventSeq;
    fresh.forEach(e => {
        const name = view.players[e.seat ?? e.winner]?.name;
        if (e.type === 'roll') {
            rolling = true;
            lastMove = null;
            Motion.hold(420); // さいころの転がる動き（CSS）が終わるまで CPU を待たせる
            setTimeout(() => { rolling = false; renderPanel(); }, Motion.ms(420));
        } else if (e.type === 'move') {
            lastMove = e;
        } else if (e.type === 'bust') {
            boardView.showBust(e.lost);
            Motion.hold(600);
            const lost = stepsText(before, e.seat, e.lost, '−');
            showBanner(lost ? `バースト！ ${lost}` : 'バースト！', 'bust', null, name);
            lastMove = null;
        } else if (e.type === 'stop') {
            e.claimed.forEach(col => boardView.showClaim(col));
            const steps = stepsText(before, e.seat, e.runners, '+');
            if (e.claimed.length > 0) showBanner(`${e.claimed.join('・')} の列を取った${steps ? `（${steps}）` : ''}`, 'claim', PLAYER_COLORS[e.seat], name);
            else if (steps) showBanner(`${steps} で止めた`, 'info', PLAYER_COLORS[e.seat], name);
        } else if (e.type === 'end') {
            showBanner(`${name}の勝ち`, 'claim', PLAYER_COLORS[e.winner]);
            recordLocalResult();
            showResultSoon(RESULT_DELAY_MS);
        }
    });
    playSounds(fresh);
    saveProgress();
    render();
}

// 効果音：1回の更新に1つだけ鳴らす。自分の手はロール・進める・止める（列を取れば得た音）・バースト（失う音）、
// 相手の手はバーストと止めたときだけ知らせ（自分の番になったら自分の番の音）、終局は勝ち・負け
function playSounds(fresh) {
    if (!fresh.length) return;
    const end = fresh.find(e => e.type === 'end');
    if (end) return music.play(end.winner === view.seat ? 'win' : 'lose');
    const last = fresh.at(-1);
    if (last.seat === view.seat) {
        if (last.type === 'roll') return music.play('dice');
        if (last.type === 'bust') return music.play('pay');
        if (last.type === 'stop') return music.play(last.claimed.length ? 'gain' : 'place');
        return music.play('place');
    }
    if (last.type === 'bust' || last.type === 'stop') music.play(mine() ? 'turn' : 'notify');
}

function onError(message) {
    music.play('error');
    showBanner(message, 'info');
}

// その手番で進んだ（失う）マス数を「6列+2・8列+1」の形にする。前のビューがなければ空
function stepsText(before, seat, runners, sign) {
    const progress = before?.players[seat]?.progress;
    if (!progress) return '';
    return Object.entries(runners ?? {})
        .map(([col, pos]) => [col, pos - progress[col]])
        .filter(([, n]) => n > 0)
        .map(([col, n]) => `${col}列${sign}${n}`)
        .join('・');
}

function showBanner(text, kind, color = null, who = null) {
    const el = $('banner');
    el.innerHTML = who === null ? escapeHtml(text) : `<span class="banner-name">${escapeHtml(who)}</span><span>${escapeHtml(text)}</span>`;
    el.className = `banner show ${kind}${who === null ? '' : ' who'}`;
    el.style.setProperty('--banner-color', color ?? '');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { el.className = 'banner'; }, kind === 'bust' || who !== null ? 1700 : 1800);
}

function hideBanner() {
    clearTimeout(bannerTimer);
    $('banner').className = 'banner';
}

const mine = () => view && view.phase !== 'end' && view.current === view.seat;

// ---------- 操作 ----------

function send(command) {
    autoTimer?.();
    if (!controller || !mine()) return;
    controller.send(command);
}

function roll() {
    if (mine() && (view.phase === 'roll' || view.phase === 'decide')) send({ type: 'roll' });
}

function stop() {
    if (mine() && view.phase === 'decide') send({ type: 'stop' });
}

function chooseOption(index) {
    if (!mine() || view.phase !== 'choose') return;
    const option = view.options[index];
    if (option) send({ type: 'move', pair: option.pair, sums: option.sums });
}

// ヒント：CPU（ふつう）が選ぶ操作に印を付ける
function showHint() {
    const command = mine() ? controller?.hint() : null;
    if (!command) return showBanner('自分の番になったら、おすすめを出せます', 'info');
    hint = { key: view.eventSeq, command };
    markHint();
    if (command.type === 'move') return showBanner(`おすすめ：${command.sums.join('と')}の列を進める`, 'info');
    showBanner(command.type === 'stop' ? 'おすすめ：止めて確定する' : 'おすすめ：続けて振る', 'info');
}

function markHint() {
    $('roll').classList.remove('recommended');
    $('stop').classList.remove('recommended');
    if (!hint || hint.key !== view.eventSeq) return;
    const command = hint.command;
    if (command.type !== 'move') return $(command.type).classList.add('recommended');
    const index = view.options.findIndex(o => o.pair === command.pair && o.sums.join() === command.sums.join());
    document.querySelector(`#pairs [data-option="${index}"]`)?.classList.add('recommended');
}

// できることが 1 つだけなら、少し間を置いて自動で行う（手番の初めに振る、進め方が 1 つだけ）
function scheduleAuto() {
    autoTimer?.();
    if (!mine() || document.querySelector('dialog[open]')) return;
    const key = view.eventSeq;
    const again = () => controller && view.eventSeq === key && mine();
    // 前の人のバーストや止めた結果を見る間を取ってから振る
    const lastType = view.events.at(-1)?.type;
    const rollDelay = lastType === 'bust' || lastType === 'stop' ? AUTO_DELAY_MS + 900 : AUTO_DELAY_MS;
    if (view.phase === 'roll') autoTimer = Motion.afterIdle(() => again() && roll(), rollDelay);
    else if (view.phase === 'choose' && view.options.length === 1) autoTimer = Motion.afterIdle(() => again() && chooseOption(0), AUTO_DELAY_MS + 250);
}

// ---------- 描画 ----------

function render() {
    if (!view) return;
    $('hint').hidden = Boolean(controller?.isOnline); // ヒントはローカル対戦だけ
    renderPlayers();
    boardView.render(view, { highlight: view.phase === 'choose' ? [...new Set(view.sums.flat())] : [] });
    renderPanel();
    scheduleAuto();
}

function renderPlayers() {
    $('players').innerHTML = view.players.map(p => `
        <div class="player${p.id === view.current ? ' current' : ''}${p.id === view.seat ? ' me' : ''}" style="--c:${PLAYER_COLORS[p.id]}">
            <span class="player-dot"></span>
            <span class="player-text">
                <span class="player-name">${escapeHtml(p.name)}</span>
                <span class="player-flags" aria-label="取った列 ${p.claimedCount}">${[0, 1, 2].map(i => `<i class="${i < p.claimedCount ? 'on' : ''}"></i>`).join('')}</span>
            </span>
        </div>`).join('');
}

function renderPanel() {
    if (!view) return;
    const playing = view.phase !== 'end';
    const my = mine();
    const who = playing ? view.players[view.current] : view.players[view.winner];
    let status = '';
    if (!playing) status = `${who.name}の勝ち`;
    else if (my) status = { roll: 'あなたの番', choose: '進む列を選ぶ', decide: '続ける？止める？' }[view.phase];
    else status = `${who.name}の番`;
    $('status-line').textContent = status;
    $('status-line').style.setProperty('--turn-color', PLAYER_COLORS[who.id]);

    const choosing = view.phase === 'choose';
    $('pairs').hidden = !choosing;
    $('dice-area').hidden = choosing;
    if (choosing) renderPairs(my);
    else renderDice(my, playing);
    markHint();
}

// 3 通りの分け方。押せる所だけをボタンにする
function renderPairs(my) {
    const rows = view.sums.map((sums, pair) => {
        const options = my ? view.options.map((o, index) => ({ ...o, index })).filter(o => o.pair === pair) : [];
        const halves = PAIRINGS[pair].map((idx, h) => ({ dice: idx.map(i => view.dice[i]), sum: sums[h] }));
        const halfHtml = half => `<span class="half-dice">${half.dice.map(v => dieSvg(v, 22)).join('')}</span><span class="half-sum">${half.sum}</span>`;
        const PLUS = '<span class="plus">＋</span>';
        const offHtml = (half, runners = view.runners) => {
            const reason = blockReason(half.sum, col => view.players[view.current].progress[col], runners, view.claimed);
            return `<span class="half off">${halfHtml(half)}${reason ? `<span class="why">${BLOCK_TEXT[reason]}</span>` : ''}</span>`;
        };
        if (!my) {
            return `<div class="pair-row card watching">${halves.map(h => `<span class="half">${halfHtml(h)}</span>`).join(PLUS)}</div>`;
        }
        if (options.length === 0) {
            return `<div class="pair-row card none">${halves.map(h => offHtml(h)).join(PLUS)}</div>`;
        }
        if (options.length === 1) {
            // 使う和だけを強く、使えない和は打ち消す
            const left = [...options[0].sums];
            // 使わない方の理由は、使う方を進めたあとの状態で調べる
            const after = simulate(options[0].sums, col => view.players[view.current].progress[col], view.runners, view.claimed) ?? view.runners;
            const cells = halves.map(h => {
                const i = left.indexOf(h.sum);
                if (i >= 0) left.splice(i, 1);
                return i >= 0 ? `<span class="half used">${halfHtml(h)}</span>` : offHtml(h, after);
            });
            return `<button class="pair-row card one" data-option="${options[0].index}" aria-label="組 ${pair + 1}">${cells.join(PLUS)}</button>`;
        }
        // どちらか 1 つを選ぶ
        return `<div class="pair-row either">${halves.map(h => {
            const o = options.find(x => x.sums[0] === h.sum);
            return o ? `<button class="half used" data-option="${o.index}" aria-label="${h.sum} の列">${halfHtml(h)}</button>` : offHtml(h);
        }).join('<span class="or">か</span>')}</div>`;
    });
    $('pairs').innerHTML = rows.join('');
}

function renderDice(my, playing) {
    // ダイス：進んだあとは、選んだ組に分けて見せる
    let html;
    if (!view.dice) {
        html = [1, 2, 3, 4].map(() => '<span class="die-blank"></span>').join('');
    } else if (lastMove && view.phase === 'decide') {
        html = PAIRINGS[lastMove.pair].map((idx, h) => `<span class="die-group">${idx.map(i => dieSvg(view.dice[i], 34)).join('')}<b>${view.sums[lastMove.pair][h]}</b></span>`).join('');
    } else {
        html = view.dice.map(v => dieSvg(v, 40, rolling ? 'rolling' : '')).join('');
    }
    $('dice').innerHTML = html;

    // バーストの確率と、この手番の進み（止めれば残り、バーストすれば失う）
    const risk = $('risk');
    const p = view.bustChance;
    risk.classList.toggle('hidden', p === null);
    if (p !== null) {
        const pct = Math.round(p * 100);
        const at = view.players[view.current];
        const steps = Object.entries(view.runners).reduce((s, [c, pos]) => s + pos - at.progress[c], 0);
        $('risk-value').textContent = `${pct}%　進み ${steps}マス`;
        $('risk-fill').style.width = `${Math.max(3, pct)}%`;
        $('risk-fill').style.background = `hsl(${Math.round(120 * Math.max(0, 1 - p * 2))} 70% 48%)`;
        risk.classList.toggle('danger', p >= 0.35);
    }
    const rollButton = $('roll');
    const stopButton = $('stop');
    stopButton.hidden = !playing;
    if (!playing) {
        rollButton.textContent = '結果';
        rollButton.disabled = false;
        rollButton.classList.remove('danger');
        return;
    }
    rollButton.textContent = view.phase === 'roll' ? '振る' : '続ける';
    rollButton.disabled = !(my && (view.phase === 'roll' || view.phase === 'decide'));
    stopButton.disabled = !(my && view.phase === 'decide');
    rollButton.classList.toggle('danger', my && view.phase === 'decide' && p >= 0.35);
}

// ---------- ダイアログ ----------

function openDialog(id) {
    const dialog = $(id);
    if (dialog.open) return;
    autoTimer?.();
    controller?.pause();
    dialog.showModal();
}

function setupDialogs() {
    document.querySelectorAll('dialog').forEach(dialog => {
        dialog.addEventListener('click', e => {
            if (e.target === dialog || e.target.closest('[data-close]')) dialog.close();
        });
        dialog.addEventListener('close', () => {
            if (![...document.querySelectorAll('dialog')].some(d => d.open)) {
                controller?.resume();
                if (view) scheduleAuto();
            }
        });
    });
    $('help-content').innerHTML = helpMarkup();
}

// ローカル対戦（人1人と CPU）の結果を、ログインしている人の記録に送る。オンライン対戦はサーバーが記録する
// id はシードから作る（同じ対戦を2回数えない）
let recordedId = null;
function recordLocalResult() {
    if (!controller || controller.isOnline || controller.humanSeat < 0 || !controller.game.isOver()) return;
    const game = controller.game;
    const id = `${GAME}-${game.options.seed}`;
    if (recordedId === id) return;
    recordedId = id;
    recordResult({ game: GAME, id, outcome: outcomeFromWinners([game.winner], controller.humanSeat, game.players.length) });
}

function showResultSoon(delay) {
    resultTimer?.();
    resultTimer = Motion.afterIdle(showResult, delay);
}

function showResult() {
    if (!view || view.phase !== 'end' || scene !== 'game') return;
    const winner = view.players[view.winner];
    $('result-title').textContent = winner.id === view.seat ? 'あなたの勝ち' : `${winner.name}の勝ち`;
    const ranked = [...view.players].sort((a, b) => (b.id === view.winner) - (a.id === view.winner) || b.claimedCount - a.claimedCount);
    $('result-body').innerHTML = ranked.map(p => {
        const cols = COLUMNS.filter(c => view.claimed[c] === p.id);
        return `<div class="result-row${p.id === view.seat ? ' me' : ''}" style="--c:${PLAYER_COLORS[p.id]}">
            <span class="player-dot"></span><span class="result-name">${escapeHtml(p.name)}</span>
            <span class="result-cols">${cols.map(c => `<b>${c}</b>`).join('') || '<span class="none">なし</span>'}</span></div>`;
    }).join('');
    openDialog('result-dialog');
}

// ---------- 準備 ----------

function setup() {
    drawTitleArt();
    boardView = new BoardView($('board'));
    setupDialogs();
        // 動きの速さ：CSS の動きの長さに倍率を掛け、「なし」なら動かさない
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);

    $('player-count').addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        settings.count = Number(b.dataset.count);
        store.save(KEYS.settings, settings);
        renderTitle();
    });
    $('cpu-level').addEventListener('click', e => {
        const b = e.target.closest('button');
        if (!b) return;
        settings.level = b.dataset.level;
        store.save(KEYS.settings, settings);
        renderTitle();
    });
    guardStart($('start'), saveSlot.peek, () => startGame(newSetup()));
    $('online-button').addEventListener('click', () => online.open());
    $('resume').addEventListener('click', () => {
        const saved = saveSlot.load();
        if (saved) return startGame(saved);
        notifyBrokenSave();
        renderTitle();
    });
    $('open-help-title').addEventListener('click', () => openDialog('help-dialog'));
    $('open-help').addEventListener('click', () => openDialog('help-dialog'));
    $('hint').addEventListener('click', showHint);
    $('home').addEventListener('click', goHome);
    $('roll').addEventListener('click', () => (view?.phase === 'end' ? showResult() : roll()));
    $('stop').addEventListener('click', stop);
    $('pairs').addEventListener('click', e => {
        const b = e.target.closest('[data-option]');
        if (b) chooseOption(Number(b.dataset.option));
    });
    $('again').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) return online.rematch(); // ロビーを出し、ホストの「もう一度」で再戦する
        playAgain();
    });
    $('result-home').addEventListener('click', () => {
        $('result-dialog').close();
        if (controller?.isOnline) return online.leave();
        goHome();
    });

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea')) e.preventDefault();
    });

    showScene('title');
    registerServiceWorker();
    // 確かめるときに使う
    window.__app = { get controller() { return controller; }, get view() { return view; }, startGame, chooseOption, roll, stop, online };
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();
}

setup();
