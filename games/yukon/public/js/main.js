// packages/puzzle-kit 0.12.9 からコピーしたファイル。ここでは直さず、packages/puzzle-kit で直してから同期する
/**
 * パズルのゲームの画面（タイトル・遊ぶ画面・結果・遊び方・記録・オンライン）。種類と名前はゲームの js/game.js から読む
 * 1人用の遊びは session.js の applyCommand に操作を通し、時間は止めていた間を数えない時計（clock）で付ける
 * オンラインは共通のロビー（netplay-lobby.js）から始め、盤面は端末で解き、解けたら盤面を送る（race.js）
 * 盤面は、種類の render（js/puzzles/<id>/render.js）が描く
 */

import game from './game.js';
import { PUZZLE_TYPE, getType, DIFFICULTIES, difficultyLabel } from './puzzles/registry.js';
import { planSet, dailyPlan, dailyKey, SET_SIZES, isDifficulty, VARIANTS, COOP, normalizeVariant, variantOfSeed, variantSuffix } from './puzzle-set.js';
import { createSession, applyCommand, pushState, editBoard, replay, totalTime, puzzleTimes, solvedCount, isTimed, currentPuzzle, HINT_PENALTY_MS, hintProgress, setKeys, TAP_CYCLE_TYPES } from './session.js';
import { LEVEL_OPTIONS, cpuDurations, cumulative, suggest, normalizeLevel } from './cpu-player.js';
import { solvedBy, nextIndex, resumeIndex, totalOf, RACE_COUNTS, stateFits, applyCoopInput, COOP_BATCH_MAX } from './race.js';
import { createRandom, createSeed, hashSeed } from './random.js';
import { normalizeStats, recordFree, recordAttack, recordDaily, recordOnline, dailyStreak } from './stats.js';
import { dailyStatus, dailyDone, dailyShareText, dateLabel } from './daily.js';
import { recordSolved, measureOf, metricNote, recordList } from './records.js';
import { stageList, inGroup, stageById, stagePlan, normalizeCleared, markCleared, firstOpen, nextStage, pressStage } from './stages.js';
import { helpHtml, renderHelpPictures } from './help.js';
import * as store from './storage.js';
import { notifyBrokenSave } from './safe-storage.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { currentUser } from './netplay/user-stats.js';
import { onGameResult } from './result-hook.js';
import { GAME, getServerUrl } from './online-config.js';
import * as Motion from './motion/motion.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

const $ = (id) => document.getElementById(id);
const escape = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const formatTime = (ms) => {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};
const SOLVED_PAUSE_MS = 900; // 解けた盤面を見せてから次の問題へ
const PLACE_SOUND_MS = 90;   // 置く音の間隔の下限（なぞると続けて入力が届くため）
const STAGE_ARM_MS = 4000;   // 面を1回押した状態が元に戻るまで
const START_GUARD_MS = 450;  // 「新しい問題」の二度押しで、そのまま解きかけを消さないように待つ
const UNDO_KEEP = 50;        // オンラインの解きかけに残す「待った」の数（保存が大きくなりすぎないように）

// ---------- 設定 ----------

// online はオンラインの解きかけの盤面。共通のロビーの参加情報（<ゲーム>.online）と重ならない名前にする
// daily は今日のパズルの解きかけか結果（daily.js）。ほかの遊びの続き（save）とは別に持ち、フリーを始めても消えない
// stages は、ステージの遊び（種類に stages があるときだけ）のクリア済み
const KEYS = { settings: 'settings', save: 'save', stats: 'stats', online: 'race', daily: 'daily', stages: 'stages' };
// ステージは画面から外した（0.4.0）。STAGES を常に null にして、ステージの画面・進行・保存の読み書きを止める。stages.js などのコードと保存データ（<頭>.stages）は、読めるように残してある
const STAGES = null; // stageList(PUZZLE_TYPE) に戻せば、ステージの画面が戻る
const RECORDS = PUZZLE_TYPE.records ?? null; // 種類の追加の記録欄（手数など）。なければ null
// 1人用の遊びは、フリーだけ。今日のパズル・タイムアタック・ステージは画面から外した（#134）。コード・保存・前の版の続き（save）は、読めるように残してある
const MODE_IDS = ['free', ...(STAGES ? ['stage'] : [])];
const settings = {
    mode: STAGES ? 'stage' : 'free',
    difficulty: 'normal',
    count: SET_SIZES[0],
    rival: 'none',
    ...store.loadJson(KEYS.settings, {})
};
if (!MODE_IDS.includes(settings.mode)) settings.mode = STAGES ? 'stage' : 'free';
if (!isDifficulty(settings.difficulty)) settings.difficulty = 'normal';
if (!SET_SIZES.includes(settings.count)) settings.count = SET_SIZES[0];
if (settings.rival !== 'none') settings.rival = normalizeLevel(settings.rival);
if (VARIANTS) settings.variant = normalizeVariant(settings.variant);
const saveSettings = () => store.saveJson(KEYS.settings, settings);

const loadCleared = () => normalizeCleared(store.loadJson(KEYS.stages, null));
const saveCleared = (cleared) => store.saveJson(KEYS.stages, { cleared });

const loadStats = () => normalizeStats(store.loadJson(KEYS.stats, null));
const saveStats = (stats) => store.saveJson(KEYS.stats, stats);

// ---------- 状態 ----------

let scene = 'title';
let lastPlan = [];      // 直前に1人用で遊んだ組（決まった面から選ぶ種類で、同じ面が続かないようにする。タイトルに戻っても残す）
let play = null;        // 遊んでいるもの（1人用：{ kind: 'local', session, rival }、オンライン：{ kind: 'online', ... }）
let board = null;       // 種類の render が返したもの
let boardKey = null;    // 描いている問題（変わったら描き直す）
let decoration = {};    // 盤面の飾り（ヒントで光らせるマス・まちがい・解けた）
let transition = null;  // 解けたあと、次の問題へ進むまでの待ち（Motion.afterIdle の取り消し関数）

// 解けたあとの進みを取り消す
const cancelTransition = () => {
    transition?.();
    transition = null;
};
let lastPlaceSound = 0;
let ticker = null;
let shownHint = null;   // 盤に光らせているヒント（示した手が入りきるまで残す。その間は、押し直しても数えない）
let startArmedAt = null; // 「新しい問題」を1回押した時刻（performance.now。解きかけがあるときは、もう1回押すと始める）
let armedStage = null;  // ステージの一覧で1回押した面（{ id, at }。解きかけがあるときは、同じ面をもう1回押すと始める）
let armedStageTimer = null;

// ヒントの光と文は、必ず一緒に消す
function clearHint() {
    decoration = {};
    shownHint = null;
    hideTip();
    const now = current();
    if (now) setStatus(controlsOf(getType(now.entry.type)));
}

// 止めていた間を数えない時計（1人用）
const clock = {
    offset: 0,
    startedAt: null,
    now() { return Math.round(this.offset + (this.startedAt === null ? 0 : performance.now() - this.startedAt)); },
    start() { if (this.startedAt === null) this.startedAt = performance.now(); },
    stop() {
        if (this.startedAt === null) return;
        this.offset += performance.now() - this.startedAt;
        this.startedAt = null;
    },
    reset(offset = 0) { this.offset = offset; this.startedAt = null; }
};

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const LOBBY_SETTINGS = [
    ...(COOP ? [{ key: 'play', label: '遊び方', options: [{ value: 'race', label: '早解き' }, { value: 'coop', label: '協力' }] }] : []),
    { key: 'difficulty', label: '難しさ', options: DIFFICULTIES.map(d => ({ value: d.id, label: d.label })) },
    ...(VARIANTS ? [{ key: 'variant', label: VARIANTS.label, options: VARIANTS.options.map(v => ({ value: v.id, label: v.label })) }] : []),
    { key: 'count', label: '問題の数', options: RACE_COUNTS.map(n => ({ value: n, label: `${n}問` })) },
    { key: 'cpuLevel', label: 'CPU の強さ', options: LEVEL_OPTIONS.map(level => ({ value: level.id, label: level.label })) }
];
// 協力の部屋では CPU の欄の代わりに、足せない理由を出す
const COOP_LOBBY_SETTINGS = [...LOBBY_SETTINGS.filter(s => s.key !== 'cpuLevel'), { key: 'cpuNote', label: '協力は同じ盤を人だけで解くので、CPU は足せません', options: [] }];

const online = new NetplayLobby({
    title: game.title,
    game: GAME,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: 4,
    settings: LOBBY_SETTINGS,
    // ロビーを描く前に呼ばれる
    onLobby: (lobby) => {
        if (!COOP || !lobby.settings) return;
        lobby.settings.play ??= 'race'; // 昔の部屋は早解き
        const coop = lobby.settings.play === 'coop';
        online.allowCpu = !coop;
        online.settings = coop ? COOP_LOBBY_SETTINGS : LOBBY_SETTINGS;
    },
    onStart: (controller) => beginOnline(controller),
    onUpdate: () => onOnlineUpdate(),
    onError: (message) => (scene === 'game' ? showTip(message, 'error') : setStatus(message, 'error')),
    onExit: () => {
        // 部屋を出たら、解きかけの盤面は捨てる（次の対戦に持ち込まない）
        if (play?.kind === 'online') store.removeItem(KEYS.online);
        play = null;
        closeDialogs();
        showScene('title');
    }
});

// ---------- 画面の切り替え ----------

function showScene(name) {
    scene = name;
    $('screen-title').hidden = name !== 'title';
    $('screen-game').hidden = name !== 'game';
    if (name === 'title') {
        stopTicker();
        cancelTransition();
        hideOverlay(); // 「正解」の表示中に戻ったとき、次の盤面に残さない
        board?.destroy();
        board = null;
        boardKey = null;
        renderTitle();
    }
}

function closeDialogs() {
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    $('rivals-open-result')?.remove();
}

// ---------- タイトル ----------

function segmented(container, items, selected, attr, onPick) {
    container.replaceChildren(...items.map(item => {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'radio');
        button.dataset[attr] = item.value;
        button.textContent = item.label;
        button.setAttribute('aria-checked', String(String(item.value) === String(selected)));
        button.addEventListener('click', () => {
            music.play('select');
            onPick(item.value);
        });
        return button;
    }));
}

// 盤の種類の欄（種類に variants があるときだけ。index.html はゲームごとのファイルなので、ここで作る）
function mountVariantUi() {
    if (!VARIANTS) return;
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.modes = 'free attack';
    row.innerHTML = `<span class="row-label">${escape(VARIANTS.label)}</span><div id="variant" class="segmented" role="radiogroup" aria-label="${escape(VARIANTS.label)}"></div>`;
    $('difficulty').closest('[data-modes]').after(row);
}

