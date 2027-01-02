/**
 * 画面の進行：タイトル → 戦術の一覧・エディタ／対戦 → 結果
 * 対戦はシードと両方の戦術で決まる。描画は requestAnimationFrame で、経過時間に合わせて決まった数の tick を進める（60 tick/秒）
 * 描画の速さ（×1・×2・×4・結果へ）は、対戦の中身に影響しない
 */

import { createBattle, step, advanceTo, summaryOf, ENGINE_VERSION, supportsEngine } from './battle.js';
import { battleFromRecord, resultTitle, timeNote, noRaidNote } from './match.js';
import { TICKS_PER_SECOND, MAX_TICKS } from './arms.js';
import { emptyTactic, normalizeTactic } from './rules.js';
import { lossReason, observe } from './report.js';
import { lineText, firedText, actText } from './rules-text.js';
import { BUILTIN, BUILTIN_LIST, CPU_LEVELS, builtinTactic, cpuTactic, cpuId, normalizeLevel } from './cpu-tactics.js';
import { encodeTactic, decodeTactic, encodeRecord, decodeRecord } from './codec.js';
import { createSeed } from './random.js';
import { createBoard } from './board.js';
import { createEditor } from './editor.js';
import { armSvg } from './art.js';
import { helpMarkup } from './help.js';
import { music } from './music.js';
import { createLeagueScreen } from './league-screen.js';
import { createCardScreen } from './card-screen.js';
import { createDuelScreen } from './duel-screen.js';
import { createStreakScreen } from './streak-screen.js';
import { streakOpen, loadStreak } from './streak.js';
import { runInWorker } from './worker-run.js';
import { findRef, resumedRef, isUntouched, needsSaveToFight, pendingDraft, sameTactic, SHARED_REF, copyName } from './edit-state.js';
import { contentOf } from './card.js';
import { loadMinLines } from './min-lines.js';
import { createWorkScreen } from './work-screen.js';
import { createFlowScreen } from './flow-screen.js';
import { createStageScreen } from './stage-screen.js';
import { stageById, allCleared, loadProgress } from './stages.js';
import { CHALLENGES } from './challenges.js';
import { createHintScreen } from './hint-screen.js';
import { createCommandScreen, foeOf, foeIdOf } from './command-screen.js';
import { markResult } from './command-marks.js';
import { createCommandBattle, normalizeManual } from './command.js';
import { KEYS, store, createRulesetStore, createDraftKeeper, createOwnSlot, saveSettingsChanges, MAX_SAVED, migrateSave, loadResume, draftRecord, draftOrigin } from './storage.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { recordResult } from './netplay/user-stats.js';
import { getServerUrl, GAME } from './online-config.js';
import * as Motion from './motion/motion.js';
import { withoutBoost } from './boost.js';
import { createLessonScreen } from './lesson-screen.js';
import { loadDone, lessonEntry } from './lessons.js';
import { createPuzzleScreen } from './puzzle-screen.js';
import { preventZoom, registerServiceWorker } from './pwa.mjs';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const levelLabel = (id) => CPU_LEVELS.find((l) => l.id === normalizeLevel(id))?.label ?? id;
const SAVE_EVERY_TICKS = 120;
const SETTLE_DRAW_MS = 600; // 止めたあと・決着のあと、動きが収まるまで描く長さ

const shelf = createRulesetStore(); // 保存した戦術の一覧を読み書きする所
let rulesets = shelf.read();
// 初めての人の相手は「やさしい」。「ふつう」は最初の戦術と同じ中身で、必ず引き分けになるため
let settings = { tactic: 'b:sample', level: 'random', ...store.load(KEYS.settings) };
settings.level = normalizeLevel(settings.level);
if (settings.tactic?.startsWith('b:')) settings.tactic = `b:${cpuId(settings.tactic.slice(2))}`;
let savedSettings = { ...settings }; // この窓が変えた項目を見分ける控え
let viewSpeed = [1, 2, 4].includes(settings.viewSpeed) ? settings.viewSpeed : 1; // 観る対戦の速さ（指揮の速さとは別）
let editing = null;   // エディタで開いている { id（保存前は null） }
let learning = null;   // 手ほどきでエディタ・対戦を開いているときの、課の id
let challenging = null; // 勝ち抜きから戦術を直しに来たときの、ステージの id
let binding = false; // しばり挑戦から直しに来た（ヒントは条件を守る直しだけを探す）
let rivalLevel = null; // 対 CPU の結果から直しに来たときの、相手の強さ（なければタイトルの選び）
let fromCard = false; // 通信簿から直す・挑むに進んだ（戻る先は通信簿）
let cardBack = 'tactics'; // 通信簿の「戻る」の先
let fromStreak = false; // 連破から直しに来た（戻る先は連破）
let rivalShare = null; // 挑戦状から直しに来たときの、受け取った戦術
let shareBack = 'title'; // 挑戦状を受け取った画面
let run = null;       // 再生中の対戦
let onlineController = null;
let onlineMatchShown = null; // 再生を始めたオンラインの対戦（matchId）

const board = createBoard($('board'));
const editor = createEditor({
    // 手ほどきの直しかけは、下書きに入れない
    onChange: () => { saveDraft(); markTrial(); },
    onSound: (name) => music.play(name),
    foe: () => boostRival()
});

// ---------- 小さな道具 ----------

let toastTimer = null;
const toastEl = $('toast'); // 窓の中へ移すことがあるので、最初に控える
function toast(text, ms = 2600, host = document.body) {
    const el = toastEl;
    if (el.parentElement !== host) host.append(el);
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
}

// 一覧が書けなかった知らせ。このあと開く窓の下に隠れないように、少し待って、開いている窓の中に出す
const SAVE_FAILED = '保存できませんでした。閉じる前に、戦術の一覧の「共有」でリンクを控えてください';
function warnSaveFailed() {
    setTimeout(() => toast(SAVE_FAILED, 6000, document.querySelector('dialog[open]') ?? document.body), 0);
}

// 一覧を書いた結果を、画面の側に移す
function took(result) {
    rulesets = result.list;
    if (result.status === 'failed') warnSaveFailed();
    return result.status;
}
const fullToast = () => { toast(`保存できるのは ${MAX_SAVED} までです`); music.play('error'); };
// 書けなかった分があるときは、下書きを残す（端末に残る控えになる）
const dropDraft = () => { if (!shelf.hasUnsaved()) drafts.drop(); };
// 下書きと「続きから」は1つだけ。ほかの窓が書いたものは、消さない
const drafts = createDraftKeeper({ shelf, builtins: () => [...builtinRefs(), ...recordRefs()] });
const resumeSlot = createOwnSlot(KEYS.save);

const BASE_SCENES = ['title', 'tactics', 'league', 'card', 'stages', 'streak'];
// どこから直しに来たかの印を消す
function clearOrigin() {
    challenging = null; binding = false; rivalLevel = null; fromCard = false; fromStreak = false; rivalShare = null;
}

// 画面が切り替わった時刻。直後の二度押しは、次の画面のボタンや盤に当たるので受けない
let arrivedAt = -Infinity;

function showScene(name) {
    if (name === 'game' || $(`screen-${name}`).hidden) arrivedAt = performance.now(); // 対戦は、続けて始めても数え直す
    for (const id of ['title', 'tactics', 'league', 'card', 'stages', 'streak', 'puzzle', 'editor', 'game', 'submit']) $(`screen-${id}`).hidden = id !== name;
    if (name !== 'league') league.leave(); // 総当たりの計算は、画面を離れたら止める
    if (name !== 'card') card.leave();
    if (name !== 'streak') streak.leave();
    if (['title', 'tactics', 'league', 'card', 'streak'].includes(name)) clearOrigin();
    if (name !== 'editor' && name !== 'game') rivalShare = null;
    if (name !== 'editor' && name !== 'game') learning = null;
    if (name === 'title') renderTitle();
    if (name === 'tactics') renderTactics();
    if (name === 'league') league.show();
    if (name === 'card') card.show();
    if (name === 'streak') streak.show();
    if (name === 'stages') {
        stages.renderList();
        $('stages-puzzles').textContent = puzzles.entry();
        $('stages-card').hidden = !allCleared(loadProgress());
        renderStreakEntry();
        $('stages-back').setAttribute('aria-label', fromCard ? '通信簿へ' : 'タイトルへ');
    }
}

const tacticRef = (ref) => {
    if (ref?.startsWith('b:')) return BUILTIN[cpuId(ref.slice(2))] ? builtinTactic(ref.slice(2)) : null;
    return rulesets.find((r) => r.id === ref)?.tactic ?? null;
};
const myTactic = () => tacticRef(settings.tactic) ?? builtinTactic('sample');
const saveSettings = () => { savedSettings = saveSettingsChanges(settings, savedSettings); };

function tacticOptions(selected) {
    const own = rulesets.map((r) => `<option value="${r.id}"${r.id === selected ? ' selected' : ''}>${esc(r.tactic.name)}</option>`).join('');
    const builtin = BUILTIN_LIST.map((l) => `<option value="b:${l.id}"${`b:${l.id}` === selected ? ' selected' : ''}>${esc(BUILTIN[l.id].name)}（${l.label}）</option>`).join('');
    return `${own ? `<optgroup label="自分の戦術">${own}</optgroup>` : ''}<optgroup label="組み込み">${builtin}</optgroup>`;
}

// ---------- タイトル ----------

