/**
 * 画面：タイトル・図鑑（プレイ）・結果
 * 判定は logic.js。ここは画面と保存だけ（途中経過は「設定＋操作の記録」で持ち、replay で作り直す）
 * 共有図鑑（合言葉で開く、みんなの全世代の図鑑）は shared-dex.js の API で読み書きする。開いている間は数秒ごとに読みに行く
 */

import { GENS, GEN_INFO, TYPE_COLORS } from './gen-info.js';
import { POKEDEX } from './pokedex.js';
import { applyCommand, createGame, genProgress, historyOf, isComplete, judge, mergeAnswers, pokemonOf, progress, replay, suggest, targetsOf } from './logic.js';
import { parseOldData } from './old-data.js';
import {
    createDexApi, forgetCode, formatCode, importToDex, isCode, mergeEntries, normalizeCode, pollDelay, rememberCode, stateFromEntries
} from './shared-dex.js';
import { load, remove, save } from './storage.js';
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
let shared = null; // 共有図鑑を開いているとき：{ code, createdAt, table, since, importOpen, errors, lastChangeAt, timer, finished, sending }
const cards = new Map(); // no -> { root, body, key }
const genCounts = new Map(); // gen -> { el }

// 共有図鑑の API（つなぐ先がなければ null。タイトルのボタンを出さない）
const dexApiUrl = getDexApiUrl();
const dexApi = dexApiUrl ? createDexApi({ baseUrl: dexApiUrl }) : null;

// ---- 保存 ----