function renderTitle() {
    const mode = settings.mode;
    document.querySelectorAll('#mode-tabs button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.mode === mode)));
    document.querySelectorAll('[data-modes]').forEach(node => { node.hidden = !node.dataset.modes.split(' ').includes(mode); });

    segmented($('difficulty'), DIFFICULTIES.map(d => ({ value: d.id, label: d.label })), settings.difficulty, 'difficulty', (value) => {
        settings.difficulty = value;
        saveSettings();
        renderTitle();
    });
    segmented($('count'), SET_SIZES.map(n => ({ value: n, label: `${n}問` })), settings.count, 'count', (value) => {
        settings.count = Number(value);
        saveSettings();
        renderTitle();
    });
    segmented($('rival'), [{ value: 'none', label: 'なし' }, ...LEVEL_OPTIONS.map(l => ({ value: l.id, label: l.label }))], settings.rival, 'level', (value) => {
        settings.rival = value;
        saveSettings();
        renderTitle();
    });

    if (VARIANTS) segmented($('variant'), VARIANTS.options.map(v => ({ value: v.id, label: v.label })), settings.variant, 'variant', (value) => {
        settings.variant = value;
        saveSettings();
        renderTitle();
    });

    const stats = loadStats();
    let note = '';
    if (mode === 'free') {
        const best = stats.free[settings.difficulty + variantSuffix(settings.variant)]?.best;
        note = `${escape(PUZZLE_TYPE.difficulties[settings.difficulty])}を1問ずつ。${best ? `最短 <strong>${formatTime(best)}</strong>` : ''}`;
    } else if (mode === 'attack') {
        const best = stats.attack[bestKey()];
        note = best ? `自己ベスト <strong>${formatTime(best)}</strong>` : 'この設定の記録はまだありません。';
    } else if (mode === 'stage') {
        note = renderStages();
    } else note = '3問の合計の時間を記録します。1日1回だけで、やめても続きから（時間もそのまま）です。';
    $('mode-note').innerHTML = note;
    const status = mode === 'daily' ? renderDaily(stats) : null;
    startArmedAt = null; // タイトルを描き直したら、「新しい問題」は1回目から
    $('start').textContent = status === 'done' ? '結果を見る' : status === 'playing' ? '続きを解く' : mode === 'stage' ? stageStartLabel() : 'はじめる';

    // ほかの遊びの続き。今日のパズルの欄では、そのボタン自体が続きになるので出さない（前の版で保存した今日のパズルの続きだけは出す）
    const resumable = store.loadJson(KEYS.save);
    $('resume').hidden = !resumable || (mode === 'daily' && resumable.setup?.mode !== 'daily');
    // 解きかけがあれば、続きを主役にして、何の続きかも出す。新しく始めるボタンは控えめにする（解きかけは消える）
    const resumeFirst = !$('resume').hidden && mode === 'free';
    const difficulty = resumable?.setup?.plan?.[0]?.difficulty;
    $('resume').textContent = difficulty ? `続きから（${difficultyLabel(difficulty)}・${formatTime(resumable.t ?? 0)}）` : '続きから';
    $('resume').className = resumeFirst ? 'primary' : 'secondary';
    $('start').className = resumeFirst ? 'secondary' : 'primary';
    if (resumeFirst) $('start').textContent = '新しい問題';
    $('online-row').hidden = !online.available;
}

// ---------- ステージ（種類に stages があるときだけ） ----------

// タブとステージの一覧は、ここで作る（index.html はゲームごとのファイルなので、ステージのために直さなくてよい）
function mountStageUi() {
    if (!STAGES) return;
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.setAttribute('role', 'radio');
    tab.dataset.mode = 'stage';
    tab.textContent = 'ステージ';
    $('mode-tabs').prepend(tab);
    $('mode-tabs').classList.add('four');
    const row = $('difficulty').closest('[data-modes]');
    if (row) row.dataset.modes += ' stage';
    const list = document.createElement('div');
    list.id = 'stage-list';
    list.className = 'stage-list';
    list.dataset.modes = 'stage';
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'ステージ');
    $('mode-note').setAttribute('role', 'status'); // 「解きかけは消えます」を読み上げる
    $('mode-note').before(list);
}

const stageName = (stage) => `${difficultyLabel(stage.difficulty)} ${stage.label}`;

// ステージの一覧（今の難しさの面）と、一覧の下の一言（HTML）を返す
function renderStages() {
    clearTimeout(armedStageTimer);
    armedStage = null;
    const cleared = loadCleared();
    const group = inGroup(STAGES, settings.difficulty);
    const next = firstOpen(STAGES, cleared, settings.difficulty);
    const done = group.filter(stage => cleared[stage.id]).length;
    $('stage-list').replaceChildren(...group.map(stage => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.stage = stage.id;
        const isCleared = Boolean(cleared[stage.id]);
        const isNext = done < group.length && stage.id === next?.id;
        button.className = `stage${isCleared ? ' cleared' : ''}${isNext ? ' next' : ''}`;
        button.setAttribute('aria-label', `${stageName(stage)}${isCleared ? '（クリア済み）' : isNext ? '（次の面）' : ''}`);
        if (isNext) button.setAttribute('aria-current', 'true');
        button.innerHTML = `<span class="stage-no">${escape(stage.label)}</span><span class="stage-mark" aria-hidden="true">${isCleared ? '✓' : isNext ? '次' : ''}</span>`;
        button.addEventListener('click', (event) => {
            music.play('select');
            const press = pressStage(armedStage, stage.id, {
                hasSave: store.loadJson(KEYS.save) !== null,
                now: performance.now(),
                pointer: event?.detail > 0,
                guardMs: START_GUARD_MS
            });
            if (press.armed) {
                if (press.armed !== armedStage) armStage(stage, press.armed);
                return;
            }
            store.removeItem(KEYS.save);
            startStage(stage);
        });
        return button;
    }));
    return `${escape(PUZZLE_TYPE.difficulties[settings.difficulty])}。クリアした面 <strong>${done} / ${group.length}</strong>。面をえらんで始めます。`;
}

// 1回目に押した面に印を付けて、一覧の下で知らせる。しばらくすると元に戻る
function armStage(stage, armed) {
    renderTitle(); // 別の面の印を消して、一覧を作り直す
    armedStage = armed;
    const button = [...$('stage-list').children].find(b => b.dataset.stage === stage.id);
    if (button) {
        button.classList.add('armed');
        button.querySelector('.stage-mark').textContent = '！';
        button.setAttribute('aria-label', `${stageName(stage)}（解きかけは消えます。もう一度押すと始めます）`);
        button.focus();
    }
    $('mode-note').textContent = `解きかけは消えます。${stageName(stage)}をもう一度押すと始めます。`;
    armedStageTimer = setTimeout(() => {
        if (scene === 'title') renderTitle();
    }, STAGE_ARM_MS);
}

function stageStartLabel() {
    const next = firstOpen(STAGES, loadCleared(), settings.difficulty);
    return next ? `${stageName(next)}を始める` : 'はじめる';
}

const stageSetup = (stage) => ({ mode: 'stage', plan: stagePlan(PUZZLE_TYPE, stage), stageId: stage.id });

function startStage(stage) {
    startLocal(stageSetup(stage));
}

// 今日のパズルの欄（日付・3問・今日の状態・連続の日数）。今日の状態を返す
function renderDaily(stats) {
    const key = dailyKey();
    const plan = dailyPlan(key);
    const saved = store.loadJson(KEYS.daily, null);
    const status = dailyStatus(saved, key);
    const streak = dailyStreak(stats, key);
    let state = 'まだ解いていません';
    if (status === 'done') state = `<strong>クリア ${formatTime(saved.done.total)}</strong>${saved.done.hints ? `（ヒント${saved.done.hints}回）` : ''}`;
    else if (status === 'playing') state = `解きかけ（${formatTime(saved.t ?? 0)}）`;
    $('daily-info').innerHTML = `
        <div class="daily-date">${dateLabel(key)}の${plan.length}問 <span class="daily-zone">日本時間</span></div>
        <div class="daily-list">${plan.map(p => `<span>${difficultyLabel(p.difficulty)}<small>（${escape(PUZZLE_TYPE.difficulties[p.difficulty])}）</small></span>`).join(' → ')}</div>
        <div class="daily-state">${state}${streak ? `<span class="daily-streak">連続 ${streak}日</span>` : ''}</div>`;
    return status;
}

// 保存した続きから始める（再生できなければ例外）
const restart = (saved) => startLocal(saved.setup, { commands: saved.commands, t: saved.t });

// 今日のパズルのボタン：解いていれば結果、解きかけなら続き、まだなら新しく始める
function startDaily() {
    const key = dailyKey();
    const saved = store.loadJson(KEYS.daily, null);
    const status = dailyStatus(saved, key);
    if (status === 'done') return showDailyRecord(saved);
    if (status === 'playing') {
        if (store.resumeFrom(KEYS.daily, restart)) return;
    }
    startLocal(newSetup());
}

// 解き終えた今日のパズルの結果を、タイトルから見せ直す
function showDailyRecord(saved) {
    const { done } = saved;
    $('result-title').textContent = `${dateLabel(saved.key)}のパズル クリア`;
    let summary = `合計 <strong>${formatTime(done.total)}</strong>`;
    if (done.hints) summary += `<br>ヒント ${done.hints}回（+${formatTime(done.penaltyMs)}）`;
    $('result-summary').innerHTML = summary;
    $('log').innerHTML = done.times.map((ms, i) => `<li><span>${i + 1}. ${difficultyLabel(done.difficulties[i])}</span><span class="time">${ms === null || ms === undefined ? '—' : formatTime(ms)}</span></li>`).join('');
    renderShare(saved);
    $('again').hidden = true;
    retryButton.hidden = true;
    $('result-dialog').showModal();
}

// 結果の下の共有の欄（今日のパズルだけ）。index.html はゲームごとのファイルなので、ここで作る
function renderShare(saved) {
    let box = $('share-box');
    if (!box) {
        box = document.createElement('div');
        box.id = 'share-box';
        box.className = 'share-box';
        box.innerHTML = '<pre id="share-text" class="share-text"></pre><button id="share-copy" type="button" class="secondary">結果をコピー</button>';
        $('log').after(box);
        $('share-copy').addEventListener('click', copyShare);
    }
    box.hidden = !saved;
    if (!saved) return;
    const labels = Object.fromEntries(DIFFICULTIES.map(d => [d.id, d.label]));
    $('share-text').textContent = dailyShareText({
        title: game.title,
        key: saved.key,
        done: saved.done,
        streak: dailyStreak(loadStats(), saved.key),
        labels,
        url: location.protocol.startsWith('http') ? `${location.origin}${location.pathname}` : ''
    });
    $('share-copy').textContent = '結果をコピー';
}