function drawTitleArt() {
    const units = [['tank', 0, 28, 58], ['rocket', 0, 6, 34], ['fighter', 0, 54, 14], ['infantry', 0, 66, 66],
        ['tank', 1, 178, 50], ['missile', 1, 200, 24], ['bomber', 1, 158, 8], ['cannon', 1, 196, 66]];
    const svg = units.map(([type, side, x, y]) => `<g transform="translate(${x} ${y})">${armSvg(type, side, { size: 26, flip: side === 1 })}</g>`).join('');
    $('title-art').innerHTML = `
        <rect x="0" y="0" width="240" height="96" rx="10" fill="#33453a"/>
        <path d="M0 48h240" stroke="rgba(255,255,255,.08)"/><path d="M120 0v96" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4"/>
        <rect x="0" y="0" width="6" height="96" fill="#4f9be8" opacity=".6"/><rect x="234" y="0" width="6" height="96" fill="#e2604f" opacity=".6"/>
        <path d="M58 72 L170 62" stroke="#cfe6ff" stroke-width="1.5" stroke-linecap="round" opacity=".8"/>
        <path d="M202 36 L84 26" stroke="#ffd9cf" stroke-width="1.5" stroke-linecap="round" opacity=".8"/>
        ${svg}`;
}

function renderTitle() {
    if (!tacticRef(settings.tactic)) settings.tactic = 'b:sample';
    $('my-tactic').innerHTML = tacticOptions(settings.tactic);
    $('cpu-level').innerHTML = CPU_LEVELS.map((l) => `<button type="button" role="radio" data-level="${l.id}" aria-checked="${l.id === settings.level}">${l.label}</button>`).join('');
    $('resume').hidden = !loadResume();
    $('start').className = $('resume').hidden ? 'primary' : 'secondary'; // 途中の対局があるときは「続きから」が主
    $('online-row').hidden = !online.available;
    $('open-stages').textContent = stages.label();
    // 手ほどきを全部終えるまでは、説明文の所に入口を出す（途中の人には何課まで終えたか）
    const entry = lessonEntry(loadDone());
    $('lesson-link').hidden = !entry;
    $('lesson-link').textContent = entry ?? '';
    $('logo-sub').hidden = Boolean(entry);
}

// ---------- 対戦の再生 ----------

function startBattle({ tactics, seed = createSeed(), mySide = 0, mode = 'cpu', origin = mode, names, level = null, startTick = 0, stage = null, lesson = null, command = null, duel = null, puzzle = null, speed = viewSpeed, paused = false, ref = null, engine = ENGINE_VERSION, spectator = false }) {
    stopBattle();
    // engine は、流し直す記録の版（新しい対戦は今の版）
    const battle = command ? createCommandBattle({ seed, tactics, manual: command, engine }) : createBattle({ seed, tactics, engine });
    if (startTick > 0) advanceTo(battle, startTick);
    run = {
        // origin は元の対戦の種類。結果から見るリプレイは mode だけが 'replay' になる（ホーム・もう一度などは origin で分ける）
        battle, mySide, mode, origin, names, level, stage, lesson, duel, puzzle, speed, paused, spectator, ref, last: performance.now(), acc: 0,
        movedAt: performance.now(), record: { engine, seed, tactics, ...(command ? { manual: command } : {}) }, logIndex: battle.events.length, lastSaved: battle.time, sounds: {}, finished: false
    };
    $('match-title').textContent = puzzle ? `詰め第${puzzle.number}問　第${puzzle.game}戦` : duel ? `挑戦状　第${duel}戦` : mode === 'lesson' ? '手ほどき' : mode === 'command' ? `指揮　対 ${names[1 - mySide]}` : mode === 'stage' ? `${stageById(stage.id).title}　${stage.bind ? 'しばり　' : ''}第${stage.index + 1}戦` : mode === 'watch' ? '観戦' : mode === 'replay' ? 'リプレイ' : mode === 'online' ? 'オンライン対戦' : `${levelLabel(level)}と対戦`;
    $('name-own').textContent = names[mySide];
    $('name-enemy').textContent = names[1 - mySide];
    $('log').innerHTML = '';
    renderSpeed();
    $('skip').textContent = '結果へ';
    showScene('game');
    commandScreen.show(run);
    $('speed').hidden = $('skip').hidden = mode === 'command';
    board.resize();
    updateHud();
    run.raf = requestAnimationFrame(frame);
    if (saves(run)) saveProgress();
}

// 「続きから」に残す対戦か（結果から見直す勝ち抜きの対戦は残さない）
const saves = (r) => r?.mode === 'cpu' || r?.mode === 'command' || (r?.mode === 'stage' && !r.stage.replay);

function stopBattle() {
    if (run?.raf) cancelAnimationFrame(run.raf);
    if (run) run.raf = null;
    run?.resultWait?.();
    if (run) run.resultWait = null;
}

function frame(now) {
    if (!run || run.raf === null) return;
    const dt = Math.min(100, now - run.last);
    run.last = now;
    if (!run.paused && !run.battle.over) {
        run.acc += (dt * TICKS_PER_SECOND * run.speed) / 1000;
        const n = Math.min(Math.floor(run.acc), 40);
        run.acc -= Math.floor(run.acc);
        for (let i = 0; i < n && !run.battle.over; i++) step(run.battle);
        processEvents(true);
        updateHud();
        if (saves(run) && run.battle.time - run.lastSaved >= SAVE_EVERY_TICKS) saveProgress();
        if (run.battle.over) finishBattle();
    }
    // 一時停止中と決着のあとは、絵が変わらないので描き直さない（電池を使わない）
    if (!run.paused && !run.battle.over) run.movedAt = now;
    if (now - (run.movedAt ?? now) < SETTLE_DRAW_MS) board.draw(run.battle, { mySide: run.mySide });
    run.raf = requestAnimationFrame(frame);
}

// 効果音は種類ごとに間引き、×4 では鳴らさない
function sound(name, gapMs = 250) {
    if (!run || run.speed >= 4) return;
    const now = performance.now();
    if (now - (run.sounds[name] ?? -1e9) < gapMs) return;
    run.sounds[name] = now;
    music.play(name);
}

function processEvents(withSound) {
    const { battle, mySide } = run;
    const items = [];
    for (; run.logIndex < battle.events.length; run.logIndex++) {
        const e = battle.events[run.logIndex];
        const mine = e.side === mySide;
        if (e.kind === 'spawn' && e.line >= 0 && (mine || run.mode === 'watch' || run.spectator)) {
            const tactic = battle.tactics[e.side];
            items.push(`<li><i class="side-dot${mine ? '' : ' enemy'}"></i>ルール${e.line + 1}：${esc(actText(tactic.rules[e.line].act))}</li>`);
            if (mine && !run.spectator && withSound) sound('place', 400);
        } else if (e.kind === 'kill' && !mine && withSound) sound('capture', 350);
        else if (e.kind === 'raid' && !mine && withSound) sound('pay', 300);
    }
    if (items.length > 0) {
        const log = $('log');
        log.insertAdjacentHTML('afterbegin', items.slice(-6).reverse().join(''));
        while (log.children.length > 8) log.lastElementChild.remove();
    }
}

function updateHud() {
    const { battle, mySide } = run;
    const own = battle.sides[mySide];
    const enemy = battle.sides[1 - mySide];
    $('life-own').style.width = `${Math.max(0, own.life) / 10}%`;
    $('life-enemy').style.width = `${Math.max(0, enemy.life) / 10}%`;
    $('life-own-n').textContent = Math.max(0, own.life);
    $('life-enemy-n').textContent = Math.max(0, enemy.life);
    $('money-own').textContent = own.money;
    $('money-enemy').textContent = enemy.money;
    $('clock').textContent = `${Math.floor(battle.time / TICKS_PER_SECOND)}秒`;
    commandScreen.update();
}