function saveGame() {
    if (shared) return;
    save('save', { mode: game.mode, gen: game.gen, startedAt: game.startedAt, commands });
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
        if (loadSaved() && !confirm('途中のゲームは消えます。新しく始めますか？')) return;
        startNew();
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

function startNew() {
    remove('save');
    begin(createGame({ mode: config.mode, gen: config.gen, startedAt: Date.now() }), []);
}

// 図鑑の画面を作り直して出す（ひとり用と共有図鑑の共通）
function showDex(label, { title = label, small = false } = {}) {
    hinted = null;
    $('result-modal').classList.add('hidden');
    buildGrid();
    els.modeLabel.textContent = label;
    els.modeLabel.title = title;
    els.modeLabel.classList.toggle('mode-label-code', small);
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
        $('result-text').textContent = `共有図鑑 ${formatCode(shared.code)} の${range}を、みんなで全部そろえました。\n${countsText()}`;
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

// 答えた人の名前（共有図鑑と旧データの取り込みは回答者名。ひとりで答えた分は出さない）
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
        initialEl.textContent = sug ? `「${sug.initial}」から・${sug.length}文字` : '';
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
    hinted = sug.no;
    if (before !== null && cards.has(before)) cards.get(before).key = '';
    cards.get(sug.no).key = '';
    // 折りたたんでいる世代なら開いて、そのマスまで運ぶ
    const details = cards.get(sug.no).root.closest('details');
    if (details && !details.open) details.open = true;
    applyState();
    cards.get(sug.no).root.scrollIntoView({ block: 'center' });
    setMessage('info', `ヒント：No.${sug.no} は「${sug.initial}」から始まる ${sug.length} 文字`);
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
    startNew();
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
    // 共有図鑑：合言葉と、作った端末なら旧データの取り込み（ふつうの答えがまだないときだけ）
    $('history-dex').hidden = !shared;
    if (shared) {
        $('history-code').textContent = formatCode(shared.code);
        $('history-share').textContent = '';
        $('open-import-shared').hidden = !(shared.importOpen && importKeyOf(shared.code));
    }
}

// ---- 旧データの取り込み（ひとり用） ----

// 旧データを、全世代の図鑑に合流させる。途中の全世代のゲームがあればそこへ、なければ新しい全世代のゲームとして始める
// 世代ごとの途中のゲームがあるときは、そのゲームの範囲を変えないよう、先に終えてもらう
function runImport(text) {
    let parsed;
    try {
        parsed = parseOldData(text);
    } catch (error) {
        return { ok: false, text: `読めませんでした：${error.message}` };
    }
    const saved = loadSaved();
    if (saved && saved.state.mode !== 'all') {
        return { ok: false, text: '世代ごとのゲームの途中です。先にそのゲームを終えるか、タイトルから全世代で始めてから取り込んでください。' };
    }
    const base = saved ? saved.state : createGame({ mode: 'all', startedAt: Date.now() });
    const merged = mergeAnswers(base, parsed.answers);
    const record = [...(saved ? saved.commands : []), ...merged.commands];
    begin(merged.state, record);
    if (isComplete(merged.state)) finish();
    const skipped = parsed.invalid + parsed.duplicate + merged.already;
    return {
        ok: true,
        text: `${merged.added}匹を取り込みました。${skipped ? `（無視：形が正しくない ${parsed.invalid}・重複 ${parsed.duplicate + merged.already}）` : ''}`
    };
}

// ---- 共有図鑑 ----
// 図鑑は合言葉で開く。答えは先着勝ちでサーバーが決め、開いている間は読みに行って、ほかの人の答えを足す
// 端末に覚えるもの：最近開いた図鑑（dexRecent）、作った図鑑の取り込みの鍵（dexKeys）。名前は全ゲーム共通の netplay.name

const importKeyOf = code => load('dexKeys', {})?.[code] ?? null;
const saveImportKey = (code, key) => save('dexKeys', { ...(load('dexKeys', {}) ?? {}), [code]: key });

function rememberDex(code) {
    save('dexRecent', rememberCode(load('dexRecent', []), code, { at: Date.now(), count: shared?.code === code ? game.answers.length : undefined }));
}

function dexStatus(text) {
    $('dex-status').textContent = text;
}

// 名前の欄から、答えに付ける名前を決める（ログインの名前と同じ。12文字まで）。空なら ''
function dexName() {
    const name = login($('dex-name').value);
    $('dex-name').value = name;
    return name;
}

function renderRecent() {
    const list = $('dex-recent');
    list.textContent = '';
    // 前の形（8文字の合言葉）で覚えていたものは捨てる
    const recent = (load('dexRecent', []) ?? []).filter(item => isCode(item?.code));
    save('dexRecent', recent);
    for (const item of recent) {
        const li = document.createElement('li');
        const open = document.createElement('button');
        open.type = 'button';
        open.className = 'dex-recent-open';
        const code = document.createElement('span');
        code.className = 'dex-recent-code';
        code.textContent = formatCode(item.code);
        const note = document.createElement('span');
        note.className = 'dex-recent-note';
        note.textContent = [Number.isInteger(item.count) ? `${item.count}匹` : '', item.at ? formatTime(item.at) : ''].filter(Boolean).join('・');
        open.append(code, note);
        open.addEventListener('click', () => openDex(item.code));
        const forget = document.createElement('button');
        forget.type = 'button';
        forget.className = 'dex-recent-forget';
        forget.textContent = '×';
        forget.setAttribute('aria-label', `${formatCode(item.code)} を一覧から消す`);
        forget.addEventListener('click', () => {
            save('dexRecent', forgetCode(load('dexRecent', []), item.code));
            renderRecent();
        });
        li.append(open, forget);
        list.appendChild(li);
    }
}

function openDexModal(code = '') {
    $('dex-name').value = currentUser();
    if (code) $('dex-code').value = formatCode(code);
    dexStatus('');
    renderRecent();
    $('dex-modal').classList.remove('hidden');
}

async function openDex(raw) {
    const code = normalizeCode(raw);
    if (!code) {
        dexStatus('合言葉は3桁の数字です（例 042）');
        return;
    }
    if (!dexName()) {
        dexStatus('名前を入れてください（答えたマスに出ます）');
        $('dex-name').focus();
        return;
    }
    music.play('select');
    dexStatus('開いています…');
    try {
        const view = await dexApi.get(code);
        $('dex-modal').classList.add('hidden');
        beginShared(view);
    } catch (error) {
        music.play('error');
        dexStatus(error.status === 404 ? 'その合言葉の図鑑は見つかりません（1年だれも答えないと消えます）' : `開けませんでした：${error.message}`);
    }
}

async function createDex({ withImport = false } = {}) {
    if (!dexName()) {
        dexStatus('名前を入れてください（答えたマスに出ます）');
        $('dex-name').focus();
        return null;
    }
    music.play('select');
    dexStatus('作っています…');
    try {
        const created = await dexApi.create();
        saveImportKey(created.code, created.key);
        save('dexRecent', rememberCode(load('dexRecent', []), created.code, { at: Date.now(), count: 0 }));
        dexStatus('');
        if (!withImport) {
            $('dex-modal').classList.add('hidden');
            await openDex(created.code);
        }
        return created.code;
    } catch (error) {
        music.play('error');
        dexStatus(`作れませんでした：${error.message}`);
        return null;
    }
}

function beginShared(view) {
    leaveShared();
    const table = new Map();
    mergeEntries(table, view.entries);
    shared = {
        code: view.code, createdAt: view.createdAt, table, since: view.updatedAt, importOpen: view.importOpen,
        errors: 0, lastChangeAt: Date.now(), timer: null, finished: false, sending: false
    };
    game = stateFromEntries([...table.values()], view.createdAt);
    commands = [];
    showDex(`図鑑 ${formatCode(view.code)}`, { title: `共有図鑑 ${formatCode(view.code)}`, small: true });
    rememberDex(view.code);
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
    rememberDex(shared.code);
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
        const view = await dexApi.get(target.code, target.since);
        if (shared !== target) return;
        target.errors = 0;
        target.since = view.updatedAt;
        target.importOpen = view.importOpen;
        const added = addEntries(view.entries);
        if (added.length > 0) {
            target.lastChangeAt = Date.now();
            const last = added.at(-1);
            if (!target.finished) {
                setMessage('info', added.length === 1 ? `${last[1]}さんが ${pokemonOf(last[0]).name} をゲット` : `ほかの人の答えが ${added.length}匹 届きました`);
                music.play('notify');
            }
        }
    } catch (error) {
        if (shared !== target) return;
        target.errors += 1;
        if (error.status === 404) {
            setMessage('ng', 'この図鑑は見つからなくなりました');
            return;
        }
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
    setMessage('info', '送っています…');
    try {
        const result = await dexApi.answer(target.code, no, name);
        if (shared !== target) return;
        els.input.value = '';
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
        setMessage('ng', `送れませんでした：${error.status === 429 ? error.message : '通信を確かめて、もう一度「回答」を押してください'}`);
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
        $('dex-modal').classList.add('hidden');
    });
    $('dex-modal').addEventListener('click', event => {
        if (event.target === $('dex-modal')) $('dex-modal').classList.add('hidden');
    });
    $('dex-open-form').addEventListener('submit', event => {
        event.preventDefault();
        openDex($('dex-code').value);
    });
    $('dex-create').addEventListener('click', () => createDex());
    $('dex-create-import').addEventListener('click', () => {
        if (!dexName()) {
            dexStatus('名前を入れてください（答えたマスに出ます）');
            return;
        }
        $('dex-modal').classList.add('hidden');
        openImport({ shared: 'new' });
    });
    $('copy-dex').addEventListener('click', async () => {
        if (!shared) return;
        const url = new URL(location.href);
        url.search = `?dex=${shared.code}`;
        url.hash = '';
        const text = `ポケモンいえるかな の共有図鑑\n合言葉 ${formatCode(shared.code)}\n${url}`;
        try {
            await navigator.clipboard.writeText(text);
            $('history-share').textContent = 'コピーしました';
        } catch {
            $('history-share').textContent = text;
        }
    });
    $('open-import-shared').addEventListener('click', () => {
        $('history-modal').classList.add('hidden');
        openImport({ shared: shared.code });
    });
    // 招待のリンク（?dex=合言葉）で開いたら、共有図鑑のダイアログに合言葉を入れて出す
    const invited = normalizeCode(new URLSearchParams(location.search).get('dex'));
    if (invited && dexApi) openDexModal(invited);
}