async function copyShare() {
    const text = $('share-text').textContent;
    try {
        await navigator.clipboard.writeText(text);
        $('share-copy').textContent = 'コピーしました';
        music.play('select');
    } catch {
        // クリップボードが使えないときは、文を選んでおく（長押しでコピーできる）
        const range = document.createRange();
        range.selectNodeContents($('share-text'));
        const selection = getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
    }
}

const bestKey = () => `${settings.difficulty}:${settings.count}${variantSuffix(settings.variant)}`;

// ---------- 記録 ----------

function openStats() {
    const stats = loadStats();
    const row = (label, value) => `<li><span>${label}</span><span class="time">${value}</span></li>`;
    // 既定でない盤の種類は、解いたことのあるものだけ出す
    const freeRows = (VARIANTS?.options ?? [null]).flatMap(v => DIFFICULTIES.map(d => ({ d, v, suffix: v ? variantSuffix(v.id) : '' })))
        .filter(({ d, suffix }) => !suffix || stats.free[d.id + suffix]);
    const free = freeRows.map(({ d, v, suffix }) => {
        const r = stats.free[d.id + suffix];
        return row(`${d.label}${suffix ? `・${escape(v.label)}` : ''} <span class="meta">${escape(PUZZLE_TYPE.difficulties[d.id])}</span>`, r ? `${r.solved}問${r.best ? `・最短 ${formatTime(r.best)}` : ''}` : '—');
    }).join('');
    // 追加の記録欄（手数など）のある種類だけ、覚えている最少も出す
    const bests = recordList(PUZZLE_TYPE, stageList(PUZZLE_TYPE), DIFFICULTIES.map(d => d.id), store).map(({ difficulty, stage, values }) => {
        const name = !stage ? PUZZLE_TYPE.difficulties[difficulty] : /^\d+$/.test(stage.label) ? `面${stage.label}` : stage.label;
        return row(`${difficultyLabel(difficulty)} <span class="meta">${escape(name)}</span>`, values.map(v => `${escape(v.label)} ${v.value}`).join('<br>'));
    }).join('');
    $('stats').innerHTML = `
        <h3>フリー</h3><ul class="result-log">${free}</ul>
        ${bests ? `<h3>自己ベスト</h3><ul class="result-log">${bests}</ul>` : ''}
        <h3>オンライン</h3><ul class="result-log">${row('対戦', `${stats.online.played}回（1位 ${stats.online.wins}回）`)}</ul>`;
    $('stats-dialog').showModal();
}

// ---------- 1人用の遊び ----------

function newSetup() {
    const mode = settings.mode;
    if (mode === 'daily') {
        const key = dailyKey();
        return { mode, plan: dailyPlan(key), dailyKey: key };
    }
    if (mode === 'attack') {
        return {
            mode,
            plan: planSet({ seed: createSeed(), difficulty: settings.difficulty, count: settings.count, avoid: lastPlan, variant: settings.variant }),
            cpuLevel: settings.rival === 'none' ? null : settings.rival,
            bestKey: bestKey()
        };
    }
    return freeSetup(settings.difficulty, settings.variant);
}

// フリーの1問の組。種類の pickSeed が問題を指定していれば、その問題（null ならランダム）
function freeSetup(difficulty, variant) {
    const seed = PUZZLE_TYPE.pickSeed?.(difficulty) ?? null;
    const plan = seed === null ? planSet({ seed: createSeed(), difficulty, count: 1, avoid: lastPlan, variant }) : [{ type: PUZZLE_TYPE.id, difficulty, seed }];
    return { mode: 'free', plan };
}


function startLocal(setup, { commands = [], t = 0 } = {}) {
    closeDialogs();
    const session = commands.length ? replay(setup, commands) : createSession(setup);
    // ライバルの解き終わる時刻（組のシードから作った乱数で決める。同じ組なら同じ）
    let rival = null;
    if (setup.cpuLevel) {
        const random = createRandom(hashSeed(`rival:${JSON.stringify(setup.plan)}`));
        rival = { level: setup.cpuLevel, times: cumulative(cpuDurations(session.puzzles, setup.cpuLevel, random)) };
    }
    play = { kind: 'local', session, rival, metrics: [] };
    setCoopUi(false);
    lastPlan = setup.plan ?? [];
    clock.reset(t);
    decoration = {};
    $('reset').textContent = '最初から';
    showScene('game');
    mountBoard();
    if (session.phase === 'done') finishLocal();
    else clock.start();
    startTicker();
    saveProgress(true);
}

let saveTimer = null;
function saveProgress(now = false) {
    if (play?.kind !== 'local') return;
    clearTimeout(saveTimer);
    const write = () => {
        if (play?.kind !== 'local' || play.session.phase !== 'playing') return;
        const { setup } = play.session;
        const data = { setup, commands: play.session.commands, t: clock.now() };
        // 今日のパズルは日付つきで別に持つ（その日の結果を上書きしない）
        if (setup.mode === 'daily' && setup.dailyKey) {
            if (dailyStatus(store.loadJson(KEYS.daily, null), setup.dailyKey) !== 'done') store.saveResume(KEYS.daily, { key: setup.dailyKey, ...data });
            return;
        }
        store.saveResume(KEYS.save, data);
    };
    if (now) write();
    else saveTimer = setTimeout(write, 400);
}

function localCommand(command) {
    const result = applyCommand(play.session, { ...command, t: clock.now() });
    if (result.ok) saveProgress();
    return result;
}

// 解き終えた音
const playFinished = (recorded) => music.play(recorded.lost ? 'lose' : 'win');

// 1人用を解き終えた：記録を付けて、結果を出す。recorded は、先に付けた記録（解けた盤面を見せてから結果を出すとき。音は解けた瞬間に鳴らしてある）
function finishLocal(recorded) {
    if (!recorded) {
        recorded = recordLocal();
        playFinished(recorded);
    }
    // 結果の窓を閉じたあとは、「最初から」が次の問題へのボタンになる
    $('reset').textContent = 'もう1問';
    showLocalResult(recorded);
}

// 解き終えた記録を付ける（結果の窓は出さない）
function recordLocal() {
    clock.stop();
    const session = play.session;
    const total = totalTime(session);
    const setup = session.setup;
    // 今日のパズルの途中は別に持っているので、ほかの遊びの続き（save）は消さない（前の版の保存で始めた今日のパズルは save にある）
    const fromSave = store.loadJson(KEYS.save)?.setup;
    if (setup.mode !== 'daily' || JSON.stringify(fromSave) === JSON.stringify(setup)) store.removeItem(KEYS.save);
    let record = '';
    let daily = null;
    const stats = loadStats();
    if (setup.mode === 'attack') {
        const result = recordAttack(stats, setup.bestKey, total);
        record = result.best ? '自己ベスト更新' : result.first ? '初めての記録' : '';
    } else if (setup.mode === 'daily') {
        // その日の最初の1回だけを記録する（結果を見せ直すために、1問ずつの時間も残す）
        const key = setup.dailyKey ?? dailyKey();
        const saved = store.loadJson(KEYS.daily, null);
        if (dailyStatus(saved, key) === 'done') daily = saved;
        else {
            recordDaily(stats, key, total);
            daily = dailyDone(key, {
                total,
                penaltyMs: session.penaltyMs,
                hints: session.hints.reduce((a, b) => a + b, 0),
                times: puzzleTimes(session),
                difficulties: setup.plan.map(p => p.difficulty)
            });
            store.saveResume(KEYS.daily, daily);
            const streak = dailyStreak(stats, key);
            record = streak > 1 ? `${streak}日連続でクリア` : '';
        }
    } else if (setup.mode === 'stage') {
        const cleared = loadCleared();
        if (markCleared(cleared, setup.stageId)) {
            saveCleared(cleared);
            record = '初めてのクリア';
        }
    } else {
        const difficulty = setup.plan[0].difficulty;
        const key = difficulty + variantSuffix(variantOfSeed(setup.plan[0].seed)); // 盤の種類ごとに分ける
        const before = stats.free[key]?.best ?? null;
        // ヒントを使ったときと、同じ問題の解き直しは、解いた数には入れて、最短は比べない
        const uncounted = session.hints.reduce((a, b) => a + b, 0) + (setup.retry ? 1 : 0);
        if (recordFree(stats, key, total, uncounted) && before !== null) record = '最短を更新';
    }
    saveStats(stats);
    const rivalTotal = play.rival ? play.rival.times[play.rival.times.length - 1] : null;
    const lost = rivalTotal !== null && rivalTotal < total;
    onGameResult({ mode: setup.mode, id: `${GAME}-${setup.mode}-${setup.plan.map(p => p.seed).join('.')}`, outcome: rivalTotal === null ? null : (lost ? 'loss' : 'win'), totalMs: total, rank: null });
    return { total, record, rivalTotal, lost, daily };
}

