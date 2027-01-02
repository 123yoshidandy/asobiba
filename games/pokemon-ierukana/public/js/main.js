/**
 * 画面：タイトル・図鑑（プレイ）・結果
 * 判定は logic.js。ここは画面と保存だけ（途中経過は「設定＋操作の記録」で持ち、replay で作り直す）
 * 共有図鑑（みんなで埋める、1つだけの全世代の図鑑）は shared-dex.js の API で読み書きする。開いている間は数秒ごとに読みに行く
 */

import { GENS, GEN_INFO, TYPE_COLORS } from './gen-info.js';
import { POKEDEX } from './pokedex.js';
import { applyCommand, createGame, genProgress, hintPrefix, historyOf, inputAfterFailure, isComplete, judge, pokemonOf, progress, replay, suggest, targetsOf } from './logic.js';
import {
    createDexApi, mergeEntries, pollDelay, stateFromEntries
} from './shared-dex.js';
import { load, remove, save, saveResume } from './storage.js';
import { music } from './music.js';
import { currentUser, login, recordResult } from './netplay/user-stats.js';
import { GAME as GAME_ID, getDexApiUrl } from './dex-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';
import { renderHelpPictures } from './help-pictures.js';

const SPRITE_URL = no => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${no}.png`;
const HISTORY_LIMIT = 50;
const MIN_PER_GEN = '15〜20分';

const $ = id => document.getElementById(id);
const els = {
    title: $('screen-title'),
    game: $('screen-game'),
    dex: $('dex'),
    input: $('answer-input'),
    form: $('answer-form'),
    message: $('message'),
    count: $('count'),
    total: $('total'),
    modeLabel: $('mode-label'),
    typeHint: $('type-hint'),
    resume: $('resume'),
    genPicker: $('gen-picker'),
    modeNote: $('mode-note')
};

// 設定（タイトルで選ぶ。端末ごとに覚える）
const config = { mode: load('mode') === 'all' ? 'all' : 'gen', gen: GENS.includes(load('gen')) ? load('gen') : 1 };
let typeHint = load('typeHint') === true;
const closedGens = new Set(load('closedGens', []));

// 遊んでいるゲーム
let game = null; // logic.js の状態
let commands = []; // 操作の記録（ひとり用）
let hinted = null; // ヒントで示している図鑑番号
let hintCount = 0; // そのマスでヒントを押した回数（見せる文字数。保存はしない）
let shared = null; // 共有図鑑を開いているとき：{ createdAt, table, since, errors, lastChangeAt, timer, finished, sending }
const cards = new Map(); // no -> { root, body, key }
const genCounts = new Map(); // gen -> { el }

// 共有図鑑の API（つなぐ先がなければ null。タイトルのボタンを出さない）
const dexApiUrl = getDexApiUrl();
const dexApi = dexApiUrl ? createDexApi({ baseUrl: dexApiUrl }) : null;

// ---- 保存 ----

function saveGame() {
    if (shared) return;
    saveResume('save', { mode: game.mode, gen: game.gen, startedAt: game.startedAt, commands });
}

function loadSaved() {
    const data = load('save');
    if (!data || !Array.isArray(data.commands)) return null;
    const state = replay({ mode: data.mode, gen: data.gen, startedAt: data.startedAt }, data.commands);
    return isComplete(state) ? null : { state, commands: data.commands };
}

// ---- 画面の切り替え ----

function showTitle() {
    els.game.classList.add('hidden');
    els.title.classList.remove('hidden');
    renderTitle();
}

function showGame() {
    els.title.classList.add('hidden');
    els.game.classList.remove('hidden');
}

function genLabel(gen) {
    return `第${gen}世代 ${GEN_INFO[gen].region}`;
}

function renderTitle() {
    document.querySelectorAll('.mode-button').forEach(button => button.classList.toggle('active', button.dataset.mode === config.mode));
    els.genPicker.classList.toggle('hidden-picker', config.mode !== 'gen');
    els.genPicker.querySelectorAll('.gen-button').forEach(button => button.classList.toggle('active', Number(button.dataset.gen) === config.gen));
    if (config.mode === 'gen') {
        const total = targetsOf(config).length;
        els.modeNote.textContent = `${genLabel(config.gen)}（${GEN_INFO[config.gen].games}）の${total}匹。${MIN_PER_GEN}ほど`;
    } else {
        els.modeNote.textContent = `全${POKEDEX.length}匹。何日かに分けて遊べます（自動で保存）`;
    }
    const saved = loadSaved();
    els.resume.classList.toggle('hidden', !saved);
    $('start').classList.toggle('primary-button', !saved); // 途中の対局があるときは「続きから」が主
    $('start').classList.toggle('secondary-button', Boolean(saved));
    // 進行中の記録があるときは、押すと最初からやり直すことが分かる文言にする（「続きから」と並ぶ）
    $('start').textContent = saved ? 'はじめから' : 'はじめる';
    if (saved) {
        const { done, total } = progress(saved.state);
        const label = saved.state.mode === 'gen' ? `第${saved.state.gen}世代` : '全世代';
        els.resume.textContent = `続きから（${label} ${done}/${total}）`;
    }
}

function setupTitle() {
    GENS.forEach(gen => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'gen-button';
        button.dataset.gen = String(gen);
        button.textContent = String(gen);
        button.setAttribute('aria-label', genLabel(gen));
        els.genPicker.appendChild(button);
    });
    els.genPicker.addEventListener('click', event => {
        const button = event.target.closest('.gen-button');
        if (!button) return;
        config.gen = Number(button.dataset.gen);
        save('gen', config.gen);
        music.play('select');
        renderTitle();
    });
    document.querySelectorAll('.mode-button').forEach(button => button.addEventListener('click', () => {
        config.mode = button.dataset.mode;
        save('mode', config.mode);
        music.play('select');
        renderTitle();
    }));
    $('start').addEventListener('click', () => {
        music.play('select');
        if (loadSaved()) $('restart-dialog').showModal();
        else startNew();
    });
    // 途中のゲームがあるときの確認。「やめる」・外側のタップ・Esc は、何も変えずに閉じる
    $('restart-yes').addEventListener('click', () => {
        $('restart-dialog').close();
        startNew();
    });
    $('restart-no').addEventListener('click', () => $('restart-dialog').close());
    $('restart-dialog').addEventListener('click', event => {
        if (event.target === $('restart-dialog')) $('restart-dialog').close();
    });
    els.resume.addEventListener('click', () => {
        const saved = loadSaved();
        if (!saved) return;
        music.play('select');
        begin(saved.state, saved.commands);
    });
    $('home').addEventListener('click', () => {
        music.play('select');
        leaveShared();
        showTitle();
    });
}

// ---- ゲームの始まりと終わり ----

function startNew({ mode, gen } = config) {
    remove('save');
    begin(createGame({ mode, gen, startedAt: Date.now() }), []);
}

// 図鑑の画面を作り直して出す（ひとり用と共有図鑑の共通）
function showDex(label, { title = label } = {}) {
    hinted = null;
    $('result-modal').classList.add('hidden');
    buildGrid();
    els.modeLabel.textContent = label;
    els.modeLabel.title = title;
    els.total.textContent = String(targetsOf(game).length);
    showGame();
    applyState();
    setMessage('', '');
    els.input.value = '';
}

function begin(state, record) {
    leaveShared();
    game = state;
    commands = record;
    showDex(game.mode === 'gen' ? `第${game.gen}世代` : '全世代');
    saveGame();
}

function finish() {
    const { total } = progress(game);
    const range = game.mode === 'gen' ? `${genLabel(game.gen)}の${total}匹` : `全${total}匹`;
    if (shared) {
        music.play('win');
        $('result-text').textContent = `共有図鑑の${range}を、みんなで全部そろえました。\n${countsText()}`;
    } else {
        remove('save');
        recordResult({ game: GAME_ID, id: `${GAME_ID}-${game.startedAt}`, outcome: 'win' });
        music.play('win');
        $('result-text').textContent = `${range}を、全部そろえました。`;
    }
    $('again').hidden = Boolean(shared); // 共有図鑑はみんなのものなので、やり直さない
    $('result-title').textContent = 'コンプリート！';
    $('result-modal').classList.remove('hidden');
}

// 人ごとの回答数（「あお 30匹 ／ みどり 42匹」。共有図鑑の答えは回答者名で数える）
function countsText() {
    const counts = new Map();
    game.answers.forEach(answer => {
        const who = answer.player || '?';
        counts.set(who, (counts.get(who) ?? 0) + 1);
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([who, n]) => `${who} ${n}匹`).join(' ／ ');
}

// ---- 図鑑の描画 ----

function buildGrid() {
    els.dex.textContent = '';
    cards.clear();
    genCounts.clear();
    const frag = document.createDocumentFragment();
    let currentGen = 0;
    let gridEl = null;
    for (const p of targetsOf(game)) {
        if (p.gen !== currentGen) {
            currentGen = p.gen;
            const gen = currentGen;
            const details = document.createElement('details');
            details.className = 'gen';
            details.dataset.gen = String(gen);
            details.open = game.mode === 'gen' || !closedGens.has(gen);
            const summary = document.createElement('summary');
            const title = document.createElement('span');
            title.className = 'gen-title';
            title.textContent = genLabel(gen);
            const games = document.createElement('span');
            games.className = 'gen-games';
            // 同時発売の組（「 / 」区切り）の途中で折り返さないよう、組ごとに nowrap の span にする
            GEN_INFO[gen].games.split(' / ').forEach((group, i) => {
                if (i) games.append(' / ');
                const groupEl = document.createElement('span');
                groupEl.className = 'gen-games-group';
                groupEl.textContent = group;
                games.appendChild(groupEl);
            });
            title.append(' ', games);
            const count = document.createElement('span');
            count.className = 'gen-count';
            summary.append(title, count);
            genCounts.set(gen, { el: count });
            details.appendChild(summary);
            gridEl = document.createElement('div');
            gridEl.className = 'grid';
            details.appendChild(gridEl);
            details.addEventListener('toggle', () => {
                if (game.mode !== 'all') return;
                if (details.open) closedGens.delete(gen);
                else closedGens.add(gen);
                save('closedGens', [...closedGens]);
            });
            frag.appendChild(details);
        }
        const root = document.createElement('div');
        root.className = 'card hidden-card';
        root.dataset.no = String(p.no);
        const noEl = document.createElement('span');
        noEl.className = 'card-no';
        noEl.textContent = `No.${String(p.no).padStart(4, '0')}`;
        const body = document.createElement('div');
        body.className = 'card-body';
        root.append(noEl, body);
        gridEl.appendChild(root);
        cards.set(p.no, { root, body, key: '' });
    }
    els.dex.appendChild(frag);
}

// 答えた人の名前（共有図鑑は回答者名。ひとりで答えた分は出さない）
const answerer = answer => answer?.player ?? '';

function renderCard(card, p, answered, answer) {
    card.body.textContent = '';
    if (answered) {
        card.root.className = 'card answered';
        const img = document.createElement('img');
        img.src = SPRITE_URL(p.no);
        img.alt = p.name;
        img.loading = 'lazy';
        img.width = 64;
        img.height = 64;
        // 画像が出ないとき（オフラインなど）は、タイプの色の丸で代わりに示す
        img.addEventListener('error', () => {
            const dot = document.createElement('div');
            dot.className = 'card-dot';
            dot.style.background = TYPE_COLORS[p.types[0]] ?? '#cbd5e1';
            img.replaceWith(dot);
        }, { once: true });
        const nameEl = document.createElement('div');
        nameEl.className = 'card-name';
        nameEl.textContent = p.name;
        card.body.append(img, nameEl);
        const who = answerer(answer);
        if (who) {
            const playerEl = document.createElement('div');
            playerEl.className = 'card-player';
            playerEl.textContent = who;
            card.body.append(playerEl);
        }
        return;
    }
    card.root.className = 'card hidden-card' + (hinted === p.no ? ' recommended' : '');
    card.body.textContent = '???';
    if (hinted === p.no) {
        const sug = suggest(game);
        const initialEl = document.createElement('div');
        initialEl.className = 'card-initial';
        // 2行に分けて、文字が増えてもマスの高さが変わらないようにする
        initialEl.textContent = sug ? `「${hintPrefix(p.no, hintCount)}」\nから・${sug.length}文字` : '';
        card.body.append(initialEl);
    }
    if (typeHint) {
        const typesEl = document.createElement('div');
        typesEl.className = 'card-types';
        typesEl.textContent = p.types.join(' / ');
        card.body.append(typesEl);
    }
}

// 状態を画面へ反映する（描き直す必要のあるカードだけ）
function applyState() {
    const answerOf = new Map(game.answers.map(a => [a.no, a]));
    for (const p of targetsOf(game)) {
        const card = cards.get(p.no);
        const answer = answerOf.get(p.no);
        const key = answer ? `a|${answerer(answer)}` : `h|${typeHint}|${hinted === p.no}`;
        if (card.key === key) continue;
        card.key = key;
        renderCard(card, p, Boolean(answer), answer);
    }
    const { done: count, total } = progress(game);
    els.count.textContent = String(count);
    els.total.textContent = String(total);
    for (const [gen, entry] of genProgress(game)) {
        genCounts.get(gen).el.textContent = `${entry.done} / ${entry.total}`;
    }
    els.typeHint.setAttribute('aria-pressed', String(typeHint));
}

function setMessage(kind, text) {
    els.message.className = kind;
    els.message.textContent = text;
}

// ---- 操作 ----

els.form.addEventListener('submit', event => {
    event.preventDefault();
    const raw = els.input.value.trim();
    if (!raw || !game) return;
    const result = judge(game, raw);
    if (result.kind === 'unknown') {
        music.play('error');
        setMessage('ng', `「${raw}」というポケモンは見つからない…`);
        els.input.select();
        return;
    }
    if (result.kind === 'out') {
        music.play('error');
        setMessage('ng', `${pokemonOf(result.no).name} は第${result.gen}世代。この範囲にはいません`);
        els.input.select();
        return;
    }
    if (result.kind === 'dup') {
        music.play('notify');
        const who = answerer(game.answers.find(a => a.no === result.no));
        setMessage('dup', `${pokemonOf(result.no).name} は回答済み！${who && shared ? `（${who}さん）` : ''}`);
        els.input.select();
        return;
    }
    if (result.kind !== 'ok') return;
    if (shared) {
        answerShared(result.no);
        return;
    }
    const command = { type: 'answer', no: result.no, ts: Date.now() };
    const applied = applyCommand(game, command);
    if (!applied.ok) return;
    game = applied.state;
    commands.push(command);
    if (hinted === result.no) hinted = null;
    els.input.value = '';
    setMessage('ok', `No.${result.no} ${pokemonOf(result.no).name} ゲット！`);
    applyState();
    if (isComplete(game)) {
        finish();
        return;
    }
    music.play('gain');
    saveGame();
    els.input.focus();
});

$('hint').addEventListener('click', () => {
    if (!game) return;
    const sug = suggest(game);
    if (!sug) return;
    music.play('draw');
    const before = hinted;
    hintCount = before === sug.no ? hintCount + 1 : 1;
    hinted = sug.no;
    if (before !== null && cards.has(before)) cards.get(before).key = '';
    cards.get(sug.no).key = '';
    // 折りたたんでいる世代なら開いて、そのマスまで運ぶ
    const details = cards.get(sug.no).root.closest('details');
    if (details && !details.open) details.open = true;
    applyState();
    cards.get(sug.no).root.scrollIntoView({ block: 'center' });
    setMessage('info', `No.${sug.no} は「${hintPrefix(sug.no, hintCount)}」から・${sug.length}文字`);
});

els.typeHint.addEventListener('click', () => {
    if (!game) return;
    music.play('select');
    typeHint = !typeHint;
    save('typeHint', typeHint);
    applyState();
});

// 「また遊ぶ」と「タイトルへ」
$('again').addEventListener('click', () => {
    music.play('select');
    startNew(game); // 終わった対局と同じ遊び方・世代で（タイトルの選びは変えない）
});
$('result-home').addEventListener('click', () => {
    music.play('select');
    leaveShared();
    $('result-modal').classList.add('hidden');
    showTitle();
});

// ---- 履歴 ----

// 「M/D HH:MM」形式
function formatTime(ts) {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function renderHistory() {
    const list = $('history-list');
    list.textContent = '';
    for (const answer of historyOf(game, HISTORY_LIMIT)) {
        const li = document.createElement('li');
        const time = document.createElement('span');
        time.className = 'history-time';
        time.textContent = formatTime(answer.ts);
        const name = document.createElement('span');
        name.className = 'history-name';
        name.textContent = pokemonOf(answer.no).name;
        const no = document.createElement('span');
        no.className = 'history-no';
        no.textContent = answerer(answer) ? `${answerer(answer)}・No.${answer.no}` : `No.${answer.no}`;
        li.append(time, name, no);
        list.appendChild(li);
    }
    const total = game.answers.length;
    const counts = shared && total > 0 ? `${countsText()}\n` : '';
    $('history-note').textContent = total === 0 ? 'まだ回答がありません'
        : counts + (total > HISTORY_LIMIT ? `全${total}件のうち直近${HISTORY_LIMIT}件を表示しています` : '');
}

// ---- 共有図鑑 ----
// 図鑑は1つだけ（合言葉はない）。答えは先着勝ちでサーバーが決め、開いている間は読みに行って、ほかの人の答えを足す
// 名前は全ゲーム共通の netplay.name。前の版が端末に覚えていた合言葉の一覧・取り込みの鍵（dexRecent・dexKeys）は、使わないので消す

function dexStatus(text) {
    $('dex-status').textContent = text;
}

// 名前の欄から、答えに付ける名前を決める（ログインの名前と同じ。12文字まで）。空なら ''
function dexName() {
    const name = login($('dex-name').value);
    $('dex-name').value = name;
    return name;
}

// 開いている途中で窓を閉じたら、あとから届いた返事は捨てる（始めた別の対局を、共有図鑑に切り替えない）
let dexTicket = 0;

function closeDexModal() {
    dexTicket++;
    $('dex-modal').classList.add('hidden');
}

function openDexModal() {
    $('dex-name').value = currentUser();
    dexStatus('');
    $('dex-modal').classList.remove('hidden');
}

async function openDex() {
    if (!dexName()) {
        dexStatus('名前を入れてください（答えたマスに出ます）');
        $('dex-name').focus();
        return;
    }
    music.play('select');
    dexStatus('開いています…');
    const ticket = ++dexTicket;
    try {
        const view = await dexApi.get();
        if (ticket !== dexTicket) return;
        $('dex-modal').classList.add('hidden');
        beginShared(view);
    } catch (error) {
        if (ticket !== dexTicket) return;
        music.play('error');
        dexStatus(`開けませんでした：${error.message}`);
    }
}

function beginShared(view) {
    leaveShared();
    const table = new Map();
    mergeEntries(table, view.entries);
    shared = {
        createdAt: view.createdAt, table, since: view.updatedAt,
        errors: 0, lastChangeAt: Date.now(), timer: null, finished: false, sending: false
    };
    game = stateFromEntries([...table.values()], view.createdAt);
    commands = [];
    showDex('共有図鑑');
    if (isComplete(game)) {
        shared.finished = true;
        finish();
    }
    schedulePoll();
}

function leaveShared() {
    if (!shared) return;
    clearTimeout(shared.timer);
    shared = null;
}

// 届いた答えを図鑑に足して描き直す。足した答えの配列を返す
function addEntries(entries) {
    const added = mergeEntries(shared.table, entries);
    if (added.length === 0) return added;
    game = stateFromEntries([...shared.table.values()], shared.createdAt);
    if (hinted !== null && shared.table.has(hinted)) hinted = null;
    applyState();
    if (isComplete(game) && !shared.finished) {
        shared.finished = true;
        finish();
    }
    return added;
}

function schedulePoll() {
    if (!shared) return;
    clearTimeout(shared.timer);
    const delay = pollDelay({ hidden: document.hidden, idleMs: Date.now() - shared.lastChangeAt, errors: shared.errors });
    if (delay !== null) shared.timer = setTimeout(pollShared, delay);
}

async function pollShared() {
    const target = shared;
    if (!target) return;
    try {
        const view = await dexApi.get(target.since);
        if (shared !== target) return;
        target.errors = 0;
        target.since = view.updatedAt;
        const added = addEntries(view.entries);
        if (added.length > 0) {
            target.lastChangeAt = Date.now();
            const last = added.at(-1);
            if (!target.finished) {
                setMessage('info', added.length === 1 ? `${last[1]}さんが ${pokemonOf(last[0]).name} をゲット` : `ほかの人の答えが ${added.length}匹 届きました`);
                music.play('notify');
            }
        }
    } catch {
        if (shared !== target) return;
        target.errors += 1;
    }
    schedulePoll();
}

// 開いている間だけ読みに行く。隠れたら止め、戻ったらすぐ読む
document.addEventListener('visibilitychange', () => {
    if (!shared) return;
    clearTimeout(shared.timer);
    if (!document.hidden) pollShared();
});

async function answerShared(no) {
    const target = shared;
    if (target.sending) return;
    const name = currentUser();
    if (!name) {
        setMessage('ng', '名前がありません。タイトルの「共有図鑑」で名前を入れてください');
        return;
    }
    target.sending = true;
    // 返事を待つ間に次の名前を打てるように、送る時点で欄を空にする
    const sent = els.input.value;
    els.input.value = '';
    setMessage('info', '送っています…');
    try {
        const result = await dexApi.answer(no, name);
        if (shared !== target) return;
        addEntries([result.entry]);
        target.lastChangeAt = Date.now();
        if (result.ok) {
            setMessage('ok', `No.${no} ${pokemonOf(no).name} ゲット！`);
            if (!target.finished) music.play('gain');
        } else {
            setMessage('dup', `${pokemonOf(no).name} は、${result.entry[1]}さんが先に答えていました`);
            music.play('notify');
        }
        schedulePoll();
    } catch (error) {
        if (shared !== target) return;
        music.play('error');
        els.input.value = inputAfterFailure(els.input.value, sent);
        if (els.input.value === sent) {
            setMessage('ng', `送れませんでした：${error.status === 429 ? error.message : '通信を確かめて、もう一度「回答」を押してください'}`);
        } else {
            // 次の名前を打ち始めていたら欄は変えず、どれが届かなかったかを知らせる
            setMessage('ng', `${pokemonOf(no).name} は送れませんでした${error.status === 429 ? `：${error.message}` : ''}`);
        }
    } finally {
        target.sending = false;
        els.input.focus();
    }
}

function setupShared() {
    $('dex-button').hidden = !dexApi;
    $('dex-button').addEventListener('click', () => {
        music.play('select');
        openDexModal();
    });
    $('close-dex').addEventListener('click', () => {
        music.play('cancel');
        closeDexModal();
    });
    $('dex-modal').addEventListener('click', event => {
        if (event.target === $('dex-modal')) closeDexModal();
    });
    $('dex-open-form').addEventListener('submit', event => {
        event.preventDefault();
        openDex();
    });
    remove('dexRecent');
    remove('dexKeys');
}

// ---- ダイアログ ----

function setupModal(modalId, closeId, ...openIds) {
    const modal = $(modalId);
    const close = () => modal.classList.add('hidden');
    $(closeId).addEventListener('click', () => {
        music.play('cancel');
        close();
    });
    modal.addEventListener('click', event => {
        if (event.target === modal) close();
    });
    openIds.forEach(id => $(id).addEventListener('click', () => {
        music.play('select');
        if (modalId === 'history-modal') renderHistory();
        modal.classList.remove('hidden');
    }));
}

// 画面を拡大させない（ふつうは css/style.css の touch-action で止まる。iOS は viewport の user-scalable を無視するので、2本指の操作を止める）
preventZoom();

// ヘッドレス Chrome での確認に使う
window.__app = {
    get game() { return game; },
    get shared() { return shared; },
    get commands() { return commands; },
    openDex,
    config,
    answer(no) {
        if (shared) return answerShared(no);
        const command = { type: 'answer', no, ts: Date.now() };
        const applied = applyCommand(game, command);
        if (!applied.ok) return false;
        game = applied.state;
        commands.push(command);
        applyState();
        if (isComplete(game)) finish(); else saveGame();
        return true;
    }
};

setupTitle();
setupShared();
setupModal('info-modal', 'close-info', 'open-help-title', 'open-help-game');
renderHelpPictures(document.getElementById('info-modal'));
setupModal('history-modal', 'close-history', 'open-history');
renderTitle();
registerServiceWorker();