// ---- 旧データの取り込み（ダイアログ。ひとり用と共有図鑑） ----
// target：null（ひとり用）・{ shared: 'new' }（新しい共有図鑑を作って取り込む）・{ shared: 合言葉 }（作った図鑑へ）

let importTarget = null;
let importing = false;

function importProgress(state) {
    const bar = $('import-progress');
    bar.hidden = !state;
    if (state) {
        bar.max = Math.max(1, state.total);
        bar.value = state.sent;
        $('import-result').textContent = `取り込み中… ${state.sent} / ${state.total}件`;
    }
}

function openImport(target = null) {
    music.play('select');
    importTarget = target;
    if (!importing) {
        $('import-result').textContent = '';
        importProgress(null);
    }
    $('import-lead').textContent = target
        ? '旧版（スプレッドシート版）の「みんなの部屋」の図鑑を、共有図鑑に移します。回答者名は旧版のまま図鑑と履歴に出ます。取り込めるのは、図鑑を作った端末から、ふつうの答えが入る前だけです。JSON のファイルを選ぶか、中身を貼り付けてください。'
        : '旧版（スプレッドシート版）の図鑑のデータを、全世代の図鑑に合流させます。JSON のファイルを選ぶか、中身を貼り付けてください。';
    $('import-modal').classList.remove('hidden');
}

