/**
 * 画面：タイトル・図鑑（プレイ）・結果
 * 判定は logic.js。ここは画面と保存だけ（途中経過は「設定＋操作の記録」で持ち、replay で作り直す）
 */

import { GENS, GEN_INFO, TYPE_COLORS } from './gen-info.js';
import { POKEDEX } from './pokedex.js';
import { applyCommand, createGame, genProgress, historyOf, isComplete, judge, mergeAnswers, pokemonOf, progress, replay, suggest, targetsOf } from './logic.js';
import { parseOldData } from './old-data.js';
import { load, remove, save } from './storage.js';
import { music } from './music.js';
import { recordResult } from './netplay/user-stats.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { GAME as GAME_ID, getServerUrl } from './online-config.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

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
let commands = []; // 操作の記録
let hinted = null; // ヒントで示している図鑑番号
let controller = null; // オンライン中のコントローラー（ひとりのときは null）
let playerNames = []; // オンライン：席ごとの名前
let finished = false; // オンライン：コンプの結果を出したか
const cards = new Map(); // no -> { root, body, key }
const genCounts = new Map(); // gen -> { el }

// ---- 保存 ----

function saveGame() {
    if (controller) return;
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
        if (controller) online.confirmLeave();
        else showTitle();
    });
    $('online-button').hidden = !online.available;
    $('online-button').addEventListener('click', () => {
        music.play('select');
        online.open();
    });
}

// ---- ゲームの始まりと終わり ----

function startNew() {
    remove('save');
    begin(createGame({ mode: config.mode, gen: config.gen, startedAt: Date.now() }), []);
}

function begin(state, record) {
    controller = null;
    game = state;
    commands = record;
    hinted = null;
    $('result-modal').classList.add('hidden');
    buildGrid();
    els.modeLabel.textContent = game.mode === 'gen' ? `第${game.gen}世代` : '全世代';
    els.total.textContent = String(targetsOf(game).length);
    showGame();
    applyState();
    setMessage('', '');
    els.input.value = '';
    saveGame();
}

function finish() {
    const { total } = progress(game);
    const range = game.mode === 'gen' ? `${genLabel(game.gen)}の${total}匹` : `全${total}匹`;
    if (controller) {
        // オンライン：記録はサーバーが付ける（協力の勝ち）
        music.play('win');
        $('result-text').textContent = `${range}を、みんなで全部そろえました。\n${countsText()}`;
    } else {
        remove('save');
        recordResult({ game: GAME_ID, id: `${GAME_ID}-${game.startedAt}`, outcome: 'win' });
        music.play('win');
        $('result-text').textContent = `${range}を、全部そろえました。`;
    }
    $('result-title').textContent = 'コンプリート！';
    $('result-modal').classList.remove('hidden');
}

// オンライン：人ごとの回答数（「あお 30匹 ／ みどり 42匹」）
function countsText() {
    const counts = new Map();
    game.answers.forEach(answer => counts.set(answer.by, (counts.get(answer.by) ?? 0) + 1));
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([by, n]) => `${playerNames[by] ?? '?'} ${n}匹`).join(' ／ ');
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