function showLocalResult({ total, record, rivalTotal, lost, daily = null }) {
    const session = play.session;
    const times = puzzleTimes(session);
    const hints = session.hints.reduce((a, b) => a + b, 0);
    const timed = isTimed(session);
    const stage = session.setup.mode === 'stage' && STAGES ? stageById(STAGES, session.setup.stageId) : null;
    const dailyTitle = session.setup.mode === 'daily' && session.setup.dailyKey ? `${dateLabel(session.setup.dailyKey)}のパズル クリア` : stage ? `${stageName(stage)} クリア` : 'クリア';
    $('result-title').textContent = rivalTotal === null ? dailyTitle : (lost ? 'ライバルの勝ち' : 'ライバルに勝ちました');
    let summary = `合計 <strong>${formatTime(total)}</strong>`;
    if (timed && session.penaltyMs) summary += `<br>ヒント ${hints}回（+${formatTime(session.penaltyMs)}）`;
    else if (hints) summary += `<br>ヒント ${hints}回`;
    if (rivalTotal !== null) summary += `<br>ライバル（${LEVEL_OPTIONS.find(l => l.id === play.rival.level).label}） ${formatTime(rivalTotal)}`;
    if (session.puzzles.length === 1) summary += metricsSummary(0);
    if (session.setup.mode === 'free') {
        const countsRetry = Boolean(RECORDS && PUZZLE_TYPE.retryRecords); // 解き直しも、追加の記録欄には数える種類
        if (session.setup.retry && !countsRetry) summary += '<br><span class="meta">同じ問題の解き直しは、記録に数えません</span>';
        else if (hints) summary += `<br><span class="meta">ヒントを使ったので、${RECORDS ? '最短や自己ベストの記録' : '最短'}には数えません</span>`;
        else if (session.setup.retry) summary += '<br><span class="meta">同じ問題の解き直しは、最短の記録には数えません</span>';
    }
    if (record) summary += `<br><span class="best">${record}</span>`;
    $('result-summary').innerHTML = summary;
    $('log').innerHTML = session.puzzles.map((entry, i) => {
        const type = getType(entry.type);
        const hint = session.hints[i] ? ` <span class="meta">ヒント${session.hints[i]}</span>` : '';
        const metrics = session.puzzles.length > 1 ? metricsLine(i) : '';
        return `<li><span>${i + 1}. ${difficultyLabel(entry.difficulty)} <span class="meta">${escape(type.difficulties[entry.difficulty])}</span>${hint}${metrics ? ` <span class="meta">${metrics}</span>` : ''}</span><span class="time">${times[i] === null ? '—' : formatTime(times[i])}</span></li>`;
    }).join('');
    $('again').textContent = session.setup.mode === 'free' ? 'もう1問' : stage && nextStage(STAGES, stage.id) ? '次のステージ' : 'もう一度';
    $('again').hidden = session.setup.mode === 'daily';
    renderShare(daily);
    // 手数を競う種類は、同じ問題に挑み直せる
    retryButton.hidden = !(PUZZLE_TYPE.retry && session.setup.mode === 'free');
    $('result-dialog').showModal();
}

// 追加の記録欄（種類の records）。解いた直前に recordMetrics が play.metrics[問題の番号] に入れた記録を、結果に出す
function recordMetrics(index, entry, state) {
    // 同じ問題の解き直し（retryRecords の種類は数える）と、ヒントを使って解いた面は、覚えない（値だけを出す）
    const hinted = play.kind === 'local' ? play.session.hints[index] > 0 : play.hinted.has(index);
    if (!RECORDS || hinted || (play.session?.setup.retry && !PUZZLE_TYPE.retryRecords)) return;
    try {
        play.metrics[index] = recordSolved(RECORDS, entry.puzzle, state, store);
    } catch {
        play.metrics[index] = null;
    }
}

// その問題の記録の項目の一覧：[{ label, value, note }]（measure できなければ空）
function metricRows(index) {
    if (!RECORDS || play?.kind !== 'local') return [];
    const info = play.metrics[index] ?? null;
    const values = info?.values ?? measureOf(RECORDS, play.session.puzzles[index].puzzle, play.session.states[index]);
    if (!values) return [];
    return RECORDS.metrics.map((metric, i) => ({ label: metric.label, value: values[i], note: info ? metricNote(info, i) : '' }));
}

const metricsSummary = (index) => metricRows(index).map(row => `<br>${escape(row.label)} <strong>${row.value}</strong>${row.note ? ` <span class="meta">${row.note}</span>` : ''}`).join('');
const metricsLine = (index) => metricRows(index).map(row => `${escape(row.label)} ${row.value}`).join('・');

// ---------- 盤面 ----------

// 今の問題（種類・問題・状態）。1人用とオンラインで同じ形
function current() {
    if (!play) return null;
    if (play.kind === 'local') {
        const session = play.session;
        const entry = currentPuzzle(session);
        return { key: `local:${session.setup.plan[session.index].seed}:${session.index}`, entry, state: session.states[session.index], index: session.index, count: session.puzzles.length };
    }
    const view = play.view;
    const index = Math.min(play.index, view.puzzles.length - 1);
    if (play.coop) return { key: `coop:${play.matchId}:${index}`, entry: view.puzzles[index], state: play.state, index, count: view.puzzles.length };
    return { key: `online:${play.matchId}:${index}`, entry: view.puzzles[index], state: play.states[index], index, count: view.puzzles.length };
}

function mountBoard() {
    const now = current();
    if (!now) return;
    const type = getType(now.entry.type);
    board?.destroy();
    decoration = {};
    shownHint = null;
    board = type.render($('board'), now.entry.puzzle, now.state, { onInput, readOnly: Boolean(play.coop) && !play.view.players[play.view.seat] });
    boardKey = now.key;
    $('game-title').textContent = type.name;
    hideTip();
    setStatus(controlsOf(type));
    refreshBoard();
    renderHeader();
}

function refreshBoard() {
    const now = current();
    if (!board || !now) return;
    const type = getType(now.entry.type);
    const result = type.check(now.entry.puzzle, now.state);
    board.update(now.state, { ...decoration, errors: result.errors, solved: decoration.solved, ...(play.coop ? { owners: play.owners } : {}) });
    updateActions();
}

// 盤面の操作の持ち主（1人用は session、オンラインは play）と、今の問題の番号
const boardBox = () => (play.kind === 'local' ? [play.session, play.session.index] : [play, play.index]);

// 盤の下の1行（最初から・待った・やり直し・目印・ヒント）の、押せるかと文字
function updateActions() {
    if (play?.coop) return updateCoopActions();
    const open = Boolean(play) && !decoration.solved;
    const [box, index] = open ? boardBox() : [null, 0];
    const mark = box?.marks[index] ?? null;
    const atMark = mark !== null && JSON.stringify(mark) === JSON.stringify(box.states[index]);
    $('undo').disabled = !box?.history[index]?.length;
    actions.redo.disabled = !box?.future[index]?.length;
    actions.markLabel.textContent = mark !== null && !atMark ? '目印まで戻す' : 'ここから試す';
    actions.mark.disabled = !open || atMark;
    actions.unmark.hidden = !open || mark === null;
    $('hint').disabled = !open;
}

// 盤面を変える操作（undo・redo・reset・mark・unmark・rewind）。オンラインも端末の中だけで同じように動く
function boardCommand(type) {
    if (!play || decoration.solved || transition) return;
    if (play.coop) {
        if (type === 'undo') coopUndo();
        return;
    }
    if (play.kind === 'local') {
        if (!localCommand({ type }).ok) return;
    } else {
        const now = current();
        const initial = type === 'reset' ? getType(now.entry.type).initialState(now.entry.puzzle) : null;
        if (editBoard(play, play.index, type, initial)) return;
        store.saveResume(KEYS.online, onlineSave());
    }
    if (type === 'mark' || type === 'unmark') {
        music.play('select');
        return updateActions(); // 盤面は変わらないので、ヒントは残す
    }
    music.play('cancel');
    clearHint();
    refreshBoard();
}

function onMark() {
    if (!play || decoration.solved) return;
    const [box, index] = boardBox();
    boardCommand(box.marks[index] === null ? 'mark' : 'rewind');
}

const controlsOf = (type) => type.controlsShort ?? type.controls;

function setStatus(text, kind = '') {
    const node = $('status');
    node.textContent = text;
    node.className = `status-text${kind ? ` ${kind}` : ''}`;
}

// 長い文（ヒントの理由・エラー）は、盤の大きさを変えないように、盤に重ねるカードに出す。光るマスを隠すときは上側に出す
function showTip(text, kind) {
    tip.text.textContent = text;
    tip.card.className = `tip ${kind}`;
    tip.card.hidden = false;
    placeTip();
}

function placeTip() {
    const marked = [...$('board').querySelectorAll('.recommended')];
    // 下に出すと光るマスか盤の中の道具（数字のボタンなど）に重なるときは上に出す。上でも光るマスに重なるなら、重なりの少ない方にする
    // 光るマスが分からない描き方（canvas）は、下の道具を隠さないように上に出す
    tip.card.classList.remove('top'); // 下に出したときの場所で比べる
    if (!marked.length) return tip.card.classList.add('top');
    const covered = (nodes) => {
        const card = tip.card.getBoundingClientRect();
        return nodes.reduce((sum, node) => {
            const rect = node.getBoundingClientRect();
            const width = Math.min(rect.right, card.right) - Math.max(rect.left, card.left);
            const height = Math.min(rect.bottom, card.bottom) - Math.max(rect.top, card.top);
            return sum + Math.max(0, width) * Math.max(0, height);
        }, 0);
    };
    const bottom = covered(marked);
    if (!bottom && !covered([...$('board').querySelectorAll('button')])) return;
    tip.card.classList.add('top');
    tip.card.classList.toggle('top', bottom >= covered(marked));
}

const hideTip = () => { tip.card.hidden = true; };

function playInputSound(input) {
    const now = performance.now();
    if (now - lastPlaceSound < PLACE_SOUND_MS) return;
    lastPlaceSound = now;
    music.play(input.value === 0 || input.type === 'clear' ? 'cancel' : 'place');
}

// 手を入れたあと：示した手がまだ残っていれば、光は残して紙だけ閉じる。入りきったか、食い違えば、光も消す
//   typeId は手を入れた問題の種類（tapTypeOf）、previous は手を入れる前の盤面
// 種目を包んだ種類（問題が { event, puzzle }）は、押し方が種目のものなので、種目の id で見る
const tapTypeOf = (entry) => entry.puzzle?.event ?? entry.type;
function keepOrClearHint(stateNow, typeId, previous) {
    const tapped = TAP_CYCLE_TYPES.has(typeId) ? previous : undefined;
    if (shownHint && hintProgress(shownHint.before, shownHint.target, stateNow(), shownHint.sets, tapped) === 'open') return hideTip();
    if (shownHint || !tip.card.hidden) clearHint();
}

// 盤面からの入力
function onInput(input) {
    if (!play || decoration.solved || transition) return;
    if (play.coop) return coopInput(input);
    if (play.kind === 'online') return onlineInput(input);
    const before = play.session.index;
    const previous = play.session.states[before];
    const result = localCommand({ type: 'input', input });
    if (!result.ok) return;
    playInputSound(input);
    keepOrClearHint(() => play.session.states[before], tapTypeOf(play.session.puzzles[before]), previous);
    if (result.events.includes('solved')) return showSolved(before, result.events.includes('finished'));
    refreshBoard();
}