async function runSharedImport(text) {
    let parsed;
    try {
        parsed = parseOldData(text);
    } catch (error) {
        return { ok: false, text: `読めませんでした：${error.message}` };
    }
    if (parsed.answers.length === 0) return { ok: false, text: '取り込める回答がありません。' };
    let code = importTarget.shared;
    if (code === 'new') {
        code = await createDex({ withImport: true });
        if (!code) return { ok: false, text: `図鑑を作れませんでした。${$('dex-status').textContent}` };
        importTarget = { shared: code }; // 途中で止まったら、同じ図鑑にもう一度取り込めば残りが入る
    }
    const key = importKeyOf(code);
    if (!key) return { ok: false, text: 'この図鑑を作った端末ではないので、取り込めません。' };
    try {
        const counts = await importToDex(dexApi, code, key, parsed.answers, { onProgress: importProgress });
        importProgress(null);
        const duplicate = parsed.duplicate + counts.already;
        const bad = parsed.invalid + counts.invalid;
        const view = await dexApi.get(code);
        beginShared(view);
        return { ok: true, text: `共有図鑑 ${formatCode(code)} に ${counts.added}匹を取り込みました（重複 ${duplicate}・不正 ${bad}）` };
    } catch (error) {
        importProgress(null);
        return { ok: false, text: `取り込みが止まりました：${error.message}\n（共有図鑑 ${formatCode(code)}。もう一度取り込むと、残りが入ります）` };
    }
}

function setupImport() {
    const modal = $('import-modal');
    const result = $('import-result');
    const close = () => modal.classList.add('hidden');
    $('open-import').addEventListener('click', () => openImport(null));
    $('close-import').addEventListener('click', () => {
        music.play('cancel');
        close();
    });
    modal.addEventListener('click', event => {
        if (event.target === modal) close();
    });
    $('import-file').addEventListener('change', async event => {
        const file = event.target.files?.[0];
        if (file) $('import-text').value = await file.text();
    });
    $('import-run').addEventListener('click', async () => {
        const text = $('import-text').value.trim();
        if (!text) {
            result.textContent = 'JSON を選ぶか、貼り付けてください。';
            return;
        }
        if (importing) return;
        importing = true;
        $('import-run').disabled = true;
        const outcome = importTarget ? await runSharedImport(text) : runImport(text);
        importing = false;
        $('import-run').disabled = false;
        if (outcome.ok) {
            music.play('gain');
            $('import-text').value = '';
            close();
            setMessage('ok', outcome.text);
        } else {
            music.play('error');
            result.textContent = outcome.text;
        }
    });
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

document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    document.querySelectorAll('#info-modal, #history-modal, #dex-modal').forEach(modal => modal.classList.add('hidden'));
});

// 画面を拡大させない（ふつうは css/style.css の touch-action で止まる。iOS は viewport の user-scalable を無視するので、2本指の操作を止める）
preventZoom();

// ヘッドレス Chrome での確認に使う
window.__app = {
    get game() { return game; },
    get shared() { return shared; },
    get commands() { return commands; },
    importOld: runImport,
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
setupImport();
setupModal('info-modal', 'close-info', 'open-help-title', 'open-help-game');
renderHelpPictures(document.getElementById('info-modal'));
setupModal('history-modal', 'close-history', 'open-history');
renderTitle();
registerServiceWorker();