// 答えた人の名前（オンラインは席の名前、旧データの取り込みは回答者名。ひとりで答えた分は出さない）
function answerer(answer) {
    return answer?.player ?? (answer?.by === undefined ? '' : playerNames[answer.by] ?? '');
}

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
        setMessage('dup', `${pokemonOf(result.no).name} は回答済み！`);
        els.input.select();
        return;
    }
    if (result.kind !== 'ok') return;
    if (controller) {
        // オンライン：サーバーに送り、図鑑への反映は届いたビューで行う（同時に答えたら先に届いたほうが取る）
        if (controller.send({ type: 'answer', no: result.no })) {
            els.input.value = '';
            els.input.focus();
        } else {
            setMessage('info', '送信中です…');
        }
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
    if (controller) {
        $('result-modal').classList.add('hidden');
        online.rematch(); // ロビーを出す。全員がそろったら、ホストの「ゲーム開始」で新しい図鑑を始める
    } else {
        startNew();
    }
});
$('result-home').addEventListener('click', () => {
    music.play('select');
    if (controller) {
        online.confirmLeave();
        return;
    }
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
    const counts = controller && total > 0 ? `${countsText()}\n` : '';
    $('history-note').textContent = total === 0 ? 'まだ回答がありません'
        : counts + (total > HISTORY_LIMIT ? `全${total}件のうち直近${HISTORY_LIMIT}件を表示しています` : '');
}

// ---- 旧データの取り込み ----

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

function setupImport() {
    const modal = $('import-modal');
    const result = $('import-result');
    const close = () => modal.classList.add('hidden');
    $('open-import').addEventListener('click', () => {
        music.play('select');
        result.textContent = '';
        modal.classList.remove('hidden');
    });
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
    $('import-run').addEventListener('click', () => {
        const text = $('import-text').value.trim();
        if (!text) {
            result.textContent = 'JSON を選ぶか、貼り付けてください。';
            return;
        }
        const outcome = runImport(text);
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
    document.querySelectorAll('#info-modal, #history-modal').forEach(modal => modal.classList.add('hidden'));
});

// 画面を拡大させない（ふつうは css/style.css の touch-action で止まる。iOS は viewport の user-scalable を無視するので、2本指の操作を止める）
preventZoom();

// ヘッドレス Chrome での確認に使う
window.__app = {
    get game() { return game; },
    get online() { return online; },
    importOld: runImport,
    get commands() { return commands; },
    config,
    answer(no) {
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

// ---- オンライン（部屋の全員で1つの図鑑を埋める。入口とロビーは netplay-lobby.js の画面） ----

// サーバーのビューから、1人用と同じ形の状態を作る（答えた記録 logs は、画面側が対戦の初めからためている）
function stateFromView(view) {
    return {
        mode: view.mode,
        gen: view.gen,
        startedAt: view.startedAt,
        answers: view.logs.map(([no, by, sec]) => ({ no, by, ts: sec * 1000 }))
    };
}

function beginOnline(ctrl) {
    controller = ctrl;
    const view = ctrl.getView();
    playerNames = view.players.map(p => p.name);
    game = stateFromView(view);
    commands = [];
    hinted = null;
    finished = false;
    $('result-modal').classList.add('hidden');
    buildGrid();
    els.modeLabel.textContent = game.mode === 'gen' ? `第${game.gen}世代` : '全世代';
    showGame();
    applyState();
    setMessage('', '');
    els.input.value = '';
    if (view.phase === 'end') finishOnline();
}

function finishOnline() {
    if (finished) return;
    finished = true;
    finish();
}

// ビューが届いた：新しい答えを知らせて、図鑑を描き直す
function updateOnline() {
    const view = controller?.getView();
    if (!view) return;
    const before = game.answers.length;
    playerNames = view.players.map(p => p.name);
    game = stateFromView(view);
    if (hinted !== null && game.answers.some(a => a.no === hinted)) hinted = null;
    const fresh = game.answers.slice(before);
    if (fresh.length > 0) {
        const last = fresh.at(-1);
        const mine = last.by === controller.seat;
        setMessage(mine ? 'ok' : 'info', mine
            ? `No.${last.no} ${pokemonOf(last.no).name} ゲット！`
            : `${playerNames[last.by]}さんが ${pokemonOf(last.no).name} をゲット`);
        if (view.phase !== 'end') music.play(fresh.some(a => a.by === controller.seat) ? 'gain' : 'notify');
    }
    applyState();
    if (view.phase === 'end') finishOnline();
}

const online = new NetplayLobby({
    title: 'ポケモンいえるかな',
    game: GAME_ID,
    serverUrl: getServerUrl(),
    minPlayers: 2,
    maxPlayers: 6,
    allowCpu: false,
    settings: [{
        key: 'scope',
        label: '範囲（世代）',
        options: [...GENS.map(gen => ({ value: String(gen), label: String(gen) })), { value: 'all', label: '全' }]
    }],
    onStart: ctrl => beginOnline(ctrl),
    onUpdate: () => updateOnline(),
    onError: message => {
        music.play('error');
        setMessage('ng', message);
    },
    onExit: () => {
        controller = null;
        finished = false;
        $('result-modal').classList.add('hidden');
        showTitle();
    }
});

setupTitle();
setupImport();
setupModal('info-modal', 'close-info', 'open-help-title', 'open-help-game');
setupModal('history-modal', 'close-history', 'open-history');
renderTitle();
registerServiceWorker();
online.boot(); // 招待URLか、前回の部屋があれば入る