// 解けた：解けた盤面を少し見せてから、次の問題か結果へ（その間は時計を止める）
function showSolved(index, finished) {
    const entry = play.kind === 'local' ? play.session.puzzles[index] : play.view.puzzles[index];
    const state = play.kind === 'local' ? play.session.states[index] : play.states[index];
    if (play.kind === 'local') clock.stop();
    recordMetrics(index, entry, state);
    // 記録は解けた時点で付ける（結果を出す前にホームへ戻っても残るように）
    const recorded = play.kind === 'local' && finished ? recordLocal() : null;
    decoration = { solved: true };
    shownHint = null;
    hideTip();
    board.update(state, { solved: true });
    updateActions();
    // 音は解けた瞬間に鳴らす。盤は隠さず、「正解」は盤の上の欄に出す
    if (recorded) playFinished(recorded);
    else music.play('gain');
    setStatus(`正解！ ${getType(entry.type).name}が解けました`, 'solved');
    transition = Motion.afterIdle(() => {
        transition = null;
        if (!play) return;
        if (play.kind === 'local') {
            if (recorded) return finishLocal(recorded);
            mountBoard();
            clock.start();
        } else {
            if (finished) return showOnlineWaiting();
            mountBoard();
        }
    }, SOLVED_PAUSE_MS);
    renderHeader();
}

function showOverlay(text, sub = '') {
    // 前の対局の待ち画面で出した「ほかの人の盤面を見る」を残さない（待ち画面では、このあと updateRivalsButtons が出し直す）
    const rivalsButton = $('rivals-open-waiting');
    if (rivalsButton) rivalsButton.hidden = true;
    $('overlay-text').textContent = text;
    $('overlay-sub').textContent = sub;
    const overlay = $('overlay');
    overlay.classList.remove('pop');
    void overlay.offsetWidth;
    overlay.classList.add('pop');
    overlay.hidden = false;
}
const hideOverlay = () => { $('overlay').hidden = true; };

function onHint() {
    if (!play || decoration.solved || transition) return;
    const now = current();
    // 光らせているヒントがあれば、数えずに同じヒントを見せる
    if (shownHint) return showTip(shownHint.text, 'hint');
    let hint;
    if (play.kind === 'local') {
        const result = localCommand({ type: 'hint' });
        if (!result.ok) return;
        hint = result.hint;
    } else if (play.coop) {
        if (play.countdown || !play.view.players[play.view.seat]) return;
        hint = suggest(now.entry.type, now.entry.puzzle, now.state);
        if (!hint) return;
        coopQueue({ hint: true });
    } else {
        if (play.countdown) return;
        hint = suggest(now.entry.type, now.entry.puzzle, now.state);
        if (!hint) return;
        sendOnline({ type: 'hint', index: play.index });
        play.hinted.add(play.index);
        store.saveResume(KEYS.online, onlineSave());
    }
    music.play('notify');
    decoration = { highlight: hint.cells };
    const penalty = !play.coop && (play.kind === 'online' || isTimed(play.session)) ? `（+${HINT_PENALTY_MS / 1000}秒）` : '';
    const answerOnly = hint.answerOnly ? '（理由は示せないので、答えを示します）' : '';
    const type = getType(now.entry.type);
    const target = type.applyInput(now.entry.puzzle, now.state, hint.input);
    const sets = setKeys(type.initialState(now.entry.puzzle));
    shownHint = { before: now.state, target, sets, text: `${hint.message}${answerOnly}${penalty}` };
    refreshBoard(); // 光らせてから、カードの位置を決める
    showTip(shownHint.text, 'hint');
    renderHeader();
}

function onReset() {
    // オンラインの対戦が終わったあとは、このボタンで結果の窓を開き直す（閉じたあとも再戦に進めるように）
    if (play?.kind === 'online' && play.resultShown) return openOnlineResult();
    if (play?.kind === 'local' && play.session.phase === 'done' && !transition) return playAgain();
    boardCommand('reset');
}

// ---------- 上の帯・進み具合 ----------

function renderHeader() {
    if (!play) return;
    if (play.coop) return renderCoopHeader();
    const now = current();
    if (play.kind === 'local') {
        const session = play.session;
        const done = solvedCount(session);
        const label = difficultyLabel(now.entry.difficulty);
        const stage = session.setup.mode === 'stage' && STAGES ? stageById(STAGES, session.setup.stageId) : null;
        $('game-progress').textContent = stage ? stageName(stage) : session.puzzles.length > 1 ? `${Math.min(done + 1, session.puzzles.length)} / ${session.puzzles.length}・${label}` : label;
        const penalty = session.penaltyMs ? `<span class="penalty">+${formatTime(session.penaltyMs)}</span>` : '';
        $('timer').innerHTML = `${formatTime(session.phase === 'done' ? totalTime(session) - session.penaltyMs : clock.now())}${penalty}`;
        renderRacers(play.rival ? [
            { name: currentUser() || 'あなた', me: true, solved: done, total: session.phase === 'done' ? totalTime(session) : null, count: session.puzzles.length },
            { name: `CPU（${LEVEL_OPTIONS.find(l => l.id === play.rival.level).label}）`, cpu: true, solved: play.rival.times.filter(t => t <= clock.now()).length, total: play.rival.times[play.rival.times.length - 1], count: session.puzzles.length }
        ] : null);
        return;
    }
    const view = play.view;
    const me = view.players[view.seat];
    const elapsed = Math.max(0, serverElapsed());
    const finished = nextIndex(me) < 0;
    $('game-progress').textContent = `${Math.min(play.index + 1, view.puzzles.length)} / ${view.puzzles.length}`;
    const penalty = me.penaltyMs ? `<span class="penalty">+${formatTime(me.penaltyMs)}</span>` : '';
    $('timer').innerHTML = `${formatTime(finished ? me.solvedAt[me.solvedAt.length - 1] : elapsed)}${penalty}`;
    renderRacers(view.players.map((player, seat) => {
        const solved = solvedBy(player, elapsed);
        const total = solved === view.puzzles.length ? totalOf(player) : null;
        return { name: seat === view.seat ? (currentUser() || 'あなた') : player.name, me: seat === view.seat, cpu: player.isCPU, solved, total, count: view.puzzles.length };
    }));
}

function renderRacers(rows) {
    const node = $('racers');
    node.hidden = !rows;
    if (!rows) return;
    node.innerHTML = rows.map(row => `
        <div class="racer${row.me ? ' me' : ''}${row.cpu ? ' cpu' : ''}">
            <span class="racer-name">${escape(row.name)}</span>
            <span class="racer-bar"><i style="width:${(row.solved / row.count) * 100}%"></i></span>
            <span class="racer-time">${row.total !== null && row.solved === row.count ? formatTime(row.total) : `${row.solved}/${row.count}`}</span>
        </div>`).join('');
}

function startTicker() {
    stopTicker();
    ticker = setInterval(() => {
        if (scene !== 'game' || !play) return;
        if (play.kind === 'online') tickOnline();
        renderHeader();
    }, 250);
}
function stopTicker() {
    clearInterval(ticker);
    ticker = null;
}

// ---------- オンライン ----------

const serverElapsed = () => (play?.kind === 'online' ? play.controller.net.serverNow() - play.view.startAt : 0);

function beginOnline(controller) {
    const view = controller.getView();
    // 再戦の始まりは、新しい対戦の知らせより先に、前の対戦の（終わった）ビューのまま呼ばれることがある。
    // そのまま始めると、前の結果が出て盤面を操作できなくなるので、新しいビューが届くまで待つ（届いたら onOnlineUpdate が始める）
    if (play?.kind === 'online' && play.view.startAt === view.startAt) return;
    cancelTransition();
    closeDialogs();
    $('reset').textContent = '最初から'; // 前の対戦の「結果」や、1人用の「もう1問」を残さない
    const matchId = controller.lobby?.matchId ?? null;
    if (view.mode === 'coop') return beginCoop(controller, view, matchId);
    setCoopUi(false);
    const me = view.players[view.seat];
    if (!me) return online.leave(); // 早解きは、観戦の画面がない
    const index = Math.max(0, nextIndex(me) < 0 ? view.puzzles.length - 1 : nextIndex(me));
    play = {
        kind: 'online',
        controller,
        matchId,
        view,
        index,
        states: view.puzzles.map(entry => getType(entry.type).initialState(entry.puzzle)),
        history: view.puzzles.map(() => []),
        future: view.puzzles.map(() => []),
        marks: view.puzzles.map(() => null),
        metrics: [],
        hinted: new Set(), // ヒントを使った問題の番号
        queue: [],
        countdown: serverElapsed() < 0,
        resultShown: false
    };
    // 前回の分（同じ対戦で再読み込みしたとき）。matchId は部屋ごとの連番で、別の部屋の対戦と重なる。
    // 対戦ごとにサーバーが決める startAt と問題の組の目印も合うときだけ使い、盤面の形が合わない状態も使わない（古い保存は startAt がなく、捨てる）
    let allSolved = nextIndex(me) < 0;
    const saved = store.loadJson(KEYS.online, null);
    const signature = puzzleSignature(view);
    // 同じ対戦なのに盤面の形が合わない保存は、壊れた保存として残す。ほかの対戦の保存は捨てる
    if (saved?.matchId === matchId && saved.startAt === view.startAt && saved.signature === signature) {
        store.resumeFrom(KEYS.online, ({ states, history, hinted }) => {
            if (!Array.isArray(states) || states.length !== play.states.length || !states.every((state, i) => stateFits(play.states[i], state))) {
                throw new Error('盤面の形が合いません');
            }
            const initials = play.states;
            play.states = states;
            if (Array.isArray(hinted)) play.hinted = new Set(hinted.filter(Number.isInteger));
            // 「待った」の分（前の版の保存にはない）。形の合わない盤面より前は捨てる
            const at = history?.index;
            if (Array.isArray(history?.states) && Number.isInteger(at) && play.history[at]) {
                const unfit = history.states.map(state => stateFits(initials[at], state)).lastIndexOf(false);
                play.history[at] = history.states.slice(unfit + 1).slice(-UNDO_KEEP);
            }
            // 解けているのに、サーバーがまだ認めていない問題（答えが届く前に読み込み直した）：先へ進めておくと、resyncOnline が答えを送る
            const first = nextIndex(me);
            if (first >= 0) {
                const isSolved = (i) => getType(view.puzzles[i].type).check(view.puzzles[i].puzzle, play.states[i]).solved;
                const next = resumeIndex(play.states, first, isSolved);
                allSolved = next >= play.states.length;
                play.index = Math.min(next, play.states.length - 1);
                // 順番を飛ばして解けた形になっている保存（ふつうは起きない）は、そこまで来たときに答えを送れないので戻す
                for (let i = next + 1; i < play.states.length; i++) {
                    const entry = view.puzzles[i];
                    if (!isSolved(i)) continue;
                    play.states[i] = getType(entry.type).initialState(entry.puzzle);
                    play.history[i] = [];
                }
            }
        });
    } else if (saved) store.removeItem(KEYS.online);
    showScene('game');
    mountBoard();
    startTicker();
    tickOnline();
    if (allSolved) showOnlineWaiting();
    onOnlineUpdate();
}