function renderSpeed() {
    document.querySelectorAll('#speed [data-speed]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.speed) === run.speed)));
    $('pause').setAttribute('aria-pressed', String(run.paused));
    $('pause').setAttribute('aria-label', run.paused ? '再開' : '一時停止');
}

function saveProgress() {
    if (!saves(run)) return;
    run.lastSaved = run.battle.time;
    // 勝ち抜きは、1戦が終わったあとに次の戦いの保存がある（裏に回っても消さない。消すのは stage-screen.js）
    if (run.battle.over) { if (!run.stage) resumeSlot.remove(); }
    else {
        store.saveResume(KEYS.save, { kind: run.mode === 'command' ? 'command' : 'battle', record: run.record, tick: run.battle.time, names: run.names, level: run.level, ...(run.ref ? { ref: run.ref } : {}), ...(run.stage ? { stage: { id: run.stage.id, index: run.stage.index, ...(run.stage.bind ? { bind: true } : {}) } } : {}) });
        claimResume();
    }
}

// 書けずに、移せていない前の版の下書きが残ったときは、引き継がない（あとで消さない）
function claimResume() {
    if (store.load(KEYS.save)?.kind !== 'edit') resumeSlot.claim();
}

function skipToEnd() {
    if (!run || run.battle.over) return;
    while (!run.battle.over) step(run.battle);
    processEvents(false);
    updateHud();
    board.draw(run.battle, { mySide: run.mySide });
    finishBattle();
}

function finishBattle() {
    if (run.finished) return;
    run.finished = true;
    if (saves(run)) {
        resumeSlot.remove();
        if (run.stage) { stages.keepNext(run.stage); claimResume(); }
    }
    // 記録は決着した時点で済ませる（遅らせるのは結果の窓だけ。出る前に画面を離れても残る）
    if (run.stage) stages.settle(run.stage);
    if (run.lesson) lessons.settle(run.lesson, run.battle.winner);
    const s = summaryOf(run.battle);
    const { mySide, mode } = run;
    if (mode === 'command') $('skip').hidden = false; // 「結果を見る」で開き直せるようにする（盤の大きさは変えない）
    const won = s.winner === mySide;
    run.markNote = markResult(mode, run.record, won);
    if (s.winner === null) music.play('notify');
    else if (mode === 'watch' || mode === 'replay' || run.spectator) music.play('notify');
    else music.play(won ? 'win' : 'lose');
    // CPU との対戦だけ、ログインしている人の記録に送る（観戦・リプレイは数えない。オンラインはサーバーが記録する）
    // id はシードから作る（同じ対戦を2回数えない）
    if (mode === 'cpu') recordResult({ game: GAME, id: `${GAME}-${run.record.seed}`, outcome: s.winner === null ? 'draw' : won ? 'win' : 'loss' });
    // 結果は、最後の動きが終わってから出す（「動きを減らす」でも、盤の最後が見える間を置く）
    run.resultWait = Motion.afterIdle(() => {
        run.summary = s; // 閉じた結果は「結果を見る」で開き直せる
        $('skip').textContent = '結果を見る';
        showOutcome(s);
    }, 700);
}

// 結果の出し方は、対戦の種類で分ける
function showOutcome(s) {
    if (run.lesson) lessons.showResult(run.lesson, run.record.tactics[0]);
    else if (run.stage) stages.showResult(run.stage);
    else if (run.duel) duelScreen.showResult();
    else if (run.puzzle) puzzles.showResult();
    else showResult(s);
}

function showResult(s) {
    if (!run) return;
    const { mySide, mode, origin, names, battle } = run;
    const title = $('result-title');
    // オンラインの観戦は、どちらの席でもないので、勝ち負けでなく勝った側の名前で言い、自分の戦術の欄は出さない
    const watching = mode === 'watch' || mode === 'replay' || run.spectator;
    title.textContent = resultTitle(s, { watching, mySide, names });
    title.classList.toggle('win', s.winner === mySide && mode !== 'watch' && !run.spectator);
    $('result-life').textContent = `${timeNote(s)}${names[mySide]} ${Math.max(0, s.life[mySide])}　・　${names[1 - mySide]} ${Math.max(0, s.life[1 - mySide])}`;
    $('result-why').textContent = noRaidNote(s);
    $('result-why').hidden = !$('result-why').textContent;
    $('result-mark').textContent = run.markNote ?? '';
    $('result-mark').hidden = !run.markNote;
    const st = s.stats;
    const row = (label, key) => `<tr><th>${label}</th><td>${st[mySide][key]}</td><td>${st[1 - mySide][key]}</td></tr>`;
    $('result-stats').innerHTML = `<tr><th></th><th>${esc(names[mySide])}</th><th>${esc(names[1 - mySide])}</th></tr>${row('出撃', 'spawned')}${row('撃破', 'killed')}${row('陣地への攻撃', 'raids')}${row('退却', 'retreats')}`;
    // 指揮の対戦は、ルールの発動回数の代わりに、出した兵器とお金の余りを出す
    const manual = run.record.manual;
    $('result-counts').hidden = $('result-counts-head').hidden = Boolean(manual) || run.spectator;
    $('result-command').hidden = !manual;
    $('result-command').innerHTML = manual ? commandScreen.summaryMarkup(run.record, names[1 - mySide]) : '';
    $('share-battle').hidden = Boolean(manual); // 手の出撃は、共有の URL には入らない
    $('work-from-result').hidden = Boolean(manual) || run.spectator || (origin !== 'cpu' && origin !== 'online'); // 自分の戦術の対戦だけ
    const tactic = run.record.tactics[mySide];
    $('result-counts').innerHTML = manual ? '' : tactic.rules.map((line, i) => `<li class="${line.on ? '' : 'off'}">${esc(lineText(line))}<span>${firedText(line, s.counts[mySide][i] ?? 0)}</span></li>`).join('') || '<li>行がありません</li>';
    $('edit-from-result').hidden = run.spectator || origin === 'watch' || origin === 'replay' || origin === 'league' || origin === 'streak' || origin === 'trial';
    // 対 CPU で負けたときは、相手を引き継いでヒントを探せる
    $('hint-from-result').hidden = origin !== 'cpu' || Boolean(manual) || s.winner === null || s.winner === mySide;
    // 対 CPU と「試す」の負けには、理由を添える（手で出撃した対戦は、別のまとめがある）
    const lost = (origin === 'cpu' || origin === 'trial') && !manual && s.winner === 1 - mySide;
    if (lost) run.reason ??= lossReason(observe(run.record, undefined, mySide), tactic);
    $('result-reason').innerHTML = lost ? run.reason.map((t) => `<li>${esc(t)}</li>`).join('') : '';
    $('result-reason').hidden = !lost || run.reason.length === 0;
    openReview(false); // 「ふり返る」は閉じた状態から
    $('again').textContent = origin === 'league' ? '総当たりに戻る' : origin === 'streak' ? '連破に戻る' : origin === 'trial' ? '戦術に戻る' : mode === 'watch' ? '次の観戦' : 'もう一度';
    const dialog = $('result-dialog');
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0; // 開くと下のボタンまで送られ、低い画面では見出しが隠れるため
}

// 結果の「ふり返る」（リプレイ・試合の流れ・行ごとの働き）。開いた直後の続けざまのタップは数えない
let reviewOpenedAt = 0;
function openReview(open) {
    $('result-review').hidden = !open;
    $('review-from-result').setAttribute('aria-expanded', String(open));
    reviewOpenedAt = performance.now();
}

// ---------- 対戦の始め方 ----------

// level は、結果の「もう一度」で、終わった対戦の強さを引き継ぐときに渡す（戦術は、直したものを使えるように今の選び）
// ref は「もう一度」で渡す、終わった対戦の自分の戦術。省くか、もう無ければ、タイトルの選び
function startCpu(level, ref) {
    const cpuLevel = typeof level === 'string' ? level : settings.level;
    const same = tacticRef(ref);
    const tactic = same ?? myTactic();
    const opponent = cpuTactic(cpuLevel);
    startBattle({ tactics: [tactic, opponent], names: [tactic.name, levelLabel(cpuLevel)], level: cpuLevel, mode: 'cpu', ref: same ? ref : settings.tactic });
}

let watchIndex = 0;
function startWatch() {
    const ids = CPU_LEVELS.map((l) => l.id);
    // CPU の強さの組を順に回す（同じ戦術どうしにはしない）
    const a = watchIndex % ids.length;
    const b = (a + 1 + (Math.floor(watchIndex / ids.length) % (ids.length - 1))) % ids.length;
    watchIndex++;
    startBattle({ tactics: [cpuTactic(ids[a]), cpuTactic(ids[b])], names: [levelLabel(ids[a]), levelLabel(ids[b])], mode: 'watch' });
}

function playRecord(record, mode = 'replay', names = null) {
    let battle;
    try {
        battle = battleFromRecord(record);
    } catch (error) {
        toast(error.message);
        return;
    }
    startBattle({ tactics: battle.tactics, seed: record.seed, engine: record.engine, mode, names: names ?? battle.tactics.map((t) => t.name), mySide: run?.mySide ?? 0 });
}

function resume() {
    rulesets = shelf.read();
    const save = loadResume();
    claimResume();
    if (save?.kind === 'command') {
        try {
            const tactics = save.record.tactics.map(normalizeTactic);
            const command = normalizeManual(save.record.manual);
            if (!supportsEngine(save.record.engine)) throw new Error('この版では再現できない記録です');
            // 急に始まらないように、止めた状態で戻る
            startBattle({ tactics, seed: save.record.seed, engine: save.record.engine, names: save.names, mode: 'command', command, speed: commandScreen.speed(), ref: save.ref, paused: true, startTick: Math.min(save.tick, MAX_TICKS) });
            return;
        } catch {
            store.remove(KEYS.save);
            resume();
            return;
        }
    } else if (save?.kind === 'battle') {
        try {
            const battle = battleFromRecord(save.record);
            if (save.stage) {
                if (!stages.resume(save.stage, { seed: save.record.seed, tactics: battle.tactics, engine: save.record.engine }, Math.min(save.tick, MAX_TICKS))) throw new Error('ステージの記録が合いません');
                return;
            }
            startBattle({ tactics: battle.tactics, seed: save.record.seed, engine: save.record.engine, names: save.names, level: save.level, ref: save.ref, mode: 'cpu', startTick: Math.min(save.tick, MAX_TICKS) });
            return;
        } catch {
            store.remove(KEYS.save);
            resume(); // 対戦の続きが読めなければ、下書きがあれば開く
            return;
        }
    } else if (save?.kind === 'edit') {
        drafts.claim();
        try {
            const tactic = normalizeTactic(save.draft);
            const origin = draftOrigin(save, (id) => Boolean(stageById(id)), (id) => CPU_LEVELS.some((l) => l.id === id));
            binding = origin.bind;
            rivalLevel = origin.level;
            fromCard = origin.card === true;
            fromStreak = origin.streak === true;
            rivalShare = null;
            if (origin.share) {
                try { rivalShare = decodeTactic(origin.share); } catch { /* 読めない相手は、ふつうの下書きとして開く */ }
                shareBack = BASE_SCENES.includes(origin.back) ? origin.back : 'title';
            }
            openEditor(tactic, save.id, origin.stage, null, origin.league);
            // 閉じる前に直し始めた中身を引き継ぐ（ほかの窓が先に直していたら、保存するときに両方残る）
            if (save.base) { try { editing.base = normalizeTactic(save.base); } catch { /* 読めなければ、今の一覧のまま */ } }
            editing.ref = resumedRef(tactic, save.id, rulesets, [...builtinRefs(), ...recordRefs()]) // 元が分からなければ、出るときに保存する
                ?? (origin.seen ? findRef(tactic, rulesets, builtinRefs()) ?? SHARED_REF : null);
            saveDraft();
            return;
        } catch {
            store.remove(KEYS.draft);
        }
    } else if (save) {
        store.remove(KEYS.save);
    }
    renderTitle();
}

// ---------- 戦術の一覧 ----------

const ICONS = {
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13 7l4 4"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    share: '<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.5M8.2 13.2l7.6 4.5"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'
};
const iconButton = (act, label, attrs = '') => `<button type="button" class="icon-button" data-act="${act}" aria-label="${label}" title="${label}" ${attrs}><svg class="line-icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[act === 'dup' ? 'copy' : act]}</svg></button>`;

// 削除は2回押し。1回目は「消す？」に変えて、4秒で戻す
const ARM_MS = 4000;
const DOUBLE_TAP_MS = 450; // 続けざまの2回目のタップは数えない
let armed = null; // { button, at, html, timer }
function disarm() {
    if (!armed) return;
    clearTimeout(armed.timer);
    armed.button.innerHTML = armed.html;
    armed.button.classList.remove('armed');
    armed.button.setAttribute('aria-label', '削除');
    armed = null;
}
function arm(button) {
    disarm();
    armed = { button, at: performance.now(), html: button.innerHTML, timer: setTimeout(disarm, ARM_MS) };
    button.textContent = '消す？';
    button.classList.add('armed');
    button.setAttribute('aria-label', 'もう一度押すと削除');
}

function renderTactics() {
    disarm();
    rulesets = shelf.read();
    $('open-card').hidden = Object.keys(loadProgress()).length < 3; // 通信簿は、相手が増えてから
    $('tactic-list').innerHTML = rulesets.map((r) => `<li class="tactic-card" data-id="${r.id}">
        <div class="info"><b>${esc(r.tactic.name)}</b><span>${r.tactic.rules.length}行・編成${r.tactic.formations.length}</span></div>
        ${iconButton('edit', '直す')}${iconButton('dup', '複製', rulesets.length >= MAX_SAVED ? 'disabled' : '')}${iconButton('share', '共有')}${iconButton('trash', '削除')}
    </li>`).join('') || '<li class="empty">まだありません。＋か、組み込みの戦術の写しから作ります</li>';
    $('builtin-list').innerHTML = BUILTIN_LIST.map((l) => `<li class="tactic-card" data-builtin="${l.id}">
        <div class="info"><b>${esc(BUILTIN[l.id].name)}</b><span>${l.label}・${BUILTIN[l.id].rules.length}行</span></div>
        ${iconButton('copy', '写して直す', rulesets.length >= MAX_SAVED ? 'disabled' : '')}${iconButton('share', '共有')}
    </li>`).join('');
}

function onTacticsClick(event) {
    const button = event.target.closest('[data-act]');
    if (!button || button.disabled) return;
    const card = button.closest('.tactic-card');
    const entry = rulesets.find((r) => r.id === card.dataset.id);
    const builtin = card.dataset.builtin;
    const act = button.dataset.act;
    // 書きかけを保存すると entry の中身が変わるので、中身は保存のあとで読む
    if (act === 'edit' && entry && keepDraft()) {
        const now = rulesets.find((r) => r.id === entry.id); // ほかの窓で消されていれば、一覧を描き直すだけ
        if (now) openEditor(now.tactic, now.id);
        else renderTactics();
    }
    if (act === 'copy' && builtin && keepDraft()) {
        openEditor({ ...builtinTactic(builtin), name: `${BUILTIN[builtin].name}の写し` }, null);
        editing.ref = `b:${builtin}`;
    }
    if (act === 'dup' && entry) {
        const status = took(shelf.add({ ...structuredClone(entry.tactic), name: copyName(entry.tactic.name) }));
        renderTactics();
        if (status === 'full') fullToast();
        else music.play('place');
    }
    if (act === 'share') shareTactic(entry ? entry.tactic : builtinTactic(builtin));
    if (act === 'trash' && entry) {
        if (armed?.button !== button) {
            arm(button);
            music.play('select');
            return;
        }
        if (event.detail > 0 && performance.now() - armed.at < DOUBLE_TAP_MS) return;
        if (store.load(KEYS.draft)?.id === entry.id) store.remove(KEYS.draft);
        const status = took(shelf.remove(entry.id));
        if (settings.tactic === entry.id) { settings.tactic = 'b:sample'; saveSettings(); }
        renderTactics();
        music.play('cancel');
        if (status === 'ok') toast(`「${entry.tactic.name}」を消しました`);
    }
}

// ---------- エディタ ----------

// 手ほどきの「最初に戻す」の2回押し。1回目は文を変えて、4秒で戻す
let resetArmed = null; // { at, timer }
function disarmReset() {
    if (!resetArmed) return;
    clearTimeout(resetArmed.timer);
    $('lesson-reset').textContent = '最初に戻す';
    resetArmed = null;
}
function armReset() {
    resetArmed = { at: performance.now(), timer: setTimeout(disarmReset, ARM_MS) };
    $('lesson-reset').textContent = 'もう一度で戻す';
}

// 閉じる前の書きかけが残っていたら、別の戦術を開く（下書きを書き換える）前に一覧へ保存する。開いてよければ true
// 保存先は「続きから」→戻る と同じ（元の戦術があれば書き換え、なければ足す）。選んでいる戦術は変えない
function keepDraft() {
    // 戦術を直している最中の下書きは、今の戦術のもの（手ほどきは下書きを書かないので、残っている分を見る）
    if (editing && !learning && !$('screen-editor').hidden) return true;
    migrateSave();
    rulesets = shelf.read();
    const left = pendingDraft(store.load(KEYS.draft), rulesets, [...builtinRefs(), ...recordRefs()]);
    if (!left) return true;
    const entry = rulesets.find((r) => r.id === left.id);
    const status = took(entry ? shelf.put(entry.id, left.tactic, left.base ?? entry.tactic) : shelf.add(left.tactic));
    if (status === 'full') {
        if (!window.confirm(`保存が ${MAX_SAVED} 個いっぱいで、書きかけの「${left.tactic.name}」を保存できません。書きかけを消して開きますか？`)) return false;
        store.remove(KEYS.draft);
        return true;
    }
    drafts.claim(); // 一覧に入れたので、消してよい
    dropDraft();
    if (!$('screen-tactics').hidden) renderTactics();
    if (status === 'ok') toast('書きかけを保存しました');
    return true;
}

function openEditor(tactic, id, stageId = challenging, lessonId = null, fromLeague = false) {
    stopBattle();
    hintScreen.close();
    disarmReset();
    editorFromLeague = fromLeague; // 総当たりから直しに来たら、戻る先は総当たり
    challenging = stageId;
    learning = lessonId;
    $('lesson-guide').hidden = $('lesson-reset').hidden = $('lesson-try').hidden = !lessonId;
    for (const name of ['trial', 'hint', 'save-tactic']) $(name).hidden = Boolean(lessonId);
    // 勝ち抜きからなら「挑む」、ほかは「試す」「ヒント」と同じ相手との「対戦」
    $('challenge').hidden = Boolean(lessonId);
    $('challenge').textContent = stageId || rivalShare || fromStreak ? '挑む' : '対戦';
    $('editor-back').setAttribute('aria-label', rivalShare ? '挑戦状へ' : fromStreak ? '連破へ' : fromCard ? '通信簿へ' : stageId ? '勝ち抜きへ' : fromLeague ? '総当たりへ' : '戦術の一覧へ');
    editor.open(tactic);
    editing = { id, ref: id, opened: structuredClone(editor.draft), base: rulesets.find((r) => r.id === id)?.tactic ?? null };
    $('trial-result').hidden = true;
    showScene('editor');
    saveDraft();
}

const builtinRefs = () => BUILTIN_LIST.map((l) => ({ id: `b:${l.id}`, tactic: builtinTactic(l.id) }));
// 開いている自分の戦術が、ほかの窓で消されて、こちらでは変えていない。出るだけなら保存しない（生き返らせない）
const removedElsewhere = () => Boolean(editing?.ref) && !/^[brs]:/.test(editing.ref) && !rulesets.some((r) => r.id === editing.ref) && sameTactic(editing.opened, editor.draft);
const untouched = () => isUntouched(editing, editor.draft, rulesets) || removedElsewhere();
const recordRefs = () => Object.entries(loadMinLines()).map(([id, v]) => ({ id: `r:${id}`, tactic: v.tactic }));

// 出るときの保存。開いたときから変えていなければ、何も保存しない
// 記録・共有の戦術（保存していないもの）で戦うときは、変えていなくても保存する
const commitEditor = (fight = false) => {
    rulesets = shelf.read();
    return (untouched() && !(fight && (needsSaveToFight(editing.ref) || removedElsewhere()))) || saveEditor({ quiet: true });
};

// 「対戦」「挑む」は、変えていなければ開いた元の戦術で戦う
function useSource() {
    if (!untouched()) return;
    settings.tactic = editing.ref;
    saveSettings();
}

// 対戦で使った戦術を開く。保存してあればそれを、ほかは写しを開く
function openSource(tactic, stageId) {
    const ref = findRef(tactic, rulesets, builtinRefs(), settings.tactic);
    const own = rulesets.find((r) => r.id === ref);
    openEditor(own ? own.tactic : { ...structuredClone(tactic), name: copyName(tactic.name) }, own?.id ?? null, stageId);
    editing.ref = ref;
}

// 共有された戦術の「中を見る」。一覧か組み込みにあればそれを開き、なければ、変えるまで保存しない
function openShared(tactic) {
    if (findRef(tactic, rulesets, builtinRefs(), settings.tactic)) return openSource(tactic, null);
    openEditor(tactic, null, null);
    editing.ref = SHARED_REF;
    saveDraft();
}

// 下書きを書く。手ほどきの直しかけは入れない
function saveDraft() {
    if (learning) return;
    const kept = drafts.write(currentDraft());
    if (kept) took(kept);
}

function currentDraft() {
    return draftRecord({ id: editing?.id ?? null, draft: editor.draft, base: editing?.base, stage: challenging, bind: binding, league: editorFromLeague, card: fromCard, streak: fromStreak, level: rivalLevel, share: rivalShare ? encodeTactic(rivalShare) : null, back: shareBack, seen: editing?.ref === SHARED_REF && untouched() });
}

// 直したまま窓を閉じるときに、ほかの窓が下書きを使っていたら、この窓の直しは一覧に入れる
function commitOnClose() {
    let tactic;
    try { tactic = editor.normalized(); } catch { return; }
    const known = shelf.read().some((r) => r.id === editing.id);
    const result = known ? shelf.put(editing.id, tactic, editing.base) : shelf.add(tactic);
    if (took(result) === 'full') return;
    Object.assign(editing, { id: result.id, ref: result.id, base: tactic, opened: structuredClone(editor.draft) });
}

// 保存する。だめなら false
function saveEditor({ quiet = false } = {}) {
    let tactic;
    try {
        tactic = editor.normalized();
    } catch (error) {
        toast(error.message);
        music.play('error');
        return false;
    }
    // ほかの窓で消された戦術は、新しい戦術として保存する
    const known = shelf.read().some((r) => r.id === editing.id);
    const result = known ? shelf.put(editing.id, tactic, editing.base) : shelf.add(tactic);
    const status = took(result);
    if (status === 'full') {
        fullToast();
        return false;
    }
    editing.id = result.id;
    editing.base = tactic;
    settings.tactic = editing.id;
    saveSettings();
    saveDraft();
    editing.ref = editing.id;
    editing.opened = structuredClone(editor.draft);
    if (!quiet && status === 'ok') { toast('保存しました'); music.play('place'); }
    return true;
}

function leaveEditor(event) {
    if (learning) {
        lessons.keep(learning, editor.draft);
        editing = null;
        showScene('title');
        lessons.open();
        return;
    }
    // 上限まで保存してあると、新しい戦術は保存できない。続けてもう一度押したら、保存せずに閉じる
    rulesets = shelf.read();
    const full = !untouched() && rulesets.length >= MAX_SAVED && !rulesets.some((r) => r.id === editing.id);
    if (full && !(performance.now() - editing.warnedAt < 5000)) {
        editing.warnedAt = performance.now();
        toast(`保存は ${MAX_SAVED} までです。もう一度押すと、保存せずに閉じます`);
        music.play('error');
        return;
    }
    // 知らせの直後の、指やマウスの押し直しでは閉じない
    if (full && event?.detail > 0 && performance.now() - editing.warnedAt < DOUBLE_TAP_MS) return;
    if (!full && !commitEditor()) return;
    if (rivalShare) { backToDuel(); return; }
    if (full) drafts.drop(); // 保存せずに閉じる
    else dropDraft();
    editing = null;
    showScene(fromStreak ? 'streak' : fromCard ? 'card' : challenging ? 'stages' : editorFromLeague ? 'league' : 'tactics');
    music.play('cancel');
}

// 勝ち抜きから直しに来たときの「挑む」：保存して、そのステージの説明に戻る
function backToStage() {
    if (!commitEditor(true)) return;
    useSource();
    const id = challenging;
    dropDraft();
    editing = null;
    showScene('stages');
    stages.openIntro(id);
    music.play('select');
}

// 連破から直しに来たときの「挑む」：保存して、連破に戻って挑み直す
function backToStreak() {
    if (!commitEditor(true)) return;
    useSource();
    dropDraft();
    editing = null;
    showScene('streak');
    streak.start();
}

// 挑戦状から直しに来たとき：受け取った画面に戻って、挑戦状の窓を開き直す（保存は呼ぶ側）
function backToDuel() {
    const foe = rivalShare;
    dropDraft();
    editing = null;
    showScene(shareBack);
    duelScreen.open(foe, shareBack);
    music.play('select');
}

// 挑戦状の「戦術を直す」：相手は受け取った戦術のまま
function editForShare(foe, back) {
    if (!keepDraft()) { duelScreen.open(foe, back); return; }
    stopBattle();
    run = null;
    clearOrigin();
    rivalShare = foe;
    shareBack = back;
    openSource(myTactic(), null);
}

// 勝ち抜き以外の「対戦」：保存して、今の相手とすぐ戦う
function fightRival() {
    if (!commitEditor(true)) return;
    useSource();
    const level = rivalLevel ?? settings.level;
    dropDraft();
    editing = null;
    music.play('select');
    startCpu(level);
}

// 勝ち抜きの相手・前の結果の戦術を、エディタで開く。組み込みは写しにする
function editForStage(tactic, stageId, bind = false) {
    const entry = rulesets.find((r) => r.tactic === tactic); // 書きかけの保存で、中身が入れ替わることがある
    if (!keepDraft()) return false;
    binding = bind === true;
    rivalShare = null;
    openSource(rulesets.find((r) => r.id === entry?.id)?.tactic ?? tactic, stageId);
    return true;
}

// エディタの「試す」「ヒント」の相手：勝ち抜きからならそのステージ、ほかはタイトルで選んだ強さ
function rival() {
    if (rivalShare) return { name: rivalShare.name, tactic: rivalShare };
    const stage = stageById(challenging);
    const level = rivalLevel ?? settings.level;
    return stage ? { name: stage.who, tactic: stage.tactic } : { name: levelLabel(level), tactic: cpuTactic(level) };
}

// 発数を数える相手：挑戦状の相手か、勝ち抜きの相手（対 CPU の相手は強化を使わない）
function boostRival() {
    if (learning) return null;
    if (rivalShare) return { name: `「${rivalShare.name}」`, boost: rivalShare.boost };
    const stage = stageById(challenging);
    return stage ? { name: stage.who, boost: stage.tactic.boost } : null;
}

const hintScreen = createHintScreen({
    editor, rival, toast,
    condition: () => (binding && challenging ? CHALLENGES[challenging] : null),
    sound: (name) => music.play(name)
});

// 「試す」は Web Worker で回す。使えなければ、その場で計算する（ヒントは hint-screen.js）
const createTrialWorker = () => new Worker(new URL('./hint-worker.js', import.meta.url), { type: 'module' });
function computeTrial(payload) {
    const here = () => import('./cpu-suggest.js').then((m) => m.trial(payload.tactic, payload.opponent, payload.seeds));
    return new Promise((resolve, reject) => {
        runInWorker(createTrialWorker, { id: 1, type: 'trial', ...payload }, {
            onData: (data, end) => {
                end();
                if (data.error) reject(new Error(data.error));
                else resolve(data.result);
            },
            onFail: () => here().then(resolve, reject)
        });
    });
}

let trialKey = null; // 出している「試す」の成績が、どの中身のものか

// 成績を出したあとに戦術を直したら、前の成績だと分かるようにする
function markTrial() {
    const box = $('trial-result');
    if (box.hidden) return;
    let key = null;
    try { key = contentOf(editor.draft); } catch { /* 直している途中で形が整わないときは、直したものとみなす */ }
    box.classList.toggle('stale', key !== trialKey);
}

// 「試す」で負けた戦いを見る。戻り先はエディタ
function watchTrial({ tactics, seed, side }) {
    startBattle({ tactics, seed, mySide: side, names: tactics.map((t) => t.name), mode: 'replay', origin: 'trial' });
    music.play('select');
}

function backToEditor() {
    if ($('result-dialog').open) $('result-dialog').close();
    stopBattle();
    run = null;
    showScene('editor');
    music.play('cancel');
}

async function runTrial() {
    let tactic;
    try { tactic = editor.normalized(); } catch (error) { toast(error.message); music.play('error'); return; }
    const box = $('trial-result');
    box.hidden = false;
    box.classList.remove('stale');
    trialKey = contentOf(tactic);
    const { name, tactic: opponent } = rival();
    box.textContent = `${name}と 10 回戦っています…`;
    $('trial').disabled = true;
    music.play('select');
    try {
        const r = await computeTrial({ tactic, opponent, seeds: 10 });
        box.textContent = `${name}に ${r.wins}勝 ${r.losses}敗 ${r.draws}分（体力の差 平均 ${Math.round(r.diff / r.games)}）`;
        if (r.lost) {
            const { seed, side } = r.lost;
            const foe = { ...opponent, name };
            const tactics = side === 0 ? [tactic, foe] : [foe, tactic];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'tertiary small';
            button.textContent = '負けた戦いを見る';
            button.addEventListener('click', () => watchTrial({ tactics, seed, side }));
            box.append(button);
        }
        markTrial();
        music.play(r.wins > r.losses ? 'gain' : 'notify');
    } catch (error) {
        box.textContent = error.message;
    } finally {
        $('trial').disabled = false;
    }
}

// ---------- 共有 ----------

const baseUrl = () => `${location.origin}${location.pathname}`;

function openShare(title, url) {
    $('share-title').textContent = title;
    $('share-url').value = url;
    $('share-copy').textContent = 'コピー';
    $('share-dialog').showModal();
}

function shareTactic(tactic) {
    openShare(`「${tactic.name}」を共有`, `${baseUrl()}#r=${encodeTactic(tactic)}`);
}

function importFromHash() {
    const hash = location.hash;
    if (!hash.startsWith('#r=') && !hash.startsWith('#b=')) return;
    history.replaceState(null, '', location.pathname + location.search);
    const code = hash.slice(3);
    const dialog = $('import-dialog');
    try {
        if (hash.startsWith('#r=')) {
            const tactic = decodeTactic(code);
            $('import-title').textContent = '共有された戦術';
            $('import-text').textContent = `「${tactic.name}」（${tactic.rules.length}行）`;
            $('import-buttons').innerHTML = `<button type="button" class="primary" data-import="duel">挑む</button>
                <button type="button" class="secondary" data-import="save">保存する</button>
                <button type="button" class="secondary" data-import="edit">中を見る</button><button type="button" class="tertiary" data-import="close">閉じる</button>`;
            dialog.onclick = (event) => {
                const b = event.target.closest('[data-import]');
                if (!b) return;
                dialog.close();
                if (b.dataset.import === 'save') {
                    const result = shelf.add(tactic);
                    const status = took(result);
                    if (status === 'full') { fullToast(); return; }
                    settings.tactic = result.id;
                    saveSettings();
                    renderTitle();
                    if (!$('screen-tactics').hidden) renderTactics();
                    if (status === 'ok') { toast('保存しました。タイトルの「戦術」で選べます'); music.play('place'); }
                } else if (b.dataset.import === 'edit') {
                    // 直している途中なら、先に保存する（保存できなければ、そのまま直し続ける）
                    if (!$('screen-editor').hidden && editing && !learning && !commitEditor()) return;
                    if (!keepDraft() || !clearForImport()) return;
                    clearOrigin();
                    openShared(tactic);
                }
                else if (b.dataset.import === 'duel') startDuel(tactic);
            };
        } else {
            const record = decodeRecord(code);
            if (!supportsEngine(record.engine)) throw new Error('この版では再現できない記録です');
            $('import-title').textContent = '共有された対戦';
            $('import-text').textContent = `${record.tactics[0].name} 対 ${record.tactics[1].name}`;
            $('import-buttons').innerHTML = '<button type="button" class="primary" data-import="play">見る</button><button type="button" class="tertiary" data-import="close">閉じる</button>';
            dialog.onclick = (event) => {
                const b = event.target.closest('[data-import]');
                if (!b) return;
                dialog.close();
                // 途中の対戦を保存して片づけてから流す（オンライン中は開かない。前の対戦の席の向きも持ち越さない）
                if (b.dataset.import !== 'play' || !clearForImport()) return;
                clearOrigin();
                playRecord(record, 'replay');
            };
        }
        dialog.showModal();
    } catch (error) {
        toast(error.message);
    }
}

// 受け取った戦術を開く前に、開いている画面を片づける。戻る先を返す（オンライン中は null）
function clearForImport() {
    if (onlineController) { toast('オンライン対戦を終えてから、もう一度リンクを開いてください'); return null; }
    const current = [...BASE_SCENES, 'editor'].find((id) => !$(`screen-${id}`).hidden);
    let back = BASE_SCENES.includes(current) ? current : 'title';
    if (current === 'editor' && editing) {
        if (learning) lessons.keep(learning, editor.draft);
        else if (commitEditor()) dropDraft();
        editing = null;
    }
    document.querySelectorAll('dialog[open]').forEach((d) => d.close());
    if (run && saves(run) && !run.battle.over) saveProgress();
    stopBattle();
    run = null;
    return back;
}

// 受け取った戦術に挑む。開いている画面を片づけてから、挑戦状の窓を出す
function startDuel(foe) {
    const back = clearForImport();
    if (!back) return;
    showScene(back);
    duelScreen.open(foe, back);
    music.play('select');
}

const duelScreen = createDuelScreen({
    tactic: myTactic,
    options: () => tacticOptions(tacticRef(settings.tactic) ? settings.tactic : 'b:sample'),
    pick: (value) => { settings.tactic = value; saveSettings(); },
    edit: editForShare,
    share: (mine) => openShare(`「${mine.name}」で返事`, `${baseUrl()}#r=${encodeTactic(mine)}`),
    saved: (foe) => rulesets.some((r) => contentOf(r.tactic) === contentOf(foe)),
    // 受け取った戦術を一覧に入れる。選んでいる自分の戦術は変えない
    save: (foe) => {
        const status = took(shelf.add(structuredClone(foe)));
        if (status === 'full') { fullToast(); return false; }
        if (!$('screen-tactics').hidden) renderTactics();
        if (!$('screen-title').hidden) renderTitle();
        if (status === 'failed') return 'failed';
        music.play('place');
        return true;
    },
    watch: ({ number, ...options }) => startBattle({ ...options, mode: 'replay', origin: 'duel', duel: number }),
    // 見た戦いの画面で閉じたら、受け取った画面へ戻る
    leave: (back) => {
        if (!run?.duel) return;
        stopBattle();
        run = null;
        showScene(back);
    },
    sound: (name) => music.play(name)
});

// ---------- オンライン対戦（入口とロビーは netplay-lobby.js の画面） ----------

const online = new NetplayLobby({
    title: '3rd Force',
    game: GAME,
    serverUrl: getServerUrl(),
    storageKey: 'thirdforce.online',
    allowCpu: true,
    minPlayers: 2,
    maxPlayers: 2,
    settings: [{ key: 'cpu', label: 'CPU の戦術', options: CPU_LEVELS.map((l) => ({ value: l.id, label: l.label })) }],
    onStart: (controller) => { onlineController = controller; onlineMatchShown = null; onlineUpdate(); },
    onUpdate: () => onlineUpdate(),
    onError: (message) => toast(message),
    onExit: () => {
        onlineController = null;
        onlineMatchShown = null;
        stopBattle();
        run = null;
        document.querySelectorAll('dialog[open]').forEach((d) => d.close());
        showScene('title');
    }
});

function onlineUpdate() {
    const view = onlineController?.getView();
    if (!view) return;
    if (view.phase === 'submit') {
        // 再戦が始まったら、再生中のリプレイも片づけてから提出の画面にする
        if (run) { stopBattle(); run = null; flowScreen.close(); workScreen.close(); $('result-dialog').open && $('result-dialog').close(); }
        renderSubmit(view);
        return;
    }
    if (view.phase === 'over' && view.battle && onlineMatchShown !== onlineController.matchId) {
        onlineMatchShown = onlineController.matchId;
        let tactics;
        try {
            tactics = view.battle.tactics.map(decodeTactic);
        } catch (error) {
            toast(error.message);
            return;
        }
        if (!supportsEngine(view.battle.engine)) { toast('この版では再現できない対戦です'); return; }
        $('result-dialog').open && $('result-dialog').close();
        startBattle({ tactics, seed: view.battle.seed, engine: view.battle.engine, mySide: view.seat ?? 0, spectator: view.seat === null || view.seat === undefined, mode: 'online', names: view.players.map((p) => p.name) });
    }
}

function renderSubmit(view) {
    showScene('submit');
    const watching = view.seat === null || view.seat === undefined;
    const me = view.players[watching ? 0 : view.seat];
    const other = view.players[watching ? 1 : 1 - view.seat];
    // 観戦している人には、戦術を出す欄を見せない
    $('submit-tactic').hidden = watching;
    $('submit').hidden = watching;
    $('submit-vs').textContent = `${me?.name ?? 'あなた'} 対 ${other?.name ?? '相手'}`;
    const submitted = Boolean(view.mine);
    $('submit-tactic').innerHTML = tacticOptions(settings.tactic);
    $('submit-tactic').disabled = submitted;
    $('submit').disabled = submitted;
    $('submit-status').textContent = watching ? '2人が戦術を選んでいます' : submitted
        ? (other?.submitted ? 'そろいました' : '相手が戦術を選んでいます')
        : (other?.submitted ? '相手は戦術を出しました' : '');
}

function submitOnline() {
    const tactic = tacticRef($('submit-tactic').value);
    if (!tactic || !onlineController) return;
    if (onlineController.send({ type: 'submit', tactic: encodeTactic(withoutBoost(tactic)), engine: ENGINE_VERSION }) !== false) music.play('place');
}

// ---------- 勝ち抜き ----------

const flowScreen = createFlowScreen({ sound: (name) => music.play(name) });
const workScreen = createWorkScreen({ sound: (name) => music.play(name) });

// ---------- 総当たり ----------

let editorFromLeague = false;
const league = createLeagueScreen({
    rulesets: () => rulesets,
    watch: (options) => startBattle({ ...options, mode: 'replay', origin: 'league' }),
    edit: (tactic, id) => {
        if (!keepDraft()) return;
        const entry = rulesets.find((r) => r.id === id);
        openEditor(entry?.tactic ?? tactic, id, null, null, true);
        music.play('select');
    },
    sound: (name) => music.play(name)
});

// 通信簿の相手の行から、直す・ヒント・挑むへ
function fromCardTo(action, stageId) {
    fromCard = true;
    music.play('select');
    if (action === 'fight') {
        showScene('stages');
        stages.openIntro(stageId);
        return;
    }
    if (editForStage(myTactic(), stageId) && action === 'hint') hintScreen.open();
}

const card = createCardScreen({
    tactic: myTactic,
    options: () => tacticOptions(tacticRef(settings.tactic) ? settings.tactic : 'b:sample'),
    pick: (value) => { settings.tactic = value; saveSettings(); },
    act: fromCardTo,
    sound: (name) => music.play(name)
});

const streak = createStreakScreen({
    tactic: myTactic,
    options: () => tacticOptions(tacticRef(settings.tactic) ? settings.tactic : 'b:sample'),
    pick: (value) => { settings.tactic = value; saveSettings(); },
    watch: (options) => startBattle({ ...options, mode: 'replay', origin: 'streak' }),
    // 止まった相手を「試す」「ヒント」の相手にする
    edit: (tactic, stageId) => {
        if (!keepDraft()) return;
        clearOrigin();
        fromStreak = true;
        music.play('select');
        openSource(tactic, stageId);
    },
    // 最高記録の戦術の中を見る（変えなければ保存しない）
    openRecord: (tactic) => {
        if (!keepDraft()) return;
        clearOrigin();
        fromStreak = true;
        music.play('select');
        openShared(tactic);
    },
    sound: (name) => music.play(name)
});

function renderStreakEntry() {
    const open = streakOpen(loadProgress());
    const best = loadStreak();
    $('stages-streak').disabled = !open;
    $('stages-streak').textContent = !open ? '連破：12人の全員突破で開きます' : best ? `連破（最高 ${best.n}人）` : '連破';
}

function openCard(back) {
    cardBack = back;
    showScene('card');
    music.play('select');
}

const stages = createStageScreen({
    openFlow: (options) => flowScreen.open(options),
    openWork: (options) => workScreen.open(options),
    play: (options) => startBattle({ ...options, mode: 'stage' }),
    showScene: (name) => { stopBattle(); run = null; showScene(name); },
    myTactic,
    options: () => tacticOptions(tacticRef(settings.tactic) ? settings.tactic : 'b:sample'),
    pick: (value) => { settings.tactic = value; saveSettings(); },
    editTactic: (tactic, stageId, line, bind) => { run = null; if (editForStage(tactic, stageId, bind) && line !== undefined) editor.showLine(line); },
    hintTactic: (tactic, stageId, bind) => { run = null; if (editForStage(tactic, stageId, bind)) hintScreen.open(); },
    openRecord: (tactic, stageId) => {
        run = null;
        if (editForStage(tactic, stageId)) editing.ref ??= `r:${stageId}`;
    },
    commandFoe: (stageId) => { settings.commandFoe = `stage:${stageId}`; saveSettings(); commandScreen.open(); },
    sound: (name) => music.play(name)
});

// ---------- 戦術の手ほどき ----------

const lessons = createLessonScreen({
    edit: (tactic, lessonId) => { run = null; openEditor(tactic, null, null, lessonId); },
    play: (options) => startBattle({ ...options, mode: 'lesson' }),
    finish: finishLessons,
    leave: () => { stopBattle(); run = null; showScene('title'); },
    sound: (name) => music.play(name)
});

// 作った戦術を「自分の戦術」に保存して、勝ち抜きの1人目へ
function finishLessons(tactic) {
    const mine = { ...structuredClone(tactic), name: '手ほどきの戦術' };
    rulesets = shelf.read();
    let id = rulesets.find((r) => JSON.stringify(r.tactic) === JSON.stringify(mine))?.id;
    let status = 'ok';
    if (!id) {
        const result = shelf.add(mine);
        status = took(result);
        if (status !== 'full') id = result.id;
    }
    if (id) { settings.tactic = id; saveSettings(); }
    stopBattle();
    run = null;
    showScene('stages');
    stages.openIntro('wave');
    if (status !== 'failed') toast(id ? '「手ほどきの戦術」を保存しました' : `自分の戦術が${MAX_SAVED}個あるので、保存していません`);
}

// 遊び方・勝ち抜きの一覧・タイトルから、手ほどきを開く
function openLessons() {
    if (onlineController) { toast('オンライン対戦中は開けません'); return; }
    if ($('help-dialog').open) $('help-dialog').close();
    if (!$('screen-editor').hidden) {
        if (learning) lessons.keep(learning, editor.draft);
        else if (!commitEditor()) return;
    }
    if (!$('screen-game').hidden) {
        if (saves(run) && !run.battle.over) saveProgress();
        stopBattle();
        run = null;
        showScene('title');
    }
    lessons.open();
    music.play('select');
}

// ---------- 詰め戦術 ----------

const puzzles = createPuzzleScreen({
    show: () => { stopBattle(); run = null; showScene('puzzle'); },
    play: (options) => startBattle({ ...options, mode: 'puzzle' }),
    sound: (name) => music.play(name)
});

// ---------- 指揮（手で出撃する） ----------

function startCommand({ foe, tactic, help, speed, ref = settings.tactic }) {
    startBattle({ tactics: [tactic, foe.tactic], names: ['あなた', foe.name], mode: 'command', command: { help, inputs: [] }, speed, ref });
}

const commandScreen = createCommandScreen({
    start: startCommand,
    settings: () => settings,
    save: (changes) => { Object.assign(settings, changes); saveSettings(); },
    myTactic,
    options: () => tacticOptions(tacticRef(settings.tactic) ? settings.tactic : 'b:sample'),
    run: () => run,
    refresh: () => saveProgress(),
    toBoardY: (clientY) => board.toBoardY(clientY),
    sound: (name) => music.play(name)
});

// ---------- 起動 ----------

function setup() {
    drawTitleArt();
    $('help').innerHTML = helpMarkup();
    // 対戦中に遊び方を読む間は、対戦を止める。閉じたら、元に戻す
    const openHelp = () => {
        if (run && !run.paused && !run.battle.over) { run.paused = run.heldByHelp = true; renderSpeed(); }
        $('help-dialog').showModal();
        music.play('select');
    };
    $('help-dialog').addEventListener('close', () => {
        if (!run?.heldByHelp) return;
        run.paused = run.heldByHelp = false;
        renderSpeed();
    });
    ['open-help-title', 'open-help-game', 'open-help-editor', 'open-help-puzzle', 'open-help-submit'].forEach((id) => $(id).addEventListener('click', openHelp));

    $('my-tactic').addEventListener('change', (e) => { settings.tactic = e.target.value; saveSettings(); music.play('select'); });
    $('cpu-level').addEventListener('click', (e) => {
        const b = e.target.closest('[data-level]');
        if (!b) return;
        settings.level = b.dataset.level;
        saveSettings();
        renderTitle();
        music.play('select');
    });
    $('start').addEventListener('click', startCpu);
    $('resume').addEventListener('click', resume);
    $('watch').addEventListener('click', startWatch);
    $('open-tactics').addEventListener('click', () => { showScene('tactics'); music.play('select'); });
    $('online').addEventListener('click', () => online.open());

    $('open-league').addEventListener('click', () => { showScene('league'); music.play('select'); });
    $('league-back').addEventListener('click', () => { showScene('tactics'); music.play('cancel'); });
    $('tactics-back').addEventListener('click', () => { showScene('title'); music.play('cancel'); });
    // ほかの窓が一覧を書いたら読み直す。エディタや対戦の画面は、そのままにする
    window.addEventListener('pagehide', () => {
        if (editing && !learning && !untouched()) drafts.close(currentDraft(), commitOnClose);
    });
    // 閉じずに戻ってきたら、closed の印を外す
    window.addEventListener('pageshow', (event) => { if (event.persisted && editing && drafts.owns()) saveDraft(); });
    window.addEventListener('storage', (event) => {
        if ((event.key === null || event.key === KEYS.league) && !$('screen-league').hidden) league.sync();
        if (event.key !== null && event.key !== KEYS.rulesets) return;
        rulesets = shelf.read();
        if (settings.tactic && !tacticRef(settings.tactic)) settings.tactic = savedSettings.tactic = 'b:sample';
        if (!$('screen-tactics').hidden) renderTactics();
        else if (!$('screen-title').hidden) renderTitle();
    });
    $('new-tactic').addEventListener('click', () => {
        if (!keepDraft()) return;
        if (rulesets.length >= MAX_SAVED) { toast(`保存できるのは ${MAX_SAVED} までです`); music.play('error'); return; }
        openEditor(emptyTactic(), null);
        music.play('select');
    });
    $('screen-tactics').addEventListener('click', onTacticsClick);

    $('lesson-link').addEventListener('click', openLessons);
    $('stages-lessons').addEventListener('click', openLessons);
    $('stages-puzzles').addEventListener('click', () => { puzzles.openList(); music.play('select'); });
    $('puzzle-back').addEventListener('click', () => { showScene('stages'); puzzles.openList(); music.play('cancel'); });
    $('help').addEventListener('click', (e) => { if (e.target.closest('[data-open-lessons]')) openLessons(); });
    $('lesson-try').addEventListener('click', () => {
        let tactic;
        try { tactic = editor.normalized(); } catch (error) { toast(error.message); music.play('error'); return; }
        lessons.challenge(learning, tactic);
    });
    $('lesson-reset').addEventListener('click', (event) => {
        // 直してあるときは戻せないので、もう一度押して決める
        if (lessons.edited(learning, editor.draft)) {
            if (!resetArmed) {
                armReset();
                music.play('select');
                return;
            }
            if (event.detail > 0 && performance.now() - resetArmed.at < DOUBLE_TAP_MS) return;
        }
        disarmReset();
        lessons.reset(learning);
        music.play('cancel');
    });
    $('open-command').addEventListener('click', () => { commandScreen.open(); music.play('select'); });
    $('open-stages').addEventListener('click', () => { showScene('stages'); music.play('select'); });
    $('stages-back').addEventListener('click', () => { showScene(fromCard ? 'card' : 'title'); music.play('cancel'); });
    $('stage-close').addEventListener('click', () => { if (fromCard) showScene('card'); });
    $('open-card').addEventListener('click', () => openCard('tactics'));
    $('stages-card').addEventListener('click', () => openCard('stages'));
    $('stages-streak').addEventListener('click', () => { showScene('streak'); music.play('select'); });
    $('streak-back').addEventListener('click', () => { showScene('stages'); music.play('cancel'); });
    $('card-back').addEventListener('click', () => { showScene(cardBack); music.play('cancel'); });
    $('challenge').addEventListener('click', () => {
        if (rivalShare) { if (commitEditor(true)) { useSource(); backToDuel(); } }
        else if (fromStreak) backToStreak();
        else if (challenging) backToStage();
        else fightRival();
    });
    $('editor-back').addEventListener('click', leaveEditor);
    $('save-tactic').addEventListener('click', () => saveEditor());
    $('trial').addEventListener('click', runTrial);
    $('tactic-name').addEventListener('click', () => {
        $('name-input').value = editor.draft.name;
        $('name-dialog').returnValue = ''; // 前の「決める」が残ると、戻る操作でも名前が変わる
        $('name-dialog').showModal();
    });
    $('name-dialog').addEventListener('close', () => {
        const name = $('name-input').value.trim().slice(0, 16);
        if ($('name-dialog').returnValue === 'ok' && name) editor.rename(name);
    });

    $('speed').addEventListener('click', (e) => {
        const b = e.target.closest('[data-speed]');
        if (!b || !run) return;
        run.speed = viewSpeed = Number(b.dataset.speed);
        settings.viewSpeed = viewSpeed;
        saveSettings();
        renderSpeed();
        music.play('select');
    });
    $('pause').addEventListener('click', () => {
        if (!run) return;
        run.paused = !run.paused;
        renderSpeed();
        commandScreen.paused(run);
    });
    $('skip').addEventListener('click', () => {
        if (run?.summary) showOutcome(run.summary);
        else skipToEnd();
    });
    $('home').addEventListener('click', () => {
        if (run?.origin === 'online') return online.confirmLeave();
        if (run?.origin === 'trial') return backToEditor();
        if (saves(run) && !run.battle.over) saveProgress();
        stopBattle();
        const back = run?.origin === 'streak' ? 'streak' : 'title'; // 連破の戦いを見ていたら、結果に戻る
        run = null;
        showScene(back);
    });
    $('submit-home').addEventListener('click', () => online.confirmLeave());
    $('submit').addEventListener('click', submitOnline);
    // 相手の提出などで画面を描き直しても、選んだ戦術が戻らないように覚える
    $('submit-tactic').addEventListener('change', (e) => { settings.tactic = e.target.value; saveSettings(); music.play('select'); });

    $('again').addEventListener('click', () => {
        if (run?.origin === 'trial') return backToEditor();
        $('result-dialog').close();
        if (run?.origin === 'online') return online.rematch();
        if (run?.origin === 'league') { stopBattle(); run = null; return showScene('league'); }
        if (run?.origin === 'streak') { stopBattle(); run = null; return showScene('streak'); }
        if (run?.origin === 'watch') return startWatch();
        if (run?.origin === 'command') {
            const tactic = tacticRef(run.ref);
            return commandScreen.begin(foeIdOf(run.record.tactics[1]), tactic ? { tactic, ref: run.ref, help: run.record.manual?.help } : undefined);
        }
        if (run?.origin === 'replay') return playRecord(run.record, 'replay', run.names); // 共有された記録
        startCpu(run?.level, run?.ref);
    });
    const replay = (startTick = 0) => {
        $('result-dialog').close();
        const { record, names, origin, mySide, level, spectator, ref } = run;
        startBattle({ tactics: record.tactics, seed: record.seed, engine: record.engine, command: record.manual ?? null, names, mySide, level, origin, spectator, ref, mode: origin === 'watch' ? 'watch' : 'replay', startTick });
    };
    $('review-from-result').addEventListener('click', (event) => {
        if (event.detail > 0 && performance.now() - reviewOpenedAt < DOUBLE_TAP_MS) return;
        openReview($('result-review').hidden);
    });
    $('result-review').addEventListener('click', (event) => {
        if (event.detail > 0 && performance.now() - reviewOpenedAt < DOUBLE_TAP_MS) event.stopPropagation();
    }, true);
    $('replay').addEventListener('click', () => replay());
    $('flow-from-result').addEventListener('click', () => {
        if (!run) return;
        const { record, names, mySide, origin, mode } = run;
        flowScreen.open({ record, names, mySide, watch: origin === 'watch' || mode === 'watch' || run.spectator, play: replay });
    });
    // 結果から戦術を直す。line があれば、その行が見える位置で開く
    const editFromResult = (line) => {
        if (!keepDraft()) return false;
        $('result-dialog').close();
        const tactic = run.record.tactics[run.mySide];
        const ref = settings.tactic;
        const own = rulesets.find((r) => r.id === ref);
        const fromOnline = run.origin === 'online'; // 部屋を出ると run がなくなるので、先に控える
        // 相手は、この対戦の相手にする（前に勝ち抜きから直しに来たときの相手を残さない）
        const [kind, foe] = (run.origin === 'command' ? foeIdOf(run.record.tactics[1]) ?? '' : '').split(':');
        rivalLevel = run.origin === 'cpu' ? run.level : kind === 'level' ? foe : null;
        binding = false;
        rivalShare = null;
        if (fromOnline) online.leave();
        // オンラインの記録は強化を外してあるので、外して同じなら、保存してある戦術を開く
        const same = own && JSON.stringify(fromOnline ? withoutBoost(own.tactic) : own.tactic) === JSON.stringify(tactic);
        const stageId = kind === 'stage' ? foe : null;
        if (same) openEditor(own.tactic, own.id, stageId);
        else openSource(tactic, stageId);
        if (line !== undefined) editor.showLine(line);
        return true;
    };
    $('edit-from-result').addEventListener('click', () => editFromResult());
    $('hint-from-result').addEventListener('click', () => { if (editFromResult()) hintScreen.open(); });
    $('work-from-result').addEventListener('click', () => {
        if (!run) return;
        const { record, mySide } = run;
        workScreen.open({ records: [record], side: mySide, tactic: record.tactics[mySide], edit: editFromResult });
    });
    $('share-battle').addEventListener('click', () => openShare('この対戦を共有', `${baseUrl()}#b=${encodeRecord(run.record)}`));
    $('result-home').addEventListener('click', () => {
        $('result-dialog').close();
        if (run?.origin === 'online') return online.leave();
        if (run?.origin === 'trial') editing = null; // 直しかけは下書きに残り、「続きから」で開ける
        stopBattle();
        run = null;
        showScene('title');
    });
    $('share-copy').addEventListener('click', async () => {
        try {
            await navigator.clipboard.writeText($('share-url').value);
            $('share-copy').textContent = 'コピーしました';
        } catch {
            $('share-url').select();
            $('share-copy').textContent = '選んだ文字をコピーしてください';
        }
        music.play('select');
    });
    $('share-close').addEventListener('click', () => $('share-dialog').close());

    window.addEventListener('resize', () => { board.resize(); if (run) board.draw(run.battle, { mySide: run.mySide }); });
    const holdCommand = () => {
        if (run?.mode === 'command' && !run.battle.over && !run.paused) { run.paused = true; renderSpeed(); commandScreen.paused(run); }
    };
    window.addEventListener('blur', holdCommand); // 画面が見えたまま操作がほかへ移ったときも止める
    document.addEventListener('visibilitychange', () => {
        if (!document.hidden || !saves(run)) return;
        // 指揮は、戻ったときに手を出せないまま進まないように止める
        holdCommand();
        saveProgress();
    });

    // 切り替わった直後の指とマウスは、画面の入口で止める（キーボードの click は detail が 0。窓は画面の外にある）
    const holdEarlyTap = (event) => {
        if ((event.type === 'pointerdown' || event.detail > 0) && performance.now() - arrivedAt < DOUBLE_TAP_MS && event.target.closest?.('.screen')) event.stopPropagation();
    };
    document.addEventListener('pointerdown', holdEarlyTap, true);
    document.addEventListener('click', holdEarlyTap, true);

    // ページの拡大を止める
    preventZoom();
    document.addEventListener('contextmenu', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });

    migrateSave();
    showScene('title');
    importFromHash();
    window.addEventListener('hashchange', importFromHash);
    registerServiceWorker();
    // 招待URL（?room=）か、前回入っていた部屋があれば、オンライン対戦に入る
    online.boot();
    // 確かめるときに使う
    window.__app = {
        get run() { return run; }, get editor() { return editor; }, get rulesets() { return rulesets; }, online, stages, lessons, puzzles, command: commandScreen,
        startCpu, startWatch, skipToEnd, openEditor
    };
}

setup();