// 問題の組の目印（種類・難しさ・問題の中身。問題が変われば変わる）
function puzzleSignature(view) {
    const text = JSON.stringify(view.puzzles.map(entry => [entry.type, entry.difficulty, entry.puzzle]));
    return `${view.puzzles.length}:${hashSeed(text)}`;
}

function onOnlineUpdate() {
    if (play?.kind !== 'online') return;
    const view = play.controller.getView();
    if (!view) return;
    // 別の対戦（再戦）のビューが届いた：最初から始め直す
    if (view.startAt !== play.view.startAt) return beginOnline(play.controller);
    if (play.coop) return onCoopUpdate(view);
    const before = play.view;
    play.view = view;
    // ほかの人が解いたら知らせる（自分の番の概念はないので、相手の進みは notify）
    const othersSolved = (v) => v.players.reduce((sum, p, seat) => sum + (seat === v.seat ? 0 : p.solvedAt.filter(t => t !== null).length), 0);
    if (before && !play.countdown && othersSolved(view) > othersSolved(before) && view.players.some((p, s) => s !== view.seat && !p.isCPU)) music.play('notify');
    const me = view.players[view.seat];
    if (me.wrong > (before?.players[view.seat].wrong ?? 0)) {
        music.play('error');
        showTip('答えがちがいました（+30秒）。盤面を見直しましょう', 'error');
        play.rejected = true;
    }
    flushQueue();
    resyncOnline();
    renderHeader();
    // 観戦の描画で例外が出ても、結果の窓は必ず出す
    try {
        if (play.waiting) updateRivalsButtons();
        if ($('rivals-dialog')?.open) refreshRivals();
    } catch (error) {
        console.error(error);
    }
    if (view.phase === 'end') showOnlineResult();
}

// 送った答えがサーバーに届かなかった・断られたとき、端末だけ先へ進んだままにならないよう、サーバーの番号に合わせる。
// 送ってから RESEND_MS たってもサーバーが進んでいなければ、手元の盤面が解けていれば1回だけ送り直し、だめなら（または断られたなら）その問題からやり直す
const RESEND_MS = 8000;
function resyncOnline() {
    if (play?.kind !== 'online' || play.view.phase !== 'playing' || transition || play.countdown || play.queue.length) return;
    const view = play.view;
    const server = nextIndex(view.players[view.seat]);
    const local = play.waiting ? view.puzzles.length : play.index;
    if (server < 0 || server >= local) {
        play.rejected = false;
        return;
    }
    const sent = play.sent?.[server];
    if (!play.rejected && sent && Date.now() - sent.at < RESEND_MS) return;
    const entry = view.puzzles[server];
    const type = getType(entry.type);
    if (!play.rejected && (sent?.tries ?? 0) < 2 && type.check(entry.puzzle, play.states[server]).solved) {
        (play.sent ??= {})[server] = { at: Date.now(), tries: (sent?.tries ?? 0) + 1 };
        sendOnline({ type: 'submit', index: server, state: play.states[server] });
        return;
    }
    // やり直し：サーバーが認めた番号の問題から、手元の盤面を最初に戻す
    play.rejected = false;
    play.waiting = false;
    cancelTransition();
    hideOverlay();
    for (let i = server; i < play.states.length; i++) {
        play.states[i] = getType(view.puzzles[i].type).initialState(view.puzzles[i].puzzle);
        play.history[i] = [];
        play.future[i] = [];
        play.marks[i] = null;
        if (play.sent) delete play.sent[i];
    }
    play.index = server;
    store.saveResume(KEYS.online, onlineSave());
    mountBoard();
    showTip('答えがサーバーに認められませんでした。この問題からやり直してください', 'error');
}

// 「待った」は、今の問題の新しい方から UNDO_KEEP 個だけ残す（解き終えた問題には戻らない）
const onlineSave = () => ({
    matchId: play.matchId,
    startAt: play.view.startAt,
    signature: puzzleSignature(play.view),
    states: play.states,
    history: { index: play.index, states: play.history[play.index].slice(-UNDO_KEEP) },
    hinted: [...play.hinted]
});

// 返事を待っている間に送れなかった操作は、並べておいて次の知らせで送る
function sendOnline(command) {
    play.queue.push(command);
    flushQueue();
}
// 切れている間と、つなぎ直して部屋に戻るまでは送らずに並べておき、戻ったら（250ms ごとの tickOnline で）送る
function flushQueue() {
    if (play?.kind !== 'online' || !play.controller.net.isReady()) return;
    while (play.queue.length && play.controller.send(play.queue[0])) play.queue.shift();
}

function tickOnline() {
    const elapsed = serverElapsed();
    if (elapsed < 0) {
        play.countdown = true;
        // 数字が変わったときだけ描く（250ms ごとに作り直すと、出現のアニメーションが毎回やり直されて点滅する）
        const count = String(Math.ceil(-elapsed / 1000));
        if (play.countdownShown !== count) {
            play.countdownShown = count;
            showOverlay(count, 'まもなく始まります');
        }
    } else if (play.countdown) {
        play.countdown = false;
        hideOverlay();
        music.play('turn');
    }
    if (play.coop) return flushCoop();
    flushQueue();
    resyncOnline();
    sendLive();
}

// 解いている途中の盤面を、解き終えた人が見られるように送る（見る人がいるときだけ。変わったときだけ、LIVE_INTERVAL_MS ごと）
const LIVE_INTERVAL_MS = 1500;
function sendLive() {
    if (play?.kind !== 'online' || play.countdown || play.waiting || transition || decoration.solved || play.view.phase !== 'playing') return;
    const view = play.view;
    if (nextIndex(view.players[view.seat]) < 0) return;
    if (!view.players.some((p, s) => s !== view.seat && !p.isCPU && !p.left && nextIndex(p) < 0)) return;
    if (!play.controller.net.isReady()) return;
    const now = current();
    const state = now.state;
    if (play.liveSent?.state === state && play.liveSent.index === play.index) return;
    if (Date.now() - (play.liveSentAt ?? 0) < LIVE_INTERVAL_MS) return;
    if (getType(now.entry.type).check(now.entry.puzzle, state).solved) return;
    if (!play.controller.send({ type: 'progress', index: play.index, state })) return;
    play.liveSent = { index: play.index, state };
    play.liveSentAt = Date.now();
}

function onlineInput(input) {
    if (play.countdown) return;
    const now = current();
    const type = getType(now.entry.type);
    const next = type.applyInput(now.entry.puzzle, now.state, input);
    if (next === now.state) return;
    pushState(play, play.index, next);
    store.saveResume(KEYS.online, onlineSave());
    playInputSound(input);
    keepOrClearHint(() => next, tapTypeOf(now.entry), now.state);
    if (type.check(now.entry.puzzle, next).solved) {
        sendOnline({ type: 'submit', index: play.index, state: next });
        (play.sent ??= {})[play.index] = { at: Date.now(), tries: 1 };
        const solvedIndex = play.index;
        const finished = solvedIndex + 1 >= play.view.puzzles.length;
        if (!finished) play.index++;
        showSolved(solvedIndex, finished);
        return;
    }
    refreshBoard();
}

function showOnlineWaiting() {
    if (play?.kind !== 'online' || play.view.phase === 'end') return;
    play.waiting = true;
    showOverlay('完走', 'ほかの人を待っています');
    setStatus('全部解きました。ほかの人を待っています');
    updateRivalsButtons();
}

function showOnlineResult() {
    if (play.resultShown) return;
    play.resultShown = true;
    cancelTransition();
    hideOverlay();
    store.removeItem(KEYS.online);
    const view = play.view;
    const mine = view.ranking.find(row => row.seat === view.seat);
    const stats = loadStats();
    recordOnline(stats, mine?.rank, `${play.matchId}:${view.startAt}`);
    onGameResult({ mode: 'online', id: `${GAME}-online-${play.matchId}`, outcome: mine?.rank === 1 ? 'win' : 'loss', totalMs: mine?.total ?? null, rank: mine?.rank ?? null });
    saveStats(stats);
    music.play(mine?.rank === 1 ? 'win' : 'lose');
    $('result-title').textContent = mine?.rank === 1 ? '1位' : `${mine?.rank ?? '-'}位`;
    $('result-summary').innerHTML = mine?.total !== null && mine?.total !== undefined ? `合計 <strong>${formatTime(mine.total)}</strong>` : `${mine?.solved ?? 0} 問を解きました`;
    $('log').innerHTML = view.ranking.map(row => {
        const player = view.players[row.seat];
        const name = row.seat === view.seat ? (currentUser() || 'あなた') : player.name;
        const extra = [player.hints ? `ヒント${player.hints}` : '', player.wrong ? `ミス${player.wrong}` : '', player.isCPU ? 'CPU' : ''].filter(Boolean).join('・');
        const time = row.total !== null ? formatTime(row.total) : `${row.solved}/${view.puzzles.length}`;
        return `<li class="${row.seat === view.seat ? 'me' : ''}"><span>${row.rank}. ${escape(name)} <span class="meta">${extra}</span></span><span class="time">${time}</span></li>`;
    }).join('');
    $('again').textContent = 'もう一度';
    $('again').hidden = false;
    renderShare(null);
    retryButton.hidden = true;
    $('reset').textContent = '結果';
    openOnlineResult();
}

// オンラインの結果の窓を出す（中身は showOnlineResult で書いたまま）
function openOnlineResult() {
    updateRivalsButtons();
    if (!$('result-dialog').open) $('result-dialog').showModal();
}

// ---------- 協力（同じ盤を全員で埋める） ----------
// 入力は自分の画面に先に出し、番号を付けてサーバーに送る。画面の盤面は「サーバーの盤面＋まだ当たっていない自分の入力」で作り直すので、ずれはサーバーに合う
// 返事（view.ack）を待つ間の入力は、ためて次にまとめて送る。返事がなければ同じ番号で送り直す（サーバーは同じ番号を2回当てない）

const COOP_SEND_MS = 300;    // 送る間隔の下限
const COOP_RESEND_MS = 4000;

// 協力では使わない道具（最初から・やり直し・目印）を隠す
function setCoopUi(on) {
    $('reset').hidden = on;
    actions.redo.hidden = on;
    actions.mark.hidden = on;
    if (on) actions.unmark.hidden = true;
    $('racers').classList.toggle('coop', on);
}

function beginCoop(controller, view, matchId) {
    const index = Math.min(view.index, view.puzzles.length - 1);
    play = {
        kind: 'online',
        coop: true,
        controller,
        matchId,
        view,
        index,
        state: view.board,
        owners: view.owners,
        pending: [],   // まだサーバーが当てていない自分の操作
        inflight: 0,   // 送って返事を待っている最後の番号
        lastId: view.ack,
        sentAt: 0,
        countdown: controller.net.serverNow() < view.startAt,
        resultShown: false
    };
    setCoopUi(true);
    showScene('game');
    mountBoard();
    startTicker();
    tickOnline();
    onOnlineUpdate();
}

function rebuildCoop() {
    const view = play.view;
    let state = view.board;
    let owners = view.owners;
    const entry = view.puzzles[play.index];
    for (const item of play.pending) {
        if (!item.input || item.index !== view.index) continue;
        const done = applyCoopInput(entry, state, owners, view.seat, item.input);
        if (done) ({ board: state, owners } = done);
    }
    play.state = state;
    play.owners = owners;
}

function onCoopUpdate(view) {
    play.view = view;
    play.pending = play.pending.filter(item => item.id > view.ack);
    if (play.inflight && view.ack >= play.inflight) play.inflight = 0;
    flushCoop();
    renderHeader();
    if (transition || play.resultShown) return;
    if (view.index > play.index) return showCoopSolved();
    const shown = JSON.stringify([play.state, play.owners]);
    rebuildCoop();
    if (JSON.stringify([play.state, play.owners]) === shown) return updateActions();
    // ほかの人の手で、示した手がもう合わなくなったら、光を消す
    if (shownHint && hintProgress(shownHint.before, shownHint.target, play.state, shownHint.sets) !== 'open') clearHint();
    refreshBoard();
}

// 解けた盤面を少し見せてから、次の問題か結果へ
function showCoopSolved() {
    const last = play.view.last;
    const entry = play.view.puzzles[play.index];
    decoration = { solved: true };
    shownHint = null;
    hideTip();
    if (last?.index === play.index) {
        play.state = last.board;
        play.owners = last.owners;
        board.update(last.board, { solved: true, owners: last.owners });
    }
    updateActions();
    music.play('gain');
    setStatus(`正解！ ${getType(entry.type).name}が解けました`, 'solved');
    transition = Motion.afterIdle(() => {
        transition = null;
        if (!play?.coop) return;
        if (play.view.phase === 'end') return showCoopResult();
        play.index = play.view.index;
        rebuildCoop();
        mountBoard();
    }, SOLVED_PAUSE_MS);
    renderHeader();
}

function coopQueue(item) {
    play.lastId = Math.max(Date.now(), play.lastId + 1);
    play.pending.push({ id: play.lastId, index: play.index, ...item });
    flushCoop();
}

function flushCoop() {
    if (!play?.coop || !play.pending.length || play.view.phase !== 'playing') return;
    const now = Date.now();
    if (now - play.sentAt < (play.inflight ? COOP_RESEND_MS : COOP_SEND_MS)) return;
    if (!play.controller.net.isReady()) return;
    const items = play.pending.slice(0, COOP_BATCH_MAX);
    if (!play.controller.send({ type: 'coop', items })) return;
    play.inflight = items[items.length - 1].id;
    play.sentAt = now;
}

function coopInput(input) {
    if (play.countdown || !play.view.players[play.view.seat] || play.view.index !== play.index) return;
    const now = current();
    const done = applyCoopInput(now.entry, play.state, play.owners, play.view.seat, input);
    if (!done) return;
    play.state = done.board;
    play.owners = done.owners;
    coopQueue({ input });
    playInputSound(input);
    keepOrClearHint(() => done.board, tapTypeOf(now.entry), now.state);
    refreshBoard();
}

// 「待った」は自分の直前の入力だけ（戻した盤面は、サーバーの返事で出る）
function coopUndo() {
    if (play.countdown || !(play.view.canUndo || play.pending.some(item => item.input))) return;
    music.play('cancel');
    clearHint();
    refreshBoard();
    coopQueue({ undo: true });
}

function updateCoopActions() {
    const open = !decoration.solved && Boolean(play.view.players[play.view.seat]);
    $('undo').disabled = !open || !(play.view.canUndo || play.pending.some(item => item.input));
    $('hint').disabled = !open;
    actions.unmark.hidden = true;
}

const coopName = (view, seat) => (seat === view.seat ? (currentUser() || 'あなた') : view.players[seat].name);

// 上の帯：経過した時間と、全員の名前（盤の印と同じ番号と色）とヒントの回数
function renderCoopHeader() {
    const view = play.view;
    $('game-progress').textContent = `${play.index + 1} / ${view.puzzles.length}・協力`;
    const end = view.phase === 'end' ? view.solvedAt[view.solvedAt.length - 1] : null;
    $('timer').textContent = formatTime(end ?? Math.max(0, serverElapsed()));
    const node = $('racers');
    node.hidden = false;
    const html = view.players.map((player, seat) => `
        <span class="coop-member${seat === view.seat ? ' me' : ''}${player.left ? ' left' : ''}">
            <b class="coop-no seat-${seat + 1}">${seat + 1}</b><span class="coop-name">${escape(coopName(view, seat))}</span>
            <span class="coop-meta">${player.left ? '抜けました' : `ヒント${player.hints}`}</span>
        </span>`).join('');
    // 変わったときだけ描く（早解きの行が残っていれば描き直す）
    if (node.dataset.coop !== html || !node.querySelector('.coop-member')) {
        node.innerHTML = html;
        node.dataset.coop = html;
    }
}

function showCoopResult() {
    if (play.resultShown) return;
    play.resultShown = true;
    cancelTransition();
    hideOverlay();
    const view = play.view;
    decoration = { solved: true };
    board.update(play.state, { solved: true, owners: play.owners });
    updateActions();
    const total = view.solvedAt[view.solvedAt.length - 1];
    const hints = view.players.reduce((sum, p) => sum + p.hints, 0);
    const watching = !view.players[view.seat];
    // 勝ち負けはないので、遊んだ回数だけ数える（観戦の人の端末の記録は変えない）
    if (!watching) {
        const stats = loadStats();
        recordOnline(stats, null, `${play.matchId}:${view.startAt}`);
        saveStats(stats);
    }
    music.play('win');
    $('result-title').textContent = '全員でクリア';
    $('result-summary').innerHTML = `合計 <strong>${formatTime(total)}</strong><br>ヒント ${hints}回`;
    const times = view.solvedAt.map((at, i) => `<li><span>${i + 1}問め</span><span class="time">${formatTime(at - (i ? view.solvedAt[i - 1] : 0))}</span></li>`);
    const members = view.players.map((player, seat) => `<li class="${seat === view.seat ? 'me' : ''}"><span><b class="coop-no seat-${seat + 1}">${seat + 1}</b> ${escape(coopName(view, seat))}</span><span class="time">ヒント${player.hints}</span></li>`);
    $('log').innerHTML = [...times, ...members].join('');
    $('again').textContent = 'もう一度';
    $('again').hidden = watching;
    renderShare(null);
    retryButton.hidden = true;
    $('reset').textContent = '結果';
    $('reset').hidden = false;
    setStatus('全員でクリア', 'solved');
    openOnlineResult();
}

// ---------- ほかの人の盤面（解き終えたあと） ----------

// 見られる盤面を持つ席（自分以外で、解けた問題が1つでもある席か、解いている途中の盤面が届いている席）。サーバーは解き終えた人にしか boards・live を送らない
const rivalSeats = (view) => (view.boards ? view.players.map((_, seat) => seat).filter(seat => view.boards[seat]?.some(Boolean) || view.live?.[seat]) : []);
const rivalName = (view, seat) => view.players[seat].name + (view.players[seat].isCPU ? '（CPU）' : '');

// 完走の待ち画面と結果の窓に「ほかの人の盤面を見る」を出す（見られる盤面がなければ出さない）
function updateRivalsButtons() {
    if (play?.kind !== 'online') return;
    const has = rivalSeats(play.view).length > 0;
    let waiting = $('rivals-open-waiting');
    if (!waiting) {
        waiting = document.createElement('button');
        waiting.id = 'rivals-open-waiting';
        waiting.type = 'button';
        waiting.className = 'link rivals-open';
        waiting.textContent = 'ほかの人の盤面を見る';
        waiting.addEventListener('click', openRivals);
        document.querySelector('#overlay .overlay-card').append(waiting);
    }
    waiting.hidden = !(has && play.waiting && !$('overlay').hidden);
    const resultOpen = $('result-dialog').open || play.resultShown;
    let result = $('rivals-open-result');
    if (resultOpen && has && !result) {
        result = document.createElement('button');
        result.id = 'rivals-open-result';
        result.type = 'button';
        result.className = 'link rivals-open';
        result.textContent = 'ほかの人の盤面を見る';
        result.addEventListener('click', openRivals);
        $('log').after(result);
    }
}

let rivals = { seat: null, index: 0, board: null };

function openRivals() {
    if (play?.kind !== 'online') return;
    const view = play.view;
    const seats = rivalSeats(view);
    if (!seats.length) return;
    let dialog = $('rivals-dialog');
    if (!dialog) {
        dialog = document.createElement('dialog');
        dialog.id = 'rivals-dialog';
        dialog.className = 'dialog';
        dialog.innerHTML = `<div class="dialog-body" tabindex="-1" autofocus>
            <div class="dialog-head"><h2>ほかの人の盤面</h2><button type="button" class="icon-button close" aria-label="閉じる" data-close>
                <svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
            <div id="rivals-who" class="segmented" role="radiogroup" aria-label="対戦相手"></div>
            <div id="rivals-no" class="segmented" role="radiogroup" aria-label="問題"></div>
            <p id="rivals-note" class="result-summary"></p>
            <div id="rivals-board" class="rival-board"></div>
        </div>`;
        dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
        dialog.addEventListener('close', () => {
            rivals.board?.destroy();
            rivals.board = null;
            rivals.shown = null;
        });
        document.body.append(dialog);
    }
    if (!seats.includes(rivals.seat)) { rivals.seat = seats[0]; rivals.index = -1; }
    showRival();
    if (!dialog.open) dialog.showModal();
}

// 窓が開いている間に新しいビューが届いたとき：見られる席が変わっていれば選び直して、盤面を描き直す
function refreshRivals() {
    const seats = rivalSeats(play.view);
    if (!seats.length) return $('rivals-dialog').close();
    if (!seats.includes(rivals.seat)) { rivals.seat = seats[0]; rivals.index = -1; }
    showRival();
}

// 解いている途中の問題は、その人の「いま解いている問題」の番号のボタンで見る（リアルタイムで更新される）
function showRival() {
    const view = play.view;
    const seats = rivalSeats(view);
    const boards = view.boards[rivals.seat] ?? [];
    const live = view.live?.[rivals.seat] ?? null;
    const available = (i) => Boolean(boards[i]) || live?.index === i;
    if (!available(rivals.index)) rivals.index = live ? live.index : Math.max(0, boards.findIndex(Boolean));
    segmented($('rivals-who'), seats.map(seat => ({ value: seat, label: rivalName(view, seat) })), rivals.seat, 'seat', (value) => {
        rivals.seat = Number(value);
        rivals.index = -1;
        showRival();
    });
    segmented($('rivals-no'), view.puzzles.map((_, i) => ({ value: i, label: String(i + 1) })), rivals.index, 'index', (value) => {
        if (!available(Number(value))) return;
        rivals.index = Number(value);
        showRival();
    });
    $('rivals-no').querySelectorAll('button').forEach((button, i) => { button.disabled = !available(i); });
    const entry = view.puzzles[rivals.index];
    const player = view.players[rivals.seat];
    const watching = !boards[rivals.index] && live?.index === rivals.index;
    $('rivals-note').textContent = watching ? `${rivals.index + 1} 問め：いま解いている途中です（リアルタイムで更新されます）` : `${rivals.index + 1} 問め：${formatTime(player.solvedAt[rivals.index])} で解きました`;
    const state = watching ? live.state : boards[rivals.index];
    // 同じ盤面なら描き直さない（ビューが届くたびに点滅させない）
    if (rivals.board && rivals.shown === JSON.stringify(state) && rivals.shownKey === `${rivals.seat}:${rivals.index}`) return;
    rivals.board?.destroy();
    rivals.board = null;
    $('rivals-board').textContent = '';
    rivals.shown = JSON.stringify(state);
    rivals.shownKey = `${rivals.seat}:${rivals.index}`;
    // 届いた盤面は信用しない（形が合わない・描けないときは「表示できません」にして、先の処理を止めない）
    try {
        const type = getType(entry.type);
        if (!stateFits(type.initialState(entry.puzzle), state)) throw new Error('盤面の形が合いません');
        rivals.board = type.render($('rivals-board'), entry.puzzle, state, { readOnly: true });
        rivals.board.update(state, { solved: !watching });
    } catch (error) {
        console.error(error);
        try { rivals.board?.destroy(); } catch { /* 描きかけの後始末 */ }
        rivals.board = null;
        $('rivals-board').textContent = '表示できません';
    }
}

// ---------- 遊び方 ----------

function openHelp() {
    if (play?.kind === 'local' && scene === 'game' && !transition) clock.stop();
    $('help-dialog').showModal();
}

// 1人用の次の遊び（結果の「もう1問」と、解けた盤の下の「もう1問」）
function playAgain() {
    const mode = play?.session.setup.mode ?? settings.mode;
    if (mode === 'daily') return goHome();
    if (mode === 'stage' && STAGES) {
        const current = stageById(STAGES, play.session.setup.stageId);
        return startStage(nextStage(STAGES, current?.id) ?? current ?? firstOpen(STAGES, loadCleared(), settings.difficulty));
    }
    if (mode === 'attack') {
        const { plan, cpuLevel, bestKey: key } = play.session.setup;
        startLocal({ mode, plan: planSet({ seed: createSeed(), difficulty: plan[0].difficulty, count: plan.length, avoid: lastPlan, variant: variantOfSeed(plan[0].seed) }), cpuLevel, bestKey: key });
    } else {
        const [{ difficulty, seed }] = play.session.setup.plan;
        startLocal(freeSetup(difficulty, variantOfSeed(seed)));
    }
}

// 結果の「同じ問題をもう一度」。index.html はゲームごとのファイルなので、ここで作る
let retryButton = null;
function mountRetryButton() {
    retryButton = document.createElement('button');
    retryButton.type = 'button';
    retryButton.className = 'secondary';
    retryButton.textContent = '同じ問題をもう一度';
    retryButton.hidden = true;
    retryButton.addEventListener('click', () => {
        if (play?.kind !== 'local') return;
        $('result-dialog').close();
        startLocal({ ...play.session.setup, retry: true });
    });
    $('log').after(retryButton);
}

// 盤の下の1行と、ヒントのカード。index.html はゲームごとのファイルなので、ここで組み替える
let actions = null;
let tip = null;
const icon = (d) => `<svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;

function actionButton(label, path = '') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'action';
    button.innerHTML = path ? icon(path) : '';
    const text = document.createElement('span');
    text.textContent = label;
    button.append(text);
    return [button, text];
}

function mountGameUi() {
    // 盤とカードを入れる枠（カードは盤に重ねる）
    const stage = document.createElement('div');
    stage.className = 'stage-area';
    $('board').after(stage);
    const card = document.createElement('div');
    card.className = 'tip';
    card.hidden = true;
    card.setAttribute('role', 'status');
    const text = document.createElement('p');
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', '閉じる');
    close.innerHTML = icon('M6 6l12 12M18 6 6 18');
    close.addEventListener('click', () => { card.hidden = true; });
    card.append(text, close);
    stage.append($('board'), card);
    tip = { card, text, close };

    const [redo] = actionButton('やり直し', 'm15 14 5-5-5-5M20 9H9.500a5.5 5.5 0 0 0 0 11H13');
    const [mark, markLabel] = actionButton('ここから試す', 'M6 21V4h11l-2 4 2 4H6');
    const [unmark] = actionButton('目印を消す', 'M7 7l10 10M17 7 7 17');
    unmark.hidden = true;
    for (const [id, label] of [['undo', '待った'], ['hint', 'ヒント']]) {
        const button = $(id);
        button.className = 'action';
        const span = document.createElement('span');
        span.textContent = label;
        button.append(span);
    }
    $('reset').className = 'action';
    const bar = document.createElement('div');
    bar.className = 'actions';
    bar.append($('reset'), $('undo'), redo, mark, unmark, $('hint'));
    stage.after(bar);
    actions = { redo, mark, markLabel, unmark };
}

// ---------- 起動 ----------

function goHome() {
    if (play?.kind === 'online') return online.confirmLeave();
    if (play?.kind === 'local') {
        clock.stop();
        saveProgress(true);
    }
    play = null;
    closeDialogs();
    showScene('title');
}

function setup() {
    mountVariantUi();
    mountStageUi();
    mountRetryButton();
    mountGameUi();
    // 古い index.html に残っているタブは外し、遊び方はフリーだけなので、タブの列ごと隠す
    document.querySelectorAll('#mode-tabs button').forEach(b => b.remove());
    $('mode-tabs').hidden = true;
    $('help').innerHTML = helpHtml();
    renderHelpPictures($('help'));

    // 動きの速さ：CSS のアニメーションの長さに倍率を掛け、「なし」なら動かさない
    const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
    applyScale();
    Motion.onSpeedChange(applyScale);

    $('start').addEventListener('click', (event) => {
        if (settings.mode === 'daily') return startDaily();
        // 解きかけがあるときは、2回押すと始める
        if (store.loadJson(KEYS.save) !== null) {
            if (startArmedAt === null) {
                startArmedAt = performance.now();
                $('start').textContent = '解きかけは消えます。もう一度押す';
                music.play('select');
                return;
            }
            // キーボードからの操作（detail が 0）は、二度押しにならないので待たせない
            if (event?.detail > 0 && performance.now() < startArmedAt + START_GUARD_MS) return;
        }
        startArmedAt = null;
        store.removeItem(KEYS.save);
        if (settings.mode === 'stage') return startStage(firstOpen(STAGES, loadCleared(), settings.difficulty));
        startLocal(newSetup());
    });
    $('resume').addEventListener('click', () => {
        const had = store.loadJson(KEYS.save) !== null;
        if (store.resumeFrom(KEYS.save, restart)) return;
        play = null;
        showScene('title');
        if (had) notifyBrokenSave();
    });
    $('online').addEventListener('click', () => online.open());
    $('open-help-title').addEventListener('click', openHelp);
    $('open-stats').addEventListener('click', openStats);
    $('open-help-game').addEventListener('click', openHelp);
    $('home').addEventListener('click', goHome);
    $('hint').addEventListener('click', onHint);
    $('undo').addEventListener('click', () => boardCommand('undo'));
    actions.redo.addEventListener('click', () => boardCommand('redo'));
    actions.mark.addEventListener('click', onMark);
    actions.unmark.addEventListener('click', () => boardCommand('unmark'));
    $('reset').addEventListener('click', onReset);
    $('again').addEventListener('click', () => {
        $('result-dialog').close();
        if (play?.kind === 'online') return online.rematch();
        playAgain();
    });
    $('result-home').addEventListener('click', () => {
        $('result-dialog').close();
        if (play?.kind === 'online') return online.leave();
        goHome();
    });
    document.querySelectorAll('[data-close]').forEach(button => button.addEventListener('click', () => button.closest('dialog').close()));
    $('help-dialog').addEventListener('close', () => {
        if (play?.kind === 'local' && scene === 'game' && play.session.phase === 'playing' && !transition && !document.hidden) clock.start();
    });

    // 裏に回ったら時計を止めて保存する（1人用）
    document.addEventListener('visibilitychange', () => {
        if (play?.kind !== 'local' || play.session.phase !== 'playing' || scene !== 'game') return;
        if (document.hidden) {
            clock.stop();
            saveProgress(true);
        } else if (!$('help-dialog').open && !transition) clock.start();
    });
    window.addEventListener('pagehide', () => saveProgress(true));

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', e => {
        if (!e.target.closest('input, textarea, select')) e.preventDefault();
    });

    showScene('title');
    registerServiceWorker();

    // ?play&difficulty=<難しさ>&seed=<数>：その問題のフリープレイをすぐ始める（確かめ用）
    const params = new URLSearchParams(location.search);
    if (params.has('play')) {
        const difficulty = isDifficulty(params.get('difficulty')) ? params.get('difficulty') : 'normal';
        const seed = Number.isFinite(Number(params.get('seed'))) && params.get('seed') !== null ? Number(params.get('seed')) : createSeed();
        startLocal({ mode: 'free', plan: [{ type: PUZZLE_TYPE.id, difficulty, seed }] });
    } else {
        // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
        online.boot();
    }

    // 確かめるときに使う
    window.__app = {
        get play() { return play; },
        get scene() { return scene; },
        get board() { return board; },
        get boardKey() { return boardKey; },
        get retryButton() { return retryButton; },
        get actions() { return actions; },
        get tip() { return tip; },
        settings,
        clock,
        online,
        startLocal,
        onInput,
        current
    };
}

setup();
