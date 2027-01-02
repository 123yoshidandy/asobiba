/**
 * 画面（タイトル・編成・対戦・シート）
 * 画面はビューだけを見て描く。操作はコントローラーの send(seat, command) に渡す
 * 対戦：自分のポケモンを押す → 光るマスを押して動く → 技を選んで相手を押す（相手を直接押すと、届くマスへ動いて攻撃する）
 */

import LocalGameController, { loadSavedGame, peekSavedGame, clearSavedGame, CPU_STEP_DELAY_MS } from './game-controller.js';
import { MIN_PLAYERS, MAX_PLAYERS, END_REASONS, normalizeTeam, downgradeTeam } from './game.js';
import {
    W, H, TYPES, MOVES, SPECIES, SPECIES_IDS, CONDITIONS2, ACTIONS5, MAX_RULES, MOVE_SLOTS2, TEAM_SIZE,
    TERRAINS, RULES_VERSION, poolOf, statsOf, moveRangeOf
} from './data.js';
import { reachable, targetsFrom, key, dist, rangeOf, movOf, terrainAt, forecast, isSelfMove, selfUsable, verOf, wastedReason, deadRules } from './rules.js';
import { effectText, moveNumbers, forecastText, conditionText, traitText, unitMarks, judgeText, hpShares } from './describe.js';
import { ABILITIES, ABILITY_OF, ITEMS } from './traits.js';
import { planAttack, rivalAttacks } from './game-view.js';
import { normalizeLevel } from './cpu-player.js';
import { createTeamStore, defaultTeam, TEAM_KEYS } from './team.js';
import { GYMS, gymById, nextGym, isOpen, loadProgress, recordGym, totalStars, MAX_STARS } from './gym.js';
import { listHtml, foeHtml, resultHtml, gymLabel } from './gym-view.js';
import * as Factory from './factory.js';
import Game from './game.js';
import { startReview } from './review-thread.js';
import { reviewHtml, turningHtml } from './review-view.js';
import { createGameView } from './game-view.js';
import { introHtml, draftHtml, readyHtml, swapHtml, overHtml, overLine } from './factory-view.js';
import PuzzleController, { puzzleById, puzzleNo, loadSolved, loadSolved2, recordSolved, isOpenPuzzle, isOpenPuzzle2, canPlay } from './puzzle.js';
import { puzzleListHtml, puzzleForecast } from './puzzle-view.js';
import { saveWin, loadWins, isRuleOnly, loadRuleWins, saveRuleWin, BIND_TEAMS_KEY } from './record.js';
import { loadStash, putStash, keepSpot } from './stash.js';
import { boardHtml, boardNote, swapOrder } from './team-board.js';
import { BINDS, brokenBind, keptBind, loadBindWins, saveBindWin } from './bind.js';
import { recordHtml } from './record-view.js';
import { PUZZLES } from './puzzle-data.js';
import { PUZZLES2 } from './puzzle2-data.js';
import LeagueScreen from './league-ui.js';
import { isLeagueOpen, loadLeague, loadLeagueBest } from './league.js';
import { startTrial } from './trial-thread.js';
import { needsSwap } from './order.js';
import { emptyStats, trialGames, previousRecord, loadHistory, recordTrial, compareEntries, compareGames } from './trial.js';
import { trialSetupHtml, trialResultHtml, compareRowsHtml, orderHtml, swapinHtml } from './trial-view.js';
import { startAdvice } from './advice-thread.js';
import { applyChange } from './advice.js';
import { adviceHtml, searchText } from './advice-view.js';
import { HELP_HTML } from './help.js';
import { music } from './music.js';
import { NetplayLobby } from './netplay/netplay-lobby.js';
import { getServerUrl, GAME } from './online-config.js';
import { currentUser, recordResult } from './netplay/user-stats.js';
import * as Motion from './motion/motion.js';
import { loadJson, saveJson, notifyBrokenSave, guardStart, saveStartSettings, loadStartSettings } from './safe-storage.js';
import { createSeed } from './random.js';
import { cpuLevelSetting } from './cpu-levels.js';

// オンラインのコントローラーを、画面が使うローカルの形（send(seat, command)・canControl(seat) など）に合わせる
// オンラインでは自分の席だけを動かす。ヒントはない
function onlineAdapter(net) {
    const mySeat = () => net.getView()?.you;
    return {
        isOnline: true,
        net,
        getView: () => net.getView(),
        canControl: (seat) => seat === mySeat(),
        send: (seat, command) => seat === mySeat() && net.send(command),
        get awaitingResponse() { return net.awaitingResponse; },
        suggest: () => null,
        scheduleCpu() {},
        stop: () => net.stop()
    };
}

const SETTINGS_KEY = 'pokemon-battle.settings';
const START_KEY = `${SETTINGS_KEY}.start`;
const AUTO_DELAY_MS = 450;
const AUTO_RETRIES = 3; // オンラインで断られた自動の操作を、続けて送り直す回数
const GUARD_MS = 450; // ボタンや行き先が替わった直後の、指やマウスの押し直しは無視する
const reduceMotion = () => !Motion.enabled(); // 速さが「なし」（動きを減らす設定を含む）

const $ = (id) => document.getElementById(id);
const escapeHtml = (text) => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const ICONS = {
    home: '<svg viewBox="0 0 24 24" class="line-icon"><path d="M4 11 12 4l8 7"/><path d="M6 10v9h12v-9"/><path d="M10 19v-5h4v5"/></svg>',
    help: '<svg viewBox="0 0 24 24" class="line-icon"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
    log: '<svg viewBox="0 0 24 24" class="line-icon"><path d="M6 4h12v16H6z"/><path d="M9 8h6M9 12h6M9 16h4"/></svg>'
};

function loadSettings(key = SETTINGS_KEY) {
    try {
        const s = loadJson(key, {});
        return { level: normalizeLevel(s.level), auto: s.auto === true };
    } catch {
        return { level: 'normal', auto: false };
    }
}

function saveSettings(settings) {
    saveJson(SETTINGS_KEY, settings);
}

// ポケモンの丸（タイプの色。2タイプなら斜めに塗り分ける）
const typeBg = (types) => {
    const [a, b = a] = types.map(t => TYPES[t].color);
    return `background:linear-gradient(135deg, ${a} 0 50%, ${b} 50% 100%)`;
};
const typeChips = (types) => types.map(t => `<span class="type" style="background:${TYPES[t].color}">${TYPES[t].name}</span>`).join('');
const avatar = (id, cls = '') => `<span class="avatar ${cls}" style="${typeBg(SPECIES[id].types)}">${SPECIES[id].short}</span>`;
const hpBar = (u) => {
    const r = Math.max(0, u.hp) / u.maxHp;
    return `<span class="hp ${r <= 0.3 ? 'low' : r <= 0.6 ? 'mid' : ''}"><i style="width:${(r * 100).toFixed(1)}%"></i></span>`;
};
const moveLine = (moveId, user) => {
    const m = MOVES[moveId];
    const cat = { p: '物理 ', s: '特殊 ', st: '' }[m.cat];
    const effect = effectText(moveId, user);
    return `<span class="type" style="background:${TYPES[m.type].color}">${TYPES[m.type].name}</span><b>${m.name}</b><small>${cat}${moveNumbers(moveId)}${effect ? `・${effect}` : ''}</small>`;
};
const rulesText = (rules) => (rules.length ? rules.map((r, i) => `${'①②③'[i]}${CONDITIONS2[r.cond]}→${ACTIONS5[r.act]}`).join(' ') : 'ルールなし（最も近い敵を攻撃）');
// 負けた結果の窓の「分かれ目」の場所（あとから入るので、高さを先に取っておく）
const TURNING_BOX = '<div class="result-turn" id="result-turn"></div>';

export default class UI {
    constructor() {
        this.settings = loadSettings();
        this.teamStore = createTeamStore();
        this.team = this.teamStore.read();
        this.controller = null;
        this.view = null;
        this.sel = null;         // 動かしているポケモン：{ unit, to: { x, y }, move: null|0|1, aim?: 攻撃の下書き }
        this.inspect = null;     // 見ているポケモン：{ seat, unit }
        this.land = null;        // 見ている地形：'grass' | 'water' | 'high'
        this.hint = null;        // { key, command }
        this.autoOnce = false;   // 「全員おまかせ」：このフェイズだけ自動で動かす
        this.autoTimer = null;
        this.resultTimer = null;
        this.resultShown = false;
        this.teamSent = false;
        this.teamSetupOpened = false;
        this.sheetKind = null;
        this.foeId = null;       // 紹介を開いている相手（ジムめぐり）
        this.teamReturn = null;  // 編成から戻る先（'foe' なら相手の紹介）
        this.trialGym = null;    // 試す相手のジム（なければ CPU）
        this.trialReturn = null; // 試すから戻る先：null（編成）| 'foe'（相手の紹介）| 'result'（対戦の結果）
        this.foeReturn = null;   // 相手の紹介から戻る先（'record' なら記録）
        this.puzzleReturn = null; // 詰め問題から戻る先（'record' なら記録）
        this.teamUndo = null;    // 勝った編成を入れる前の編成：{ gym, team（前）, applied（入れた編成） }
        this.stashGuard = 0;     // 控えの窓の、二度押しを受けない時刻
        this.moving = null;      // 並べ替えで選んだ1匹目の番号
        this.movedAt = { pos: null, until: 0 }; // 同じコマの二度押しを受けない
        this.recordGuard = 0;    // 「元に戻す」の直後は、記録の押しものを受けない
        this.run = null;         // バトルファクトリーの挑戦
        this.review = null;      // ふり返り：{ record, data, stop, at（盤で見ている場面）, side }
        this.picks = [];         // 借りる候補の選び
        this.trade = { own: null, foe: null }; // 入れ替えの選び
        // ほかのタブで保存されたら、タイトルにいるときは読み直す（ほかの画面は、開き直すときに読む）
        globalThis.addEventListener?.('storage', (event) => {
            if ($('screen-title').hidden || (event.key !== null && !TEAM_KEYS.includes(event.key))) return;
            this.team = this.teamStore.read();
            this.renderTitle();
        });
        ['home', 'open-help-game', 'open-log'].forEach(id => {
            $(id).innerHTML = ICONS[{ home: 'home', 'open-help-game': 'help', 'open-log': 'log' }[id]];
        });
        // オンライン対戦（入口とロビーは netplay-lobby.js の画面）。足りない席は CPU
        this.online = new NetplayLobby({
            settings: [cpuLevelSetting()],
            title: 'ポケモン6対6タクティクス',
            game: GAME,
            serverUrl: getServerUrl(),
            cpuStepDelayMs: CPU_STEP_DELAY_MS,
            minPlayers: MIN_PLAYERS,
            maxPlayers: MAX_PLAYERS,
            onStart: (net) => this.beginGame(this.controller?.net === net ? this.controller : onlineAdapter(net)),
            onLobby: () => this.showOpponentLeft(),
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
                this.retryAuto();
            },
            onExit: () => {
                this.controller = null;
                this.showTitle();
            }
        });
        this.bindTitle();
        this.bindTeam();
        this.bindGym();
        this.bindFactory();
        this.league = new LeagueScreen(this);
        this.bindPuzzle();
        this.bindTrial();
        this.bindGame();
        // 動きの速さ：CSS の長さに倍率を渡し、タイトル画面に切り替えを出す
        const applyScale = () => document.documentElement.style.setProperty('--motion-scale', String(Motion.speedScale()));
        applyScale();
        Motion.onSpeedChange(applyScale);
        window.addEventListener('resize', () => this.fitBoard());
        document.addEventListener('contextmenu', event => {
            if (!event.target.closest('input, textarea, select')) event.preventDefault();
        });
    }

    // ---- タイトル ----

    bindTitle() {
        // 結果の窓の「ホーム」などの二度押しが、下の「バトル開始」や強さに当たらないように
        $('screen-title').addEventListener('click', event => { if (this.guarded(event)) event.stopPropagation(); }, true);
        $('level').addEventListener('click', event => {
            const button = event.target.closest('button');
            if (!button) return;
            music.play('select');
            this.settings.level = button.dataset.level;
            saveSettings(this.settings);
            this.renderTitle();
        });
        guardStart($('start'), peekSavedGame, () => this.start());
        $('resume').addEventListener('click', () => {
            const saved = loadSavedGame();
            if (saved) this.startWith(saved);
            else {
                notifyBrokenSave();
                this.renderTitle();
            }
        });
        $('open-team').addEventListener('click', () => {
            music.play('select');
            this.teamReturn = null;
            this.showTeam();
        });
        $('open-help-title').addEventListener('click', () => this.openHelp());
        $('online-button').addEventListener('click', () => this.online.open());
    }

    renderTitle() {
        $('level').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.level === this.settings.level));
        const saved = peekSavedGame();
        $('resume').hidden = !saved;
        const gym = saved ? gymLabel(saved.options?.gym) : '';
        $('resume').textContent = gym ? `続きから（${gym}）` : '続きから';
        $('start').className = $('resume').hidden ? 'btn primary' : 'btn secondary'; // 途中の対局があるときは「続きから」が主
        $('online-button').hidden = !this.online.available;
        $('team-preview').innerHTML = this.team.map(t => avatar(t.id)).join('');
        this.renderProgress();
    }

    // タイトルのボタンの下に、進み具合を添える（まだ何もなければ出さない）
    renderProgress() {
        const progress = loadProgress();
        const stars = totalStars(progress);
        const solved = loadSolved().size;
        const best = Factory.loadBest();
        const set = (id, label, note) => {
            $(id).innerHTML = note ? `<span>${label}</span><small>${note}</small>` : label;
            $(id).classList.toggle('stack', !!note);
        };
        // 途中の挑戦があれば、そのことを出す（タイトルの「続きから」には出ないため）
        const league = loadLeague();
        const run = Factory.loadRun();
        set('open-gym', 'ジムめぐり', league?.phase === 'ready' || league?.phase === 'battle' ? 'リーグ挑戦中' : stars ? `★${stars}/${MAX_STARS}` : '');
        set('open-puzzle', '詰め問題', solved ? `${solved}/${PUZZLES.length}` : '');
        set('open-factory', 'ファクトリー', run && run.phase !== 'over' ? `挑戦中・${run.streak}連勝` : best ? `最高${best}連勝` : '');
    }

    showScreen(name) {
        ['title', 'team', 'gym', 'foe', 'factory', 'league', 'puzzle', 'record', 'trial', 'game'].forEach(s => { $(`screen-${s}`).hidden = s !== name; });
        if (['title', 'team', 'gym', 'foe'].includes(name)) this.team = this.teamStore.read(); // ほかのタブの保存を取り込む
        if (name !== 'trial') this.endTrial();
    }

    showTitle() {
        this.teamUndo = null;
        this.foeReturn = null;
        this.endReview();
        this.controller?.stop();
        this.controller = null;
        this.autoTimer?.();
        this.resultTimer?.();
        this.resultTimer = null;
        this.closeSheet();
        this.showScreen('title');
        this.renderTitle();
        this.guardUntil = performance.now() + GUARD_MS;
    }

    // 編成の保存の結果を受け取る
    keepTeam({ team, ok }) {
        this.team = team;
        if (!ok) queueMicrotask(() => this.toast('編成を保存できませんでした')); // 成功の知らせより後に出す
    }

    start() {
        saveStartSettings(START_KEY, { ...this.settings, team: this.team });
        clearSavedGame();
        const seed = createSeed();
        this.startWith({
            players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: 'CPU', isCPU: true }],
            options: { seed, first: 0, level: this.settings.level, rules: RULES_VERSION },
            team: this.team
        });
    }

    // ---- 詰め問題 ----

    bindPuzzle() {
        $('open-puzzle').addEventListener('click', () => {
            music.play('select');
            this.showPuzzles();
        });
        $('puzzle-back').addEventListener('click', () => {
            music.play('cancel');
            this.showTitle();
        });
        $('open-record').addEventListener('click', () => {
            music.play('select');
            this.showRecord();
        });
        $('record-back').addEventListener('click', () => {
            music.play('cancel');
            this.showTitle();
        });
        $('record-body').addEventListener('click', event => this.onRecord(event.target));
        $('puzzle-list').addEventListener('click', event => {
            const row = event.target.closest('[data-puzzle]');
            if (!row || row.disabled || this.guarded(event)) return;
            music.play('select');
            this.puzzleReturn = null;
            this.startPuzzle(Number(row.dataset.puzzle));
        });
    }

    showRecord() {
        this.leaveGame();
        this.showScreen('record');
        this.renderRecord();
    }

    renderRecord() {
        const run = Factory.loadRun();
        $('record-body').innerHTML = recordHtml({ progress: loadProgress(), solved: loadSolved(), solved2: loadSolved2(), best: Factory.loadBest(), longest: Factory.loadLongest(), running: run && run.phase !== 'over' ? run.streak : 0, wins: loadWins(), bindTeams: loadWins(BIND_TEAMS_KEY), ruleWins: loadRuleWins(), bindWins: loadBindWins(), undo: this.undoable()?.gym, league: isLeagueOpen() ? loadLeagueBest() : null });
    }

    // 元に戻せるのは、入れた編成をそのまま持っている間だけ（直したあとに戻すと、直しが消える）
    undoable() {
        return this.teamUndo && this.sameTeam(this.teamUndo.applied) ? this.teamUndo : null;
    }

    // 記録の画面の押しもの：相手の紹介・問題へ進む。勝った編成を入れる・元に戻す
    onRecord(target) {
        const hit = target.closest('[data-gym], [data-puzzle], [data-use], [data-undo]');
        if (!hit || hit.disabled || performance.now() < this.recordGuard) return;
        const { gym, puzzle, use, kind } = hit.dataset;
        if (use) return this.askUseTeam(use, kind, () => { this.renderRecord(); $('record-body').scrollTop = 0; });
        music.play('select');
        if (gym) {
            this.foeReturn = 'record';
            this.showFoe(gym);
        } else if (puzzle) {
            this.puzzleReturn = 'record';
            this.startPuzzle(Number(puzzle));
        } else {
            this.undoTeam(() => this.renderRecord());
        }
    }

    // 相手の紹介の押しもの：勝った編成を入れる・元に戻す
    onFoe(target) {
        const hit = target.closest('[data-use], [data-undo]');
        if (!hit || performance.now() < this.recordGuard) return;
        const { use, kind } = hit.dataset;
        if (use) return this.askUseTeam(use, kind, () => this.renderFoe());
        music.play('select');
        this.undoTeam(() => this.renderFoe());
    }

    undoTeam(render) {
        if (!this.undoable()) return;
        const { applied, team } = this.teamUndo;
        this.teamUndo = null;
        this.keepTeam(this.teamStore.change(applied, team));
        this.recordGuard = performance.now() + GUARD_MS; // 下の行が上がってくるので、二度押しを受けない
        render();
        this.toast('元の編成に戻しました');
    }

    // kind：'bind' ならしばりで勝った編成、ほかはふつうに勝った編成
    askUseTeam(gym, kind, render) {
        const team = loadWins(kind === 'bind' ? BIND_TEAMS_KEY : undefined)[gym];
        if (!team) return render();
        music.play('select');
        if (this.sameTeam(team)) return this.toast('今の編成と同じです');
        this.confirmReplace(`${gymLabel(gym)}に${kind === 'bind' ? 'しばりで' : ''}勝った編成を使いますか？`, '使う', () => {
            // 続けて入れても、戻る先は最初の編成
            this.teamUndo = { gym, team: this.undoable()?.team ?? this.team, applied: team };
            this.keepTeam(this.teamStore.replace(team));
            render();
        });
    }

    // ---- 編成の控え ----

    openStash() {
        this.moving = null; // 控えと入れ替えると、選んだ番号が別のポケモンになる
        this.team = this.teamStore.read();
        this.renderTeam();
        const stash = loadStash();
        const names = (team) => team.map(t => SPECIES[t.id].short).join(' ');
        const button = (act, at, label) => `<button type="button" class="act" data-stash="${act}" data-at="${at}">${label}</button>`;
        this.openSheet({
            kind: 'stash',
            title: '編成の控え',
            html: `<p class="ucond">今の編成：${names(this.team)}</p>` + stash.map((team, i) => `<div class="stash-row"><p><b>控え${i + 1}</b>　${team ? names(team) : '空き'}</p>
                <div>${team ? button('swap', i, '今の編成と入れ替える') + button('over', i, '上書き') : button('put', i, '今の編成を入れる')}</div></div>`).join(''),
            items: [{ label: '閉じる', primary: true, run: () => this.closeSheet() }]
        });
        this.stashGuard = performance.now() + GUARD_MS; // 同じ所のボタンが替わるので、二度押しを受けない
        $('sheet-body').onclick = (event) => {
            const hit = event.target.closest('[data-stash]');
            if (!hit || performance.now() < this.stashGuard) return;
            this.useStash(hit.dataset.stash, Number(hit.dataset.at));
        };
    }

    // act：'put'（空きに入れる）・'over'（確かめて上書き）・'swap'（今の編成と入れ替える。どちらも残る）
    useStash(act, at) {
        const saved = loadStash()[at];
        this.team = this.teamStore.read();
        const mine = normalizeTeam(this.team, RULES_VERSION);
        if (!mine) return this.toast('編成が正しくありません');
        // 空きに見えていた枠に、ほかのタブが入れていたら、上書きしない
        if (act === 'put' && saved) {
            this.toast('ほかのタブで控えが入りました');
            return this.openStash();
        }
        const put = () => {
            if (!putStash(at, mine)) {
                this.toast('保存できませんでした');
                return false;
            }
            return true;
        };
        music.play('select');
        if (act === 'swap' && saved) {
            // teamUndo は消さない（入れ替え直して勝った編成に戻れば、また元の編成に戻せる）
            if (!this.swapStash(at)) return;
            this.renderTeam();
            this.toast('控えと入れ替えました');
            return this.openStash();
        }
        if (act === 'over' && saved) {
            const opened = performance.now();
            this.openSheet({
                kind: 'reset',
                title: `控え${at + 1}を上書きしますか？`,
                html: '<p class="ucond">控えの編成は消えて、今の編成が入ります。</p>',
                items: [
                    { label: '上書き', run: () => { if (performance.now() - opened >= GUARD_MS && put()) this.openStash(); } },
                    { label: 'やめる', primary: true, run: () => this.openStash() }
                ]
            });
            return;
        }
        if (!put()) return;
        this.openStash();
    }

    // 画面を離れた「詰め問題」から戻る先
    backFromPuzzle() {
        return this.puzzleReturn === 'record' ? this.showRecord() : this.showPuzzles();
    }

    sameTeam(team) {
        return JSON.stringify(normalizeTeam(this.team, RULES_VERSION)) === JSON.stringify(normalizeTeam(team, RULES_VERSION));
    }

    // 今の編成が消える操作は、確かめてから
    confirmReplace(title, label, run) {
        const opened = performance.now();
        this.openSheet({
            kind: 'reset',
            title,
            html: '<p class="ucond">今の編成（ポケモン・技・持ち物・戦術ルール）は消えます。</p>',
            items: [
                {
                    label,
                    run: () => {
                        if (performance.now() - opened < GUARD_MS) return; // 二度押しで素通りさせない
                        music.play('select');
                        this.closeSheet();
                        run();
                    }
                },
                { label: 'やめる', primary: true, run: () => this.closeSheet() }
            ]
        });
    }

    showPuzzles() {
        this.leaveGame();
        this.showScreen('puzzle');
        const solved = loadSolved();
        const solved2 = loadSolved2();
        $('puzzle-list').innerHTML = puzzleListHtml(solved, solved2);
        // まだ解いていない問題が見える位置で開く
        const next = PUZZLES.find(p => !solved.has(p.id) && isOpenPuzzle(p.id, solved))
            ?? PUZZLES2.find(p => !solved2.has(p.id) && isOpenPuzzle2(p.id, solved, solved2));
        if (next) $('puzzle-list').querySelector(`[data-puzzle="${next.id}"]`)?.scrollIntoView({ block: 'center' });
        this.guardUntil = performance.now() + GUARD_MS;
    }

    startPuzzle(id) {
        if (!puzzleById(id) || !canPlay(id)) return this.showPuzzles();
        this.beginGame(new PuzzleController(id, {
            onUpdate: () => this.update(),
            onError: (message) => {
                music.play('error');
                this.toast(message);
            }
        }));
    }

    // 1手戻す（count を省く）か、はじめから（count = 0）
    rewindPuzzle(count) {
        const controller = this.controller;
        if (!controller?.puzzle || !controller.moves) return;
        music.play('cancel');
        controller.rewind(count);
        this.beginGame(controller);
    }

    openPuzzleResult() {
        const v = this.view;
        const id = this.controller.puzzle;
        const solved = v.result.winner === 0;
        const next = solved ? puzzleById(id + 1) : null;
        const left = v.sides[1].units.filter(u => !u.fainted).length;
        const two = this.controller.def.turns === 2;
        const count = (two ? PUZZLES2 : PUZZLES).length;
        const last = !two && canPlay(PUZZLES2[0].id) ? '1手詰めはこれが最後です。一覧の下に2手詰めがあります。' : 'これが最後の問題です。';
        const done = next ? `${two ? '2手詰め' : ''}${count}問のうち、${puzzleNo(id)}問目を解きました。` : last;
        const failed = v.sides[0].units.every(u => u.fainted) ? '味方が全員たおれました。相手の動きを読んで、置き方を変えてみましょう。'
            : `相手が ${left} 体残りました。${two ? '相手の返しを読んで、1回目の動きを変えてみましょう。' : '順番や当てる相手を変えてみましょう。'}`;
        this.openSheet({
            kind: 'result',
            title: solved ? '解けた！' : 'あと少し',
            html: `<p class="sheet-text">${solved ? done : failed}</p>`,
            items: [
                ...(next ? [{ label: '次の問題', primary: true, run: () => this.startPuzzle(next.id) }] : []),
                ...(solved ? [] : [{ label: 'やり直す', primary: true, run: () => this.rewindPuzzle(0) }, { label: '1手戻す', run: () => this.rewindPuzzle() }]),
                { label: this.puzzleReturn === 'record' ? '記録へ' : '問題一覧', run: () => this.backFromPuzzle() },
                { label: '盤面を見る', run: () => this.closeSheet() }
            ]
        });
    }

    // ---- バトルファクトリー ----

    bindFactory() {
        $('open-factory').addEventListener('click', () => {
            music.play('select');
            this.showFactory();
        });
        $('factory-back').addEventListener('click', () => {
            music.play('cancel');
            this.showTitle();
        });
        $('factory-body').addEventListener('click', event => {
            const b = event.target.closest('button');
            if (!b || b.disabled || this.guarded(event) || this.staleRun()) return;
            const { pick, own, foe, pos } = b.dataset;
            if (pos !== undefined) {
                return this.tapBoard(Number(pos), $('factory-body'), (x, y) => {
                    const next = Factory.reorder(this.run, x, y);
                    if (!next) return;
                    this.keepRun(next);
                }, () => this.renderFactory(true));
            }
            music.play('select');
            if (pick !== undefined) {
                const i = Number(pick);
                if (this.picks.includes(i)) this.picks = this.picks.filter(x => x !== i);
                else if (this.picks.length < TEAM_SIZE) this.picks = [...this.picks, i];
                this.keepRun({ ...this.run, picks: this.picks }); // ほかのタブの分は、押した直後の staleRun で読み直してある
            } else if (own !== undefined) {
                // 自分の側を変えると、選べない相手の選びは外す
                this.trade = { own: this.trade.own === Number(own) ? null : Number(own), foe: null };
            } else {
                this.trade = { ...this.trade, foe: this.trade.foe === Number(foe) ? null : Number(foe) };
            }
            this.renderFactory(true);
        });
        $('factory-buttons').addEventListener('click', event => {
            const b = event.target.closest('[data-do]');
            if (!b || b.disabled || this.guarded(event) || this.staleRun()) return;
            music.play('select');
            this.factoryDo(b.dataset.do);
        });
    }

    keepRun(run) {
        this.run = run;
        Factory.saveRun(run);
        this.runSeen = JSON.stringify(Factory.loadRun());
    }

    // ほかのタブで挑戦が進んでいたら、古い画面の操作で上書きせずに読み直す
    staleRun() {
        if (JSON.stringify(Factory.loadRun()) === this.runSeen) return false;
        this.showFactory();
        this.toast('ほかのタブで進んだので、読み直しました');
        return true;
    }

    showFactory() {
        this.leaveGame();
        this.run = Factory.loadRun();
        this.runSeen = JSON.stringify(this.run);
        // 対戦の途中なら、そのまま続きの盤に戻る（選び直しや、やり直しはできない）
        if (this.run?.phase === 'battle') return this.startFactoryBattle({ ...this.run.battle });
        this.picks = this.run?.picks ?? []; // 借りる途中でホームに戻っても、続きから選ぶ
        this.trade = { own: null, foe: null };
        this.moving = null;
        this.showScreen('factory');
        this.renderFactory();
    }

    renderFactory(keepScroll = false) {
        const run = this.run;
        const best = Factory.loadBest();
        const button = (id, label, cls = 'primary', off = false) => `<button type="button" class="btn ${cls}" data-do="${id}"${off ? ' disabled' : ''}>${label}</button>`;
        let html;
        let buttons;
        if (!run) {
            html = introHtml(best);
            buttons = button('new', '挑戦する');
        } else if (run.phase === 'draft') {
            html = draftHtml(Factory.candidates(run.seed), this.picks);
            const rest = TEAM_SIZE - this.picks.length;
            buttons = button('draft', rest ? `あと${rest}匹選ぶ` : `この${TEAM_SIZE}匹を借りる`, 'primary', rest > 0);
        } else if (run.phase === 'ready') {
            html = readyHtml(run, best, this.moving);
            buttons = button('quit', 'やめる', 'secondary') + button('battle', '対戦する');
        } else if (run.phase === 'swap') {
            html = swapHtml(run, this.trade.own, this.trade.foe);
            const ready = this.trade.own !== null && this.trade.foe !== null;
            buttons = button('keep', '入れ替えない', 'secondary') + button('swap', '入れ替える', 'primary', !ready);
        } else {
            html = overHtml(run, best);
            buttons = button('new', 'もう一度挑む');
        }
        const body = $('factory-body');
        const top = body.scrollTop;
        body.innerHTML = html;
        body.scrollTop = keepScroll ? top : 0;
        $('factory-buttons').innerHTML = buttons;
        // 段階が変わった直後の、押し直しは受けない（同じ場所のボタンが続けて押されないように）
        if (!keepScroll) this.guardUntil = performance.now() + GUARD_MS;
    }

    factoryDo(action) {
        if (this.moving !== null) { // 対戦する・やめるを押したら、並べ替えの選びは外す
            this.moving = null;
            this.renderFactory(true);
        }
        if (action === 'battle') return this.startFactoryBattle(Factory.battleSetup(this.run, currentUser() || 'あなた'));
        if (action === 'quit') {
            this.openSheet({
                kind: 'confirm',
                title: '挑戦をやめる',
                html: `<p class="sheet-text">${this.run.streak} 連勝の記録を残して、この挑戦を終えます。</p>`,
                items: [
                    { label: 'やめる', primary: true, run: () => {
                        this.closeSheet();
                        if (this.staleRun()) return;
                        this.setRun({ ...this.run, phase: 'over' });
                        Factory.recordLongest(this.run, false);
                    } },
                    { label: '続ける', run: () => this.closeSheet() }
                ]
            });
            return;
        }
        // before：挑む前の最高記録（終わったときに、新記録かを伝える）
        const next = action === 'new' ? { ...Factory.newRun(createSeed()), before: Factory.loadBest() }
            : action === 'draft' ? Factory.draft(this.run, this.picks)
                : action === 'keep' ? Factory.swap(this.run)
                    : Factory.swap(this.run, this.trade.own, this.trade.foe);
        if (next) this.setRun(next);
    }

    setRun(run) {
        this.moving = null;
        this.picks = [];
        this.trade = { own: null, foe: null };
        this.keepRun(run);
        this.renderFactory();
    }

    // setup は、新しい対戦か、保存した記録。記録は挑戦の状態に残し、決着もそこで1回だけ進める
    startFactoryBattle(setup) {
        if (!setup) return;
        this.startWith({
            ...setup,
            discard: () => Factory.saveRun(null),
            store: (game) => {
                const next = Factory.settle(Factory.loadRun(), game.persist(), game.result);
                if (!next) return;
                Factory.saveRun(next);
                Factory.recordBest(next.streak);
                Factory.recordLongest(next, true);
            }
        });
    }

    // ---- ジムめぐり ----

    bindGym() {
        $('open-gym').addEventListener('click', () => {
            music.play('select');
            this.showGyms();
        });
        $('gym-back').addEventListener('click', () => {
            music.play('cancel');
            this.showTitle();
        });
        $('gym-list').addEventListener('click', event => {
            const row = event.target.closest('[data-gym]');
            if (!row || row.disabled) return;
            music.play('select');
            this.showFoe(row.dataset.gym);
        });
        $('foe-body').addEventListener('click', event => this.onFoe(event.target));
        $('foe-back').addEventListener('click', () => {
            music.play('cancel');
            if (this.foeReturn === 'record') this.showRecord();
            else this.showGyms();
        });
        $('foe-team').addEventListener('click', () => {
            music.play('select');
            this.teamReturn = 'foe';
            this.showTeam();
        });
        guardStart($('foe-start'), peekSavedGame, () => this.startGym(this.foeId));
    }

    // 対戦の画面から来ることもあるので、対戦は片づける
    leaveGame() {
        this.endReview();
        this.controller?.stop();
        this.controller = null;
        this.autoTimer?.();
        this.resultTimer?.();
        this.resultTimer = null;
        this.closeSheet();
    }

    showGyms() {
        this.foeReturn = null;
        this.leaveGame();
        this.showScreen('gym');
        $('gym-list').innerHTML = this.league.listHtml(listHtml(loadProgress(), loadRuleWins(), loadBindWins()));
    }

    showFoe(id) {
        if (!gymById(id) || !isOpen(id)) return this.showGyms();
        this.leaveGame();
        this.foeId = id;
        this.showScreen('foe');
        const g = gymById(id);
        $('foe-name').textContent = `${g.rank} ${g.name}`;
        this.renderFoe();
        $('foe-body').scrollTop = 0;
    }

    renderFoe() {
        const id = this.foeId;
        const teams = { win: loadWins()[id], bind: loadWins(BIND_TEAMS_KEY)[id] };
        $('foe-body').innerHTML = foeHtml(id, loadProgress(), loadRuleWins(), loadBindWins(), this.team, teams, !!this.undoable());
    }

    startGym(id) {
        const g = gymById(id);
        if (!g || !isOpen(id)) return this.showGyms();
        clearSavedGame();
        this.startWith({
            players: [{ name: currentUser() || 'あなた', isCPU: false }, { name: g.name, isCPU: true }],
            options: { seed: createSeed(), first: 0, level: g.level, rules: RULES_VERSION, map: g.map, gym: id },
            team: this.team,
            foeTeam: g.team
        });
    }

    // 結果の「もう一度」：終わった対局を始めたときの設定で始める（タイトルの選びは変えない）
    playAgain() {
        if (this.controller?.factory) return this.showFactory();
        // リーグ戦の続きは、リーグ戦の画面から選ぶ（普通の対戦を始めると、普通の対局の「続きから」が消える）
        if (this.controller?.league) return this.league.show();
        if (this.controller?.gym) {
            // 「続きから」で終えた対局は、タイトルの編成が変わっていることがあるので、対局の記録の編成で挑み直す
            // ただし、この結果から「この相手で試す」を開いて直したときは、直した編成で始める
            const edited = this.tried?.controller === this.controller && !this.sameTeam(this.tried.team);
            const mine = edited ? null : this.controller.game.commands.find(c => c.seat === this.controller.humanSeat && c.command.type === 'team')?.command.team;
            const chosen = this.team;
            this.team = (mine && normalizeTeam(mine, RULES_VERSION)) || chosen;
            try {
                return this.startGym(this.controller.gym);
            } finally {
                this.team = chosen;
            }
        }
        const used = loadStartSettings(START_KEY);
        if (!used) return this.start();
        const chosen = this.settings;
        const chosenTeam = this.team;
        this.team = normalizeTeam(used.team, RULES_VERSION) ?? chosenTeam;
        this.settings = { ...chosen, ...loadSettings(START_KEY), auto: chosen.auto };
        try {
            this.start();
        } finally {
            this.settings = chosen;
            this.team = chosenTeam;
        }
    }

    startWith(setup) {
        this.teamUndo = null; // 対戦を始めたら、入れた編成で確定
        let controller;
        try {
            controller = new LocalGameController(setup, {
                onUpdate: () => this.update(),
                onError: (message) => {
                    music.play('error');
                    this.toast(message);
                }
            });
        } catch (error) {
            console.error(error);
            // 壊れた記録は捨てる
            if (setup.discard) setup.discard();
            else clearSavedGame();
            this.toast('続きを読み込めませんでした');
            this.renderTitle();
            return;
        }
        this.beginGame(controller);
        controller.scheduleCpu();
    }

    // オンラインの編成フェーズで、自分の編成がまだ決まっていないとき
    inOnlineSetup() {
        const v = this.view;
        return !!this.controller?.isOnline && !!v && v.phase === 'setup' && !v.players[v.you]?.ready;
    }

    // オンラインで編成を決める間に、相手が部屋を出て対戦が終わったか
    opponentLeft() {
        const lobby = this.controller?.isOnline ? this.controller.net.lobby : null;
        return lobby?.status === 'ended' && !!lobby.forfeit && this.view?.phase === 'setup';
    }

    showOpponentLeft() {
        const left = this.opponentLeft();
        $('team-send').disabled = left;
        $('team-left').hidden = !left;
        if (this.view?.phase === 'setup') this.renderPanel();
    }

    // ローカル対戦とオンライン対戦で同じ：前の対戦の表示を消して、コントローラーのビューを描く
    beginGame(controller) {
        this.endReview();
        if (this.controller !== controller) this.controller?.stop();
        this.resultTimer?.();
        this.resultTimer = null;
        this.resultShown = false;
        this.teamSent = false;
        this.teamSetupOpened = false;
        this.hint = null;
        this.sel = null;
        this.inspect = null;
        this.land = null;
        this.autoOnce = false;
        this.closeSheet();
        this.controller = controller;
        this.showScreen('game');
        $('board').innerHTML = '';
        this.view = null;
        this.update();
    }

    // ---- 編成 ----

    bindTeam() {
        $('team-back').addEventListener('click', () => {
            music.play('cancel');
            // オンラインの編成フェーズでは対戦を抜けず、対戦画面に戻る
            if (this.inOnlineSetup()) this.showScreen('game');
            else if (this.teamReturn === 'foe') this.showFoe(this.foeId);
            else if (this.teamReturn === 'league') this.league.show();
            else this.showTitle();
        });
        $('team-send').addEventListener('click', () => this.sendTeam());
        $('team-reset').addEventListener('click', () => this.askReset());
        $('team-stash').addEventListener('click', () => {
            music.play('select');
            this.openStash();
        });
        $('team-board').addEventListener('click', event => {
            const cell = event.target.closest('[data-pos]');
            if (!cell) return;
            this.tapBoard(Number(cell.dataset.pos), $('team-board'), (a, b) => {
                this.keepTeam(this.teamStore.change(this.team, swapOrder(this.team, a, b)));
            }, () => this.renderTeam());
        });
        $('slots').addEventListener('click', event => {
            const slot = event.target.closest('[data-slot]');
            if (!slot) return;
            music.play('select');
            this.openSlot(Number(slot.dataset.slot));
        });
    }

    // 盤のコマ：1匹目を選び、2匹目で入れ替える。同じコマなら、やめる（編成の画面と、ファクトリーで使う）
    // box：盤が入っている要素。swap(a, b) で並びを替えて保存し、render で描き直す
    tapBoard(pos, box, swap, render) {
        const now = performance.now();
        if (pos === this.movedAt.pos && now < this.movedAt.until) return;
        this.movedAt = { pos, until: now + GUARD_MS };
        const from = this.moving;
        if (from === null) {
            music.play('select');
            this.moving = pos;
        } else {
            this.moving = null;
            music.play(from === pos ? 'cancel' : 'select');
            if (from !== pos) swap(from, pos);
        }
        render();
        box.querySelector(`[data-pos="${pos}"]`)?.focus?.(); // 作り直しても、キーボードの位置を残す
    }

    // 「最初の編成」：今の編成が消えるので、確かめてから戻す
    askReset() {
        this.moving = null;
        const first = defaultTeam();
        if (this.sameTeam(first)) {
            music.play('select');
            this.toast('今は最初の編成です');
            return;
        }
        music.play('select');
        this.confirmReplace('最初の編成に戻しますか？', '戻す', () => {
            this.keepTeam(this.teamStore.replace(defaultTeam()));
            this.renderTeam();
        });
    }

    showTeam() {
        this.showScreen('team');
        // オンラインの編成フェーズだけ、「この編成で対戦」を出す
        $('team-send').hidden = !this.inOnlineSetup();
        $('team-trial').hidden = this.inOnlineSetup();
        this.moving = null;
        this.renderTeam();
    }

    // ---- 編成を試す ----

    bindTrial() {
        $('foe-trial').addEventListener('click', () => {
            music.play('select');
            this.openTrial('foe', this.foeId);
        });
        $('team-trial').addEventListener('click', () => {
            music.play('select');
            // 相手の紹介から編成を開いたときは、そのジムを相手に試す
            this.openTrial(null, this.teamReturn === 'foe' ? this.foeId : null);
        });
        $('trial-back').addEventListener('click', () => {
            music.play('cancel');
            this.closeTrial();
        });
        $('trial-setup').addEventListener('click', event => {
            const button = event.target.closest('[data-control]');
            if (!button || button.disabled) return;
            music.play('select');
            this.showTrial(button.dataset.control);
        });
        $('trial-run').addEventListener('click', event => {
            if (this.guarded(event)) return;
            music.play('select');
            if (this.trial?.stop) this.stopTrial();
            else this.runTrial();
        });
        $('trial-compare').addEventListener('click', event => {
            const button = event.target.closest('[data-compare]');
            if (!button || button.disabled || this.guarded(event)) return;
            music.play('select');
            if (this.compare?.stop) this.stopCompare();
            else this.runCompare();
        });
        $('trial-order').addEventListener('click', event => {
            const button = event.target.closest('[data-order], [data-swapin]');
            if (!button || button.disabled || this.guarded(event)) return;
            const { order, swapin } = button.dataset;
            const act = order ?? swapin;
            music.play(act === 'stop' || act === 'undo' ? 'cancel' : 'select');
            if (order) {
                if (act === 'run') this.runOrder();
                else if (act === 'stop') this.stopSearch('order', '並び順を探すのを止めました');
                else this.applyOrder(act === 'apply');
            } else if (act === 'run') this.runSwapin();
            else if (act === 'stop') this.stopSearch('swapin', '入れ替えを探すのを止めました');
            else this.applySwapin(act === 'apply');
        });
        $('trial-result').addEventListener('click', event => {
            const button = event.target.closest('[data-swap]');
            if (!button || button.disabled || this.guarded(event)) return;
            this.swapCompared(Number(button.dataset.swap));
        });
        $('trial-advice').addEventListener('click', event => {
            const button = event.target.closest('[data-advice]');
            if (!button || button.disabled || this.guarded(event)) return;
            const act = button.dataset.advice;
            music.play(act === 'stop' || act === 'undo' ? 'cancel' : 'select');
            if (act === 'run') this.runAdvice();
            else if (act === 'stop') this.showAdvice(null);
            else this.applyAdvice(act === 'apply');
        });
    }

    // 相手（gym がなければ CPU）と戻り先を決めて、試す画面を開く
    openTrial(back, gym) {
        this.trialReturn = back;
        this.trialGym = gym;
        // 結果の画面から試す間に編成を直したら、「もう一度」は直した編成で始める
        if (back === 'result' && this.tried?.controller !== this.controller) this.tried = { controller: this.controller, team: structuredClone(this.team) };
        this.showTrial();
    }

    closeTrial() {
        if (this.trialReturn === 'foe') return this.showFoe(this.trialGym);
        if (this.trialReturn === 'result') {
            this.showScreen('game');
            this.render();
            return this.openResult();
        }
        this.showTeam();
    }

    // ルールのヒント。state を省くと、探す前の表示
    showAdvice(state) {
        this.advice?.stop?.();
        this.advice = state;
        this.renderTrial();
    }

    runAdvice() {
        const setup = { team: structuredClone(this.team), level: this.settings.level, gym: this.trialGym };
        const advice = { ...setup, running: true, stop: null };
        this.guardUntil = performance.now() + GUARD_MS; // 同じ所のボタンが替わるので、二度押しで次のボタンを押さない
        this.showAdvice(advice);
        advice.stop = startAdvice(setup, {
            onProgress: ({ done, total }) => {
                if (this.advice !== advice) return;
                // ボタンごと作り直すと、押している間に消えて「やめる」が効かないので、文字と棒だけを替える
                Object.assign(advice, { done, total });
                const box = $('trial-advice');
                box.querySelector('[role="status"]').textContent = searchText(advice);
                box.querySelector('progress').value = done / total;
            },
            onDone: (result) => {
                if (this.advice !== advice) return;
                Object.assign(advice, { running: false, stop: null, result });
                this.guardUntil = performance.now() + GUARD_MS;
                this.renderTrial();
            },
            onError: () => {
                if (this.advice !== advice) return;
                this.showAdvice(null);
                this.toast('ヒントを探せませんでした');
            }
        });
        this.renderTrial();
    }

    // 勧められたルールを入れる（apply が false なら、入れる前に戻す）。前に試した結果は、今の編成のものではないので消す
    applyAdvice(apply) {
        const { team, result } = this.advice;
        const after = applyChange(team, result.change);
        const kept = this.teamStore.change(apply ? team : after, structuredClone(apply ? after : team));
        this.keepTeam(kept);
        this.advice.applied = apply;
        this.advice.saved = kept.ok;
        this.guardUntil = performance.now() + GUARD_MS;
        this.clearResults();
        this.renderTrial();
    }

    clearResults() {
        this.order?.stop?.();
        this.order = null;
        this.swapin?.stop?.();
        this.swapin = null;
        this.trial?.stop?.();
        this.trial = null;
        this.compare?.stop?.();
        this.compare = null;
        $('trial-progress').textContent = '';
        $('trial-bar').hidden = true;
        $('trial-result').innerHTML = '';
    }

    renderAdvice() {
        const box = $('trial-advice');
        box.hidden = this.trialControl !== 'tactics';
        box.classList.toggle('after-result', !!(this.compare || this.trial)); // 試した勝率と比べた結果の行が、ヒントの下に隠れないように
        box.innerHTML = adviceHtml(this.advice ?? { level: this.settings.level, gym: this.trialGym }, !!(this.trial?.stop || this.compare?.stop || this.order?.stop || this.swapin?.stop));
    }

    showTrial(control = this.trialControl ?? 'tactics') {
        this.showScreen('trial');
        this.endTrial();
        this.trialControl = control;
        this.showAdvice(null);
        $('trial-progress').textContent = '';
        $('trial-bar').hidden = true;
        $('trial-result').innerHTML = '';
    }

    renderTrial() {
        const running = !!this.trial?.stop;
        $('trial-setup').innerHTML = trialSetupHtml({ control: this.trialControl, level: this.settings.level, gym: this.trialGym, running });
        // 試したあとは、続きの試合を足せる（多いほど、勝率のぶれが小さくなる）
        $('trial-run').textContent = running ? '止める' : this.trial?.stats.games ? `あと${trialGames(this.trialControl, this.settings.level, this.trialGym)}試合試す` : '試す';
        $('trial-run').disabled = !!(this.advice?.running || this.compare?.stop || this.order?.stop || this.swapin?.stop);
        this.renderCompare();
        this.renderOrder();
        this.renderAdvice();
    }

    // ジムの相手を試すとき、中身の違う控えがあれば、まとめて比べるボタンを出す
    renderCompare() {
        const box = $('trial-compare');
        if (this.compare?.stop) {
            box.innerHTML = '<button type="button" class="act" data-compare>比べるのを止める</button>';
            return;
        }
        const count = this.trialGym && !this.trial?.stop && !this.order?.stop && !this.swapin?.stop ? compareEntries(this.team, loadStash(), this.trialControl).length : 0;
        box.innerHTML = count < 2 ? '' : `<button type="button" class="act" data-compare${this.advice?.running ? ' disabled' : ''}>控えもまとめて比べる（${count}編成・各${compareGames(count, this.trialControl, this.settings.level, this.trialGym)}試合）</button>`;
    }

    // ジムの相手を戦術ルールで試すとき、並び順を探すボタンと結果を出す（「つよい」は時間がかかるので出さない）
    // 1匹の入れ替えは、並び順を探した続きとして出す（勧めがなかったか、並びを入れたあと）
    renderOrder() {
        const show = this.trialGym && this.trialControl === 'tactics' && !this.trial?.stop && !this.compare?.stop;
        const { order, swapin } = this;
        const busy = !!this.advice?.running;
        let html = '';
        if (show) {
            html = orderHtml(order ?? { team: this.team, running: false }, busy || !!swapin?.running);
            const next = order?.result && (!order.result.better || order.applied) && needsSwap(order.result);
            const spot = swapin?.applied ? swapin.kept : keepSpot(this.team);
            if (swapin || next) html += swapinHtml({ ...(swapin ?? { team: this.team, running: false }), spot }, busy || !!order?.running);
        }
        $('trial-order').innerHTML = html;
    }

    runOrder() {
        if (!this.swapin?.applied) this.swapin = null; // 入れ替えを入れたあとは、元に戻せるように残す
        this.runSearch('order', '並び順を試しています…', '並び順を試せませんでした');
    }

    runSwapin() {
        this.runSearch('swapin', '1匹の入れ替えを試しています…', '入れ替えを試せませんでした');
    }

    // key：'order'（並び順）か 'swapin'（1匹の入れ替え）。裏で探して、this[key] に結果を置く
    runSearch(key, label, failed) {
        const search = { team: structuredClone(this.team), running: true, stop: null };
        this[key]?.stop?.();
        this[key] = search;
        this.guardUntil = performance.now() + GUARD_MS; // 同じ所のボタンが「止める」に替わるので、二度押しで止めない
        $('trial-progress').textContent = label;
        $('trial-bar').value = 0;
        $('trial-bar').hidden = false;
        const finish = () => {
            $('trial-progress').textContent = '';
            $('trial-bar').hidden = true;
        };
        search.stop = startTrial({ [key]: true, team: search.team, control: this.trialControl, gym: this.trialGym }, {
            onProgress: ({ done, total }) => {
                // ボタンを作り直すと押している間に消えるので、棒だけを替える
                if (this[key] === search) $('trial-bar').value = done / total;
            },
            onDone: (result) => {
                if (this[key] !== search) return;
                Object.assign(search, { running: false, stop: null, result });
                this.guardUntil = performance.now() + GUARD_MS;
                finish();
                this.renderTrial();
            },
            onError: () => {
                if (this[key] !== search) return;
                this[key] = null;
                finish();
                this.renderTrial();
                this.toast(failed);
            }
        });
        this.renderTrial();
    }

    stopSearch(key, text) {
        this[key]?.stop?.();
        this[key] = null;
        $('trial-progress').textContent = text;
        $('trial-bar').hidden = true;
        this.renderTrial();
    }

    // 勧められた並びを入れる（apply が false なら、探し始めたときの並びに戻す）。ほかの結果は前の並びのものなので消す
    applyOrder(apply) {
        const order = this.order;
        if (!order?.result?.better) return;
        const after = order.result.order.map(i => order.team[i]);
        this.keepTeam(this.teamStore.change(apply ? order.team : after, structuredClone(apply ? after : order.team)));
        order.applied = apply;
        this.keepAfterChange({ order, swapin: this.swapin?.applied ? this.swapin : null });
    }

    // 勧められた1匹の入れ替えを入れる（apply が false なら、探し始めたときの編成に戻す）
    applySwapin(apply) {
        const swapin = this.swapin;
        if (!swapin?.result?.better) return;
        if (apply) {
            // 外れる1匹の技や戦術ルールが消えないように、入れる前の編成を空いている控えに残す
            const spot = keepSpot(this.team);
            swapin.kept = spot && (spot.had || putStash(spot.at, normalizeTeam(this.team, RULES_VERSION))) ? spot : null;
        } else {
            const spot = keepSpot(swapin.team);
            if (swapin.kept && !swapin.kept.had && spot?.had && spot.at === swapin.kept.at) putStash(spot.at, null); // 戻したら、残した分を空きに返す
            swapin.kept = null;
        }
        const after = swapin.result.swap.team;
        this.keepTeam(this.teamStore.change(apply ? swapin.team : after, structuredClone(apply ? after : swapin.team)));
        swapin.applied = apply;
        this.keepAfterChange({ swapin });
    }

    // 編成を替えたあと：keep に渡したもののほかの結果を消す
    keepAfterChange({ order = null, swapin = null }) {
        this.guardUntil = performance.now() + GUARD_MS;
        this.order = null;      // clearResults で消さない
        this.swapin = null;
        this.clearResults();
        this.order = order;
        this.swapin = swapin;
        this.showAdvice(null);
    }

    showCompare() {
        const { compare } = this;
        $('trial-result').innerHTML = compareRowsHtml({ ...compare, gym: this.trialGym, running: !!compare.stop });
    }

    // 結果は履歴（前の結果との比べ）に残さない
    runCompare() {
        const entries = compareEntries(structuredClone(this.team), loadStash(), this.trialControl);
        if (entries.length < 2) return this.renderTrial();
        this.clearResults();
        const games = compareGames(entries.length, this.trialControl, this.settings.level, this.trialGym);
        const compare = { entries, rows: entries.map(() => emptyStats(games)), done: false, stop: null };
        this.compare = compare;
        this.guardUntil = performance.now() + GUARD_MS; // 同じボタンが「止める」に替わるので、二度押しで止めない
        const progress = () => {
            $('trial-progress').textContent = `${compare.rows[0].games}/${games}試合ずつ`;
            $('trial-bar').value = compare.rows[0].games / games;
            this.showCompare();
        };
        $('trial-bar').hidden = false;
        progress();
        compare.stop = startTrial({ teams: entries.map(e => e.team), control: this.trialControl, level: this.settings.level, gym: this.trialGym, games }, {
            onProgress: (rows) => {
                if (this.compare !== compare) return;
                compare.rows = rows;
                progress();
            },
            onDone: (rows) => {
                if (this.compare !== compare) return;
                Object.assign(compare, { rows, done: true, stop: null });
                this.guardUntil = performance.now() + GUARD_MS;
                progress();
                this.renderTrial();
            },
            onError: () => {
                if (this.compare !== compare) return;
                this.clearResults();
                this.renderTrial();
                this.toast('試せませんでした');
            }
        });
        this.showCompare();
        this.renderTrial();
    }

    stopCompare() {
        const { compare } = this;
        compare.stop();
        compare.stop = null;
        this.showCompare();
        this.renderTrial();
        $('trial-progress').textContent = `${compare.rows[0].games}試合ずつで止めました`;
    }

    // 比べた結果の行から、控えと今の編成を入れ替える。行の名前も入れ替えるので、もう一度で戻せる
    swapCompared(at) {
        const { compare } = this;
        if (!compare || compare.stop || !this.swapStash(at)) return;
        music.play('select');
        const now = compare.entries.find(e => e.at === null);
        const other = compare.entries.find(e => e.at === at);
        // 探した並びは、入れ替える前の編成のもの。探している途中なら止める
        if (this.order?.stop || this.swapin?.stop) $('trial-progress').textContent = '';
        this.order?.stop?.();
        this.order = null;
        this.swapin?.stop?.();
        this.swapin = null;
        $('trial-bar').hidden = true;
        if (now) now.at = at;
        if (other) other.at = null;
        compare.swapped = at;
        this.guardUntil = performance.now() + GUARD_MS;
        this.showAdvice(null); // 探したヒントは、入れ替える前の編成のもの
        this.showCompare();
    }

    // 枠 at の控えと、今の編成を入れ替える。できたら true
    swapStash(at) {
        const saved = loadStash()[at];
        const mine = normalizeTeam(this.team, RULES_VERSION);
        if (!saved || !mine || !putStash(at, mine)) {
            this.toast('入れ替えられませんでした');
            return false;
        }
        this.keepTeam(this.teamStore.replace(saved));
        return true;
    }

    runTrial() {
        this.compare?.stop?.();
        this.compare = null;
        const setup = { team: structuredClone(this.team), control: this.trialControl, level: this.settings.level, gym: this.trialGym };
        setup.games = trialGames(setup.control, setup.level, setup.gym);
        setup.base = this.trial?.stats.games ? this.trial.stats : null;
        const trial = { setup, stats: setup.base ? { ...setup.base, total: setup.base.games + setup.games } : emptyStats(setup.games), previous: previousRecord(loadHistory(), setup), stop: null };
        this.trial?.stop?.();
        this.trial = trial;
        this.guardUntil = performance.now() + GUARD_MS; // 同じボタンが「止める」に替わるので、二度押しで止めない
        const show = () => {
            const { stats } = trial;
            $('trial-progress').textContent = `${stats.games}/${stats.total}試合`;
            $('trial-bar').value = stats.games / stats.total;
            $('trial-result').innerHTML = trialResultHtml(stats, { ...setup, previous: trial.previous });
        };
        $('trial-bar').hidden = false;
        show();
        trial.stop = startTrial(setup, {
            onProgress: (stats) => {
                if (this.trial !== trial) return;
                trial.stats = stats;
                show();
            },
            onDone: (stats) => {
                if (this.trial !== trial) return;
                trial.stats = stats;
                trial.stop = null;
                recordTrial(setup, stats);
                this.guardUntil = performance.now() + GUARD_MS; // 「止める」を押すつもりで、続きを始めない
                show();
                this.renderTrial();
            },
            onError: () => {
                if (this.trial !== trial) return;
                this.endTrial();
                this.renderTrial();
                this.toast('試せませんでした');
            }
        });
        this.renderTrial();
    }

    // 途中で止める。そこまでの結果は見たままで、続きから足せる（端末に残すのは最後まで試した分だけ）
    stopTrial() {
        const { stats } = this.trial;
        this.trial.stop();
        this.trial.stop = null;
        this.renderTrial();
        $('trial-progress').textContent = `${stats.games}/${stats.total}試合で止めました`;
    }

    endTrial() {
        this.order?.stop?.();
        this.order = null;
        this.swapin?.stop?.();
        this.swapin = null;
        this.compare?.stop?.();
        this.compare = null;
        this.trial?.stop?.();
        this.trial = null;
        this.advice?.stop?.();
        this.advice = null;
    }

    // オンラインの編成フェーズ：編成画面で決めた編成を送る（保存した編成の自動送信はしない）
    sendTeam() {
        const team = normalizeTeam(this.team, RULES_VERSION);
        if (!team) {
            music.play('error');
            this.toast('編成が正しくありません');
            return;
        }
        this.team = team; // 保存は、直したときに済んでいる
        if (!this.send({ type: 'team', team: this.teamFor(team) })) return;
        this.teamSent = true;
        this.showScreen('game');
    }

    // 前の版の対戦（前の版で作った部屋）には、その版の形にして送る
    teamFor(team) {
        return this.view && verOf(this.view) < RULES_VERSION ? downgradeTeam(team, verOf(this.view)) : team;
    }

    renderTeam() {
        $('team-send').disabled = this.opponentLeft();
        $('team-left').hidden = !this.opponentLeft();
        $('team-board-note').textContent = boardNote(this.team, this.moving);
        $('team-board').innerHTML = boardHtml(this.team, this.moving);
        // 相手の紹介から開いたときは、その相手のしばりと、守れていない所を出す
        const gym = this.teamReturn === 'foe' && !this.inOnlineSetup() ? this.foeId : null;
        const broken = gym ? brokenBind(gym, this.team) : [];
        const note = $('team-bind');
        note.hidden = !gym;
        note.textContent = gym ? `${gymLabel(gym)}のしばり：${BINDS[gym].text}（${broken.length ? `守れていない ${broken.length}匹` : '守れています'}）` : '';
        $('slots').innerHTML = this.team.map((t, i) => {
            const why = broken.find(b => b.slot === i)?.why;
            const sp = SPECIES[t.id];
            const st = statsOf(t.id);
            return `<button type="button" class="slot" data-slot="${i}">${avatar(t.id)}
                <span class="slot-main"><span class="slot-name">${sp.name} ${typeChips(sp.types)}</span>
                <span class="slot-sub">HP${st.hp} 攻${st.atk} 防${st.def} 特攻${st.spa} 特防${st.spd} 速${st.spe}・移動${movOf({ mov: moveRangeOf(t.id), stages: { spe: 0 }, ability: ABILITY_OF[t.id], item: t.item })}</span>
                <span class="slot-sub">${t.moves.map(m => MOVES[m].name).join('・')}</span>
                <span class="slot-sub">特性 ${ABILITIES[ABILITY_OF[t.id]].name}・持ち物 ${t.item ? ITEMS[t.item].name : 'なし'}</span>
                <span class="slot-sub rules">${escapeHtml(rulesText(t.rules))}</span>${why ? `<span class="slot-sub bind-broken">しばり外：${[...new Set(why)].join('・')}</span>` : ''}</span></button>`;
        }).join('');
    }

    openSlot(slot) {
        if (this.moving !== null) {
            this.moving = null;
            this.renderTeam();
        }
        const t = this.team[slot];
        this.edit = { slot, id: t.id, moves: [...t.moves], rules: t.rules.map(r => ({ ...r })), item: t.item ?? null };
        this.slotGuard = performance.now() + GUARD_MS; // 押した所に技や持ち物が出るので、二度押しを受けない
        this.renderSlot();
    }

    renderSlot() {
        const e = this.edit;
        const used = new Set(this.team.filter((_, i) => i !== e.slot).map(t => t.id));
        const sp = SPECIES[e.id];
        const species = SPECIES_IDS.map(id => `<button type="button" class="pick${id === e.id ? ' on' : ''}" data-species="${id}" ${used.has(id) ? 'disabled' : ''}>${avatar(id, 'small')}<span>${SPECIES[id].name}</span></button>`).join('');
        const moves = poolOf(e.id, RULES_VERSION).map(m => `<button type="button" class="move-pick${e.moves.includes(m) ? ' on' : ''}" data-move="${m}">${moveLine(m, { ability: ABILITY_OF[e.id] })}</button>`).join('');
        // 持ち物は、ほかのポケモンが持っているものは選べない
        const taken = new Set(this.team.filter((_, i) => i !== e.slot).map(t => t.item));
        const items = [[null, { name: 'なし', text: '何も持たない' }], ...Object.entries(ITEMS)].map(([id, item]) => {
            const busy = id !== null && taken.has(id);
            return `<button type="button" class="move-pick${e.item === id ? ' on' : ''}" data-item="${id ?? ''}"${busy ? ' disabled' : ''}><b>${item.name}</b><small>${busy ? 'ほかのポケモンが持っている' : item.text}</small></button>`;
        }).join('');
        const ability = ABILITIES[ABILITY_OF[e.id]];
        const select = (name, map, value, i, none) => `<select data-rule="${i}" data-field="${name}" aria-label="ルール${i + 1}の${name === 'cond' ? '条件' : '行動'}">${none ? '<option value="">（なし）</option>' : ''}${Object.entries(map).map(([k, v]) => `<option value="${k}"${k === value ? ' selected' : ''}>${v}</option>`).join('')}</select>`;
        const dead = deadRules(e.rules);
        const rules = Array.from({ length: MAX_RULES }, (_, i) => {
            const r = e.rules[i];
            return `<div class="rule-row"><span class="rule-no">${'①②③'[i]}</span>${select('cond', CONDITIONS2, r?.cond ?? '', i, true)}${r ? select('act', ACTIONS5, r.act, i, false) : '<span class="rule-off">—</span>'}</div>${dead[i] ? '<p class="ucond">上の行で必ず決まるので、この行は働きません</p>' : ''}`;
        }).join('');
        this.openSheet({
            kind: 'slot',
            title: `${slot1(e.slot)}：${sp.name}`,
            html: `<details class="species-fold"><summary>ポケモンを入れ替える（${SPECIES_IDS.length}種）</summary><div class="species">${species}</div></details>
                <p class="ucond">特性 ${ability.name}：${ability.text}</p>
                <h3>技（${MOVE_SLOTS2}つ。外してから選ぶ）</h3><div class="moves">${moves}</div>
                <h3>持ち物</h3><div class="moves">${items}</div>
                <h3>戦術ルール（上から順に評価）</h3><div class="rules">${rules}</div>
                <p class="ucond">「${ACTIONS5.ko}」「${ACTIONS5.weakness}」は、狙える敵がいなければ次の行に進みます。条件の「たおせる」は当たれば必ず、行動の「たおせる」は見込みの真ん中で判断します。</p>`,
            items: [
                { label: '決定', primary: true, run: () => this.commitSlot() },
                { label: 'やめる', run: () => this.closeSheet() }
            ]
        });
        const body = $('sheet-body');
        body.onclick = (event) => {
            if (event.detail > 0 && performance.now() < (this.slotGuard ?? 0)) return;
            const sb = event.target.closest('[data-species]');
            const mb = event.target.closest('[data-move]');
            const ib = event.target.closest('[data-item]');
            if (ib && !ib.disabled) {
                music.play('select');
                e.item = ib.dataset.item || null;
                this.renderSlot();
            } else if (sb && !sb.disabled) {
                music.play('select');
                e.id = sb.dataset.species;
                e.moves = [...SPECIES[e.id].set];
                this.renderSlot();
            } else if (mb) {
                music.play('select');
                const m = mb.dataset.move;
                if (e.moves.includes(m)) e.moves = e.moves.filter(x => x !== m);
                else e.moves = [...e.moves, m].slice(-MOVE_SLOTS2);
                this.renderSlot();
            }
        };
        body.onchange = (event) => {
            const s = event.target.closest('select[data-rule]');
            if (!s) return;
            const i = Number(s.dataset.rule);
            if (s.dataset.field === 'cond') {
                if (!s.value) e.rules.splice(i, 1); // 外すのは選んだ行だけ。下の行は上に詰める
                else if (e.rules[i]) e.rules[i].cond = s.value;
                else e.rules.push({ cond: s.value, act: 'nearest' });
            } else {
                e.rules[i].act = s.value;
            }
            this.renderSlot();
        };
    }

    commitSlot() {
        const e = this.edit;
        if (e.moves.length !== MOVE_SLOTS2) {
            music.play('error');
            this.toast(`技を${MOVE_SLOTS2}つ選んでください`);
            return;
        }
        const team = this.team.map((t, i) => (i === e.slot ? { id: e.id, moves: [...e.moves], rules: e.rules.map(r => ({ ...r })), item: e.item } : t));
        const ok = normalizeTeam(team, RULES_VERSION);
        if (!ok) {
            music.play('error');
            this.toast('編成が正しくありません');
            return;
        }
        music.play('place');
        this.keepTeam(this.teamStore.change(this.team, ok));
        this.closeSheet();
        this.renderTeam();
    }

    // ---- 対戦 ----

    bindGame() {
        // オンライン対戦は、確かめてから部屋を出る（自分で出たら負け）
        $('home').addEventListener('click', () => (this.controller?.isOnline ? this.online.confirmLeave() : this.showTitle()));
        $('open-help-game').addEventListener('click', () => this.openHelp());
        $('open-log').addEventListener('click', () => this.openLog());
        $('hint').addEventListener('click', () => this.showHint());
        $('auto').addEventListener('click', () => {
            this.settings.auto = !this.settings.auto;
            saveSettings(this.settings);
            music.play('select');
            this.sel = null;
            this.render();
            this.scheduleAuto(); // 自分の番の途中で入れたら、そのまま動かし始める
            this.toast(this.settings.auto ? 'AUTO：自分のフェイズを戦術ルールで戦います' : 'AUTO を切りました');
        });
        $('board').addEventListener('click', event => {
            const el = event.target.closest('[data-cx]');
            this.pointerClick = event.detail > 0;
            if (el) this.tapCell(Number(el.dataset.cx), Number(el.dataset.cy));
        });
        $('actions').addEventListener('click', event => {
            const b = event.target.closest('[data-act]');
            if (b && !b.disabled && !this.guarded(event)) this.doAct(b.dataset.act, b.dataset);
        });
        $('overlay').addEventListener('click', event => {
            if (event.target === $('overlay') && !['result', 'slot', 'review'].includes(this.sheetKind)) this.closeSheet();
        });
        $('sheet-buttons').addEventListener('click', event => {
            const item = event.target.closest('[data-i]');
            if (item && this.sheetHandlers) this.sheetHandlers[Number(item.dataset.i)]?.();
        });
    }

    // detail が 0 の click（キーボード）は通す
    guarded(event) {
        return event.detail > 0 && performance.now() < (this.guardUntil ?? 0);
    }

    // 詰め問題では、戦術ルールの自動戦闘を使わない
    get autoOn() {
        return this.settings.auto && !this.controller?.puzzle;
    }

    get you() {
        return this.view?.you ?? 0;
    }

    isMyTurn() {
        const v = this.view;
        if (this.review?.at !== undefined) return false; // ふり返りで盤を見ている間は、操作を受けない
        return !!v && !v.result && v.phase === 'battle' && v.current === v.you && !!this.controller?.canControl(v.you);
    }

    // 盤の上下を返すか（自分の軍を下に描く）
    flip() {
        return this.view?.you === 1;
    }

    screenPos(x, y) {
        return this.flip() ? { x: W - 1 - x, y: H - 1 - y } : { x, y };
    }

    send(command) {
        const ok = this.controller?.send(this.you, command) ?? false;
        // オンラインは、この時点のビューがまだ前のもの。行動の音は、届いたときに鳴らす（playUpdateSound）
        if (ok && command.type === 'team') music.play('select');
        else if (ok && !this.controller.isOnline) this.playActionSound(this.controller.getView());
        return ok;
    }

    // 自分の行動の音。相手をたおしたら、別の音
    playActionSound(v) {
        if (!v.result) music.play(v.events.some(e => e.type === 'attack' && e.fainted) ? 'capture' : 'place');
    }

    update() {
        if (!this.controller) return;
        const v = this.controller.getView();
        if (!v) return;
        const prev = this.view;
        this.view = v;
        if (prev && (prev.logTotal !== v.logTotal || prev.current !== v.current)) {
            this.autoFails = 0;
            this.sel = null;
            this.hint = null;
            this.land = null;
        }
        if (prev && prev.current !== v.current) {
            this.autoOnce = false;
            // 見ていた欄が残ると、相手の攻撃のまとめが出ないので閉じる
            this.inspect = null;
            this.land = null;
        }
        // オンライン：編成の段階では、保存した編成をそのまま送らず、編成画面を開いて「決定」で送る
        // ローカル：CPU相手はすぐ始めるため、保存した編成をそのまま送る
        if (v.phase === 'setup' && v.you !== null && !v.players[v.you].ready && !this.teamSent && this.controller.canControl(v.you)) {
            if (this.controller.isOnline) {
                if (!this.teamSetupOpened) {
                    this.teamSetupOpened = true;
                    this.showTeam();
                }
            } else {
                this.teamSent = true;
                this.send({ type: 'team', team: this.teamFor(this.team) });
            }
        }
        this.render();
        if (prev && prev.logTotal !== v.logTotal) this.showEvents(v);
        this.playUpdateSound(prev);
        if (v.result && !this.resultShown) {
            this.resultShown = true;
            // ローカル対戦の結果を、ログインしている人の記録に送る（オンライン対戦はサーバーが記録する）
            const outcome = v.result.winner === null ? 'draw' : v.result.winner === v.you ? 'win' : 'loss';
            if (this.controller.puzzle) {
                if (v.result.winner === v.you) recordSolved(this.controller.puzzle);
            } else if (!this.controller.isOnline && !this.controller.league) recordResult({ game: GAME, id: `${GAME}-${this.controller.seed}`, outcome });
            if (this.controller.gym) {
                recordGym(this.controller.gym, v.result, v.round);
                if (v.result.winner === v.you) {
                    saveWin(this.controller.gym, this.controller.game.commands);
                    if (isRuleOnly(this.controller.game.commands)) saveRuleWin(this.controller.gym);
                    if (keptBind(this.controller.gym, this.controller.game.commands)) {
                        saveBindWin(this.controller.gym);
                        saveWin(this.controller.gym, this.controller.game.commands, BIND_TEAMS_KEY);
                    }
                }
            }
            this.resultTimer = Motion.afterIdle(() => this.openResult(), 900);
        }
        this.scheduleAuto();
    }

    // 1回の更新に1つの音。自分の操作の音は send で鳴らす。相手の手は知らせ、自分の番になったらチャイム
    playUpdateSound(prev) {
        const v = this.view;
        if (!prev) return;
        if (v.result) {
            if (!prev.result) music.play(v.result.winner === null ? 'notify' : v.result.winner === v.you ? 'win' : 'lose');
            return;
        }
        const mine = prev.current === v.you && prev.phase === 'battle';
        if (this.controller.isOnline && mine && prev.logTotal !== v.logTotal) this.playActionSound(v);
        else if (this.isMyTurn() && !mine) music.play('turn');
        else if (prev.logTotal !== v.logTotal && !mine) music.play('notify');
    }

    // AUTO か「全員おまかせ」のとき、自分のフェイズを1体ずつ戦術ルールで動かす
    scheduleAuto() {
        this.autoTimer?.();
        if (!(this.autoOn || this.autoOnce) || !this.isMyTurn() || this.sheetKind) return;
        this.autoTimer = Motion.afterIdle(() => {
            if (!(this.autoOn || this.autoOnce) || !this.isMyTurn() || this.controller?.awaitingResponse) return;
            const i = this.view.sides[this.you].units.findIndex(u => !u.fainted && !u.acted);
            if (i >= 0) this.send({ type: 'auto', unit: i });
        }, AUTO_DELAY_MS);
    }

    // 自動の操作が断られると、次のビューが届かず予約されないので、ここで予約し直す（進めば数え直す）
    retryAuto() {
        if (!this.controller?.net?.net?.isReady()) return; // つながっていない間は、戻って状態が届いたときに予約する
        this.autoFails = (this.autoFails ?? 0) + 1;
        if (this.autoFails <= AUTO_RETRIES) this.scheduleAuto();
    }

    // 描く位置（動かしているポケモンは、選んだマス）
    posOf(seat, i, u) {
        return this.sel && seat === this.you && i === this.sel.unit ? (this.sel.aim?.to ?? this.sel.to) : u;
    }

    unitAt(x, y) {
        const v = this.view;
        if (!v?.sides) return null;
        for (const seat of [0, 1]) {
            const i = v.sides[seat].units.findIndex((u, j) => !u.fainted && this.posOf(seat, j, u).x === x && this.posOf(seat, j, u).y === y);
            if (i >= 0) return { seat, i, u: v.sides[seat].units[i] };
        }
        return null;
    }

    tapCell(x, y) {
        const v = this.view;
        if (!v?.sides || this.review?.at !== undefined) return;
        const hit = this.unitAt(x, y);
        if (!this.isMyTurn() || this.autoOn || this.autoOnce) {
            if (hit) this.showInspect(hit);
            else this.showLand(x, y);
            return;
        }
        const me = this.you;
        if (this.sel) {
            const s = this.sel;
            const cells = reachable(v, me, s.unit);
            if (hit && hit.seat !== me) {
                this.attackTap(hit.i);
                return;
            }
            if (hit && hit.seat === me && hit.i !== s.unit) {
                if (!hit.u.acted) this.select(hit.i);
                else {
                    this.sel = null; // 選んでいるあいだは、下の欄がそのポケモンのままになる
                    this.showInspect(hit);
                }
                return;
            }
            if (cells.has(key({ x, y })) && !(hit && hit.i === s.unit)) {
                music.play('select');
                // 行き先が変わると、届かない技の構えは解く
                this.sel = { ...s, to: { x, y }, aim: null };
                this.render();
                return;
            }
            if (hit && hit.i === s.unit) return;
            // 届かないマスでは選択を外さない（やめるときは「やめる」）
            music.play('error');
            this.toast('そこへは動けません');
            return;
        }
        if (hit && hit.seat === me && !hit.u.acted) this.select(hit.i);
        else if (hit) this.showInspect(hit);
        else this.showLand(x, y);
    }

    // 何もないマスを押した：地形があれば説明を出す
    showLand(x, y) {
        const land = terrainAt(this.view, { x, y });
        if (!land && !this.inspect && !this.land) return;
        this.inspect = null;
        this.land = land;
        this.render();
    }

    select(i) {
        const u = this.view.sides[this.you].units[i];
        music.play('select');
        this.inspect = null;
        this.land = null;
        this.sel = { unit: i, to: { x: u.x, y: u.y }, move: null };
        this.render();
    }

    showInspect(hit) {
        music.play('select');
        this.inspect = { seat: hit.seat, unit: hit.i };
        this.render();
    }

    // 相手を押した：今の場所から届くならそこから、届かなければ届くマスへ動いて攻撃する
    attackTap(target) {
        const v = this.view;
        let s = this.sel;
        const me = this.you;
        if (s.move !== null && isSelfMove(v.sides[me].units[s.unit].moves[s.move])) s = this.sel = { ...s, move: null };
        // 戻せないので、同じ相手をもう一度押して決める
        if (s.aim?.target === target) {
            if (this.pointerClick && performance.now() < this.aimGuardUntil) return;
            return this.send({ type: 'act', unit: s.unit, to: s.aim.to, move: s.aim.move, target });
        }
        const pick = planAttack(v, me, s, target);
        if (!pick) {
            music.play('error');
            this.toast(s.move === null ? 'この相手には届きません' : `${MOVES[v.sides[me].units[s.unit].moves[s.move]].name}が届きません`);
            return;
        }
        music.play('select');
        this.sel = { ...s, aim: pick };
        this.aimGuardUntil = performance.now() + GUARD_MS;
        this.render();
    }

    doAct(act, data) {
        if (act === 'undo') return this.rewindPuzzle();
        if (act === 'reset') return this.rewindPuzzle(0);
        if (act === 'puzzles') return this.backFromPuzzle();
        if (act === 'review-actual' || act === 'review-best') return this.showScene(this.review.at, act.slice(7));
        if (act === 'review-back') return this.openReviewList();
        if (act === 'result') return this.openResult();
        if (act === 'again') return void (this.controller?.isOnline ? this.online.rematch() : this.playAgain()); // 結果のシートの「もう一度」と同じ
        // 編成フェーズの「編成を決める」は、自分の手番でなくても開く
        if (act === 'team') {
            music.play('select');
            this.showTeam();
            return;
        }
        const v = this.view;
        if (!this.isMyTurn()) return;
        const s = this.sel;
        if (act === 'stop') {
            music.play('cancel');
            this.autoOnce = false;
            this.settings.auto = false;
            saveSettings(this.settings);
            this.autoTimer?.();
            this.render();
            return;
        }
        if (act === 'move' && s) {
            music.play('select');
            const m = Number(data.move);
            const unit = v.sides[this.you].units[s.unit];
            if (isSelfMove(unit.moves[m]) && !selfUsable(v, unit, unit.moves[m])) {
                music.play('error');
                this.toast('まもるは続けて使えません');
                return;
            }
            this.sel = { ...s, move: s.move === m ? null : m, aim: null };
            this.render();
        } else if (act === 'wait' && s) {
            this.send({ type: 'act', unit: s.unit, to: s.to, move: null, target: null });
        } else if (act === 'use' && s) {
            this.send({ type: 'act', unit: s.unit, to: s.to, move: s.move, target: null });
        } else if (act === 'auto' && s) {
            this.send({ type: 'auto', unit: s.unit });
        } else if (act === 'cancel') {
            music.play('cancel');
            this.sel = null;
            this.render();
        } else if (act === 'all') {
            music.play('select');
            this.autoOnce = true;
            this.render();
            this.scheduleAuto();
        } else if (act === 'end') {
            const left = v.sides[this.you].units.filter(u => !u.fainted && !u.acted).length;
            this.openSheet({
                kind: 'confirm',
                title: 'フェイズを終える',
                html: `<p class="sheet-text">まだ行動していない ${left} 体は待機します。</p>`,
                items: [
                    { label: '終える', primary: true, run: () => { this.closeSheet(); this.send({ type: 'end' }); } },
                    { label: 'やめる', run: () => this.closeSheet() }
                ]
            });
        }
    }

    // 盤の大きさ：残りの高さと幅に、8×10 のマスが収まるようにする
    fitBoard() {
        const wrap = document.querySelector('.board-wrap');
        if (!wrap || $('screen-game').hidden) return;
        const r = wrap.getBoundingClientRect();
        const cell = Math.max(16, Math.floor(Math.min(r.width / W, r.height / H)));
        const board = $('board');
        board.style.width = `${cell * W}px`;
        board.style.height = `${cell * H}px`;
        board.style.setProperty('--cell', `${cell}px`);
    }

    render() {
        const v = this.view;
        if (!v || !this.controller) return;
        $('panel').classList.toggle('v2', verOf(v) >= 2); // 下の欄の高さが決まってから、盤の大きさを決める
        this.fitBoard();
        $('auto').setAttribute('aria-pressed', String(this.autoOn));
        $('auto').hidden = !!this.controller.puzzle;
        const me = this.you;
        const phaseText = v.result ? '決着' : v.phase === 'setup' ? '編成中' : v.current === me ? 'あなたのフェイズ' : `${escapeHtml(v.players[v.current].name)}のフェイズ`;
        $('turn').innerHTML = `<b>${v.phase === 'setup' ? '準備' : this.controller.puzzle ? (this.controller.def.turns === 2 ? `2手詰め${puzzleNo(this.controller.puzzle)}・${v.round}/2` : `詰め ${this.controller.puzzle}`) : this.controller.factory || this.controller.league ? `${this.controller.factory ?? this.controller.league}戦目・${v.round}/${v.maxRounds}` : this.controller.gym ? `ターン ${v.round}` : `ターン ${v.round}/${v.maxRounds}`}</b><span class="phase ${v.current === me ? 'mine' : 'foe'}">${phaseText}</span>${this.controller.gym ? this.gymGoals(v.round) : ''}`;
        this.renderBoard();
        this.renderPanel();
    }

    renderBoard() {
        const v = this.view;
        const board = $('board');
        if (!board.firstChild) {
            const cells = [];
            for (let sy = 0; sy < H; sy++) {
                for (let sx = 0; sx < W; sx++) cells.push(`<div class="cell" data-sx="${sx}" data-sy="${sy}"></div>`);
            }
            board.innerHTML = `<div class="cells">${cells.join('')}</div><div class="units"></div><div class="fx"></div>`;
        }
        const me = this.you;
        const blocks = new Set((v.map?.blocks ?? []).map(([x, y]) => y * W + x));
        // 光らせるマス
        const reach = new Set();
        const range = new Set();
        const targetable = new Set();
        const s = this.sel;
        if (s && v.sides) {
            for (const k of reachable(v, me, s.unit).keys()) reach.add(k);
            const u = v.sides[me].units[s.unit];
            const ms = s.move === null ? u.moves.map((id, m) => m).filter(m => MOVES[u.moves[m]].cat !== 'st') : [s.move];
            if (s.move !== null && !isSelfMove(u.moves[s.move])) {
                const rg = rangeOf(v, u.moves[s.move], s.to);
                for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (dist({ x, y }, s.to) <= rg && dist({ x, y }, s.to) > 0) range.add(y * W + x);
            }
            ms.forEach(m => targetsFrom(v, me, s.unit, s.to, m).forEach(t => targetable.add(t)));
        }
        const hc = this.hint?.key === this.hintKey() ? this.hint.command : null;
        board.querySelectorAll('.cell').forEach(el => {
            const p = this.screenPos(Number(el.dataset.sx), Number(el.dataset.sy));
            const k = p.y * W + p.x;
            el.dataset.cx = p.x;
            el.dataset.cy = p.y;
            const land = terrainAt(v, p);
            el.className = `cell${(p.x + p.y) % 2 ? ' alt' : ''}${blocks.has(k) ? ' block' : ''}${land ? ` ${land}` : ''}${reach.has(k) ? ' reach' : ''}${range.has(k) ? ' range' : ''}`
                + `${s && s.to.x === p.x && s.to.y === p.y ? ' dest' : ''}${hc?.to && hc.to.x === p.x && hc.to.y === p.y ? ' recommended' : ''}`;
            el.textContent = land ? TERRAINS[land].mark : '';
        });
        const layer = board.querySelector('.units');
        if (!v.sides) {
            layer.innerHTML = '';
            return;
        }
        if (layer.childElementCount !== v.sides[0].units.length + v.sides[1].units.length) {
            layer.innerHTML = v.sides.flatMap((side, seat) => side.units.map((u, i) => `<div class="unit" id="u-${seat}-${i}"></div>`)).join('');
        }
        // 相手の番に攻撃したポケモンと、受けたポケモンに、自分が動かすまで枠を残す
        const attacks = v.phase === 'battle' ? rivalAttacks(v) : [];
        v.sides.forEach((side, seat) => side.units.forEach((u, i) => {
            const el = $(`u-${seat}-${i}`);
            const at = this.posOf(seat, i, u);
            const p = this.screenPos(at.x, at.y);
            el.style.transform = `translate(${p.x * 100}%, ${p.y * 100}%)`;
            el.dataset.cx = at.x;
            el.dataset.cy = at.y;
            const cls = ['unit', seat === me ? 'own' : 'foe'];
            if (u.fainted) cls.push('fainted');
            else if (u.acted && v.phase === 'battle' && v.current === seat) cls.push('done');
            if (s && seat === me && i === s.unit) cls.push('sel');
            if (seat !== me && targetable.has(i)) cls.push('targetable');
            if (this.inspect && this.inspect.seat === seat && this.inspect.unit === i) cls.push('looking');
            if (hc && ((seat === me && hc.unit === i) || (seat !== me && hc.target === i))) cls.push('recommended');
            if (attacks.some(a => (seat === me ? a.target : a.unit) === i)) cls.push('rival-hit');
            el.className = cls.join(' ');
            el.innerHTML = `<span class="ball" style="${typeBg(u.types)}">${u.short}</span>${hpBar(u)}${unitMarks(u)}`;
        }));
    }

    renderPanel() {
        const v = this.view;
        const me = this.you;
        let info = '';
        let actions = '';
        const unitInfo = (u, own) => `<div class="unit-head">${avatar(u.id)}<div><div class="uname">${own ? '' : '<span class="foe-tag">相手</span>'}${u.name} ${typeChips(u.types)}${own && u.acted && this.isMyTurn() ? '<small class="acted">行動ずみ</small>' : ''}</div>`
            + `<div class="uhp">${hpBar(u)}<span>${u.hp}/${u.maxHp}</span><small>移動${movOf(u)}</small></div></div></div>`;
        const condition = (unit, seat = me) => {
            // 「このフェイズは動けない」は、その持ち主のフェイズの間だけ（記録の値は次の自分のフェイズまで残る）
            const list = conditionText(seat === v.current ? unit : { ...unit, stuck: false });
            return (list.length ? `<p class="ucond">${list.join('／')}</p>` : '') + traitText(unit).map(line => `<p class="ucond">${line}</p>`).join('');
        };
        if (this.opponentLeft()) {
            info = '<p class="status">相手が部屋を出ました。ホームで部屋を出て、新しい部屋を作れます</p>';
        } else if (v.phase === 'setup') {
            if (this.controller.isOnline && !v.players[me]?.ready) {
                info = '<p class="status">編成を決めてください</p>';
                actions = '<button type="button" class="act" data-act="team">編成を決める</button>';
            } else {
                info = `<p class="status">${v.players[me]?.ready ? '相手の編成を待っています…' : '編成を送っています…'}</p>`;
            }
        } else if (this.sel && this.isMyTurn()) {
            const u = v.sides[me].units[this.sel.unit];
            const aim = this.sel.aim;
            const chosen = this.sel.move === null ? null : u.moves[this.sel.move];
            const self = chosen && isSelfMove(chosen);
            if (aim) {
                // 攻撃の前の見込み（このあいだは、自分の欄の代わりに出す。行き先から撃つ形で計算する）
                const at = { ...v, sides: v.sides.map((side, seat) => (seat !== me ? side : { units: side.units.map((o, i) => (i === this.sel.unit ? { ...o, ...aim.to } : o)) })) };
                const t = v.sides[1 - me].units[aim.target];
                const moveId = u.moves[aim.move];
                const lines = this.controller.puzzle ? puzzleForecast(at, this.sel.unit, aim.move, aim.target) : forecastText(moveId, forecast(at, me, this.sel.unit, aim.move, aim.target), u);
                info = `<p class="status aim">${MOVES[moveId].name} → ${t.name}（HP ${t.hp}）。もう一度押すと決定</p>`
                    + lines.map(line => `<p class="forecast">${line}</p>`).join('');
            } else if (self) {
                const wasted = wastedReason(u, chosen);
                info = unitInfo(u, true) + `<p class="status aim">${MOVES[chosen].name}：${wasted || effectText(chosen, u)}</p>`;
            } else {
                const land = terrainAt(v, this.sel.to);
                info = unitInfo(u, true) + (chosen ? `<p class="ucond">${effectText(chosen, u) || '追加効果なし'}</p>` : condition(u))
                    + (land ? `<p class="ucond">${TERRAINS[land].name}：${TERRAINS[land].text}</p>` : '');
            }
            actions = u.moves.map((m, i) => `<button type="button" class="act move${this.sel.move === i ? ' on' : ''}" data-act="move" data-move="${i}" style="--tc:${TYPES[MOVES[m].type].color}"><b>${MOVES[m].name}</b><small>${moveNumbers(m)}</small></button>`).join('')
                + (self ? '<button type="button" class="act use" data-act="use">使う</button>' : '<button type="button" class="act" data-act="wait">待機</button>')
                + (this.controller.puzzle ? '' : '<button type="button" class="act" data-act="auto">おまかせ</button>') + '<button type="button" class="act ghost" data-act="cancel">やめる</button>';
        } else if (this.inspect) {
            const u = v.sides[this.inspect.seat].units[this.inspect.unit];
            const own = this.inspect.seat === me;
            // 2手詰めの相手は、動く順と戦術ルールを見せる（読むための手がかり）
            const plan = !own && this.controller.def?.turns === 2
                ? `<div class="urules">動く順 ${this.inspect.unit + 1}番目　${escapeHtml(rulesText(this.controller.def.foe[this.inspect.unit].rules))}</div>` : '';
            info = unitInfo(u, own) + plan + condition(u, this.inspect.seat) + `<div class="umoves">${u.moves.map(m => `<span class="mv">${moveLine(m, u)}</span>`).join('')}</div>`
                + (own && u.rules ? `<div class="urules">${escapeHtml(rulesText(u.rules))}</div>` : '');
            if (this.isMyTurn() && !this.autoOn && !this.autoOnce) actions = this.phaseButtons();
        } else if (this.land) {
            info = `<p class="status">${TERRAINS[this.land].name}</p><p class="ucond">${TERRAINS[this.land].text}</p>`;
            if (this.isMyTurn() && !this.autoOn && !this.autoOnce) actions = this.phaseButtons();
        } else if (this.isMyTurn() && this.controller.puzzle) {
            const p = this.controller.def;
            const goal = p.turns === 2
                ? `2回目のフェイズまでに全員たおします。相手は ${v.sides[1 - me].units.map(o => o.short).join('→')} の順に動きます（押すとルールが見られます）。ダメージは決まった値です。`
                : 'このフェイズで相手を全員たおします。命中50%より高い技は必ず当たり、ダメージは決まった値です。';
            info = `<p class="status">${p.title}</p><p class="ucond">${p.note}</p><p class="ucond">${goal}</p>`;
            actions = this.puzzleButtons();
        } else if (this.isMyTurn()) {
            const left = v.sides[me].units.filter(u => !u.fainted && !u.acted).length;
            info = `<p class="status">${this.autoOn || this.autoOnce ? '戦術ルールで戦っています…' : `動かすポケモンを選んでください（残り ${left} 体）`}</p>`;
            if (!this.autoOn && !this.autoOnce) actions = this.phaseButtons();
        } else if (!v.result) {
            info = `<p class="status">${escapeHtml(v.players[v.current].name)} のフェイズです。ポケモンを押すと詳しく見られます</p>`;
            if (this.controller.puzzle) actions = this.puzzleButtons();
        } else {
            info = `<p class="status">${v.result.winner === null ? '引き分け' : v.you === null ? `${escapeHtml(v.players[v.result.winner].name)}の勝ち` : v.result.winner === me ? 'あなたの勝ち' : 'あなたの負け'}</p>`;
        }
        const autoRunning = this.isMyTurn() && (this.autoOn || this.autoOnce) && !this.sel;
        if (autoRunning) actions = `<button type="button" class="act ghost" data-act="stop">${this.autoOn ? 'AUTO を切る' : 'おまかせをやめる'}</button>`;
        if (this.review?.at !== undefined) return this.renderScene();
        const last = v.logs.at(-1);
        $('panel').classList.toggle('picking', !!(this.sel && this.isMyTurn()));
        const attacks = v.phase === 'battle' ? rivalAttacks(v) : [];
        const recent = attacks.length ? `<ul class="rival">${attacks.map(a => `<li>${escapeHtml(a.text)}</li>`).join('')}</ul>`
            : last ? `<p class="last">${escapeHtml(last.text)}</p>` : '';
        $('info').innerHTML = info + (!this.sel && !this.inspect && !this.land ? recent : '');
        if (v.phase !== 'setup' && this.sel && this.isMyTurn()) {
            const guide = this.nextStep(v.sides[me].units[this.sel.unit]);
            // 特性や持ち物の説明より上に出す（下だと、欄に収まらず見えない）
            if (guide) $('info').querySelector('.unit-head')?.insertAdjacentHTML('afterend', `<p class="guide">${guide}</p>`);
        }
        // 終局のあと：結果を閉じたあとも開き直せるように、「結果」と「もう一度」を出す
        if (v.result) actions = this.controller.puzzle ? `<button type="button" class="act" data-act="result">結果</button>${this.puzzleButtons()}`
            : `<button type="button" class="act" data-act="result">結果</button>${this.controller?.lobby?.spectator ? '' : `<button type="button" class="act" data-act="again">${this.controller?.league ? 'リーグ戦へ' : this.controller?.factory ? 'ファクトリーへ' : 'もう一度'}</button>`}`;
        // 押すものが入れ替わったら、少しの間だけ押し直しを受けない
        const buttons = (actions.match(/data-act="\w+"/g) ?? []).join();
        if (buttons !== this.shownButtons) this.guardUntil = performance.now() + GUARD_MS;
        this.shownButtons = buttons;
        $('actions').innerHTML = actions;
        $('hint').disabled = !this.isMyTurn() || !!this.controller?.isOnline || this.autoOn;
    }

    // 選んでいるポケモンで、次にできること（名前とHPの下に1行。攻撃の見込みを出している間は、そちらに書いてある）
    nextStep(u) {
        const { aim, move, to } = this.sel;
        if (aim) return '';
        if (move !== null) return isSelfMove(u.moves[move]) ? '「使う」を押して決定' : '相手を押して攻撃';
        if (to.x !== u.x || to.y !== u.y) return '相手を押して攻撃、動くだけなら「待機」';
        return '光るマスへ動くか、相手を押して攻撃';
    }

    // ジムの対戦で狙えるもの（帯の3行目）。星が取れるターンを過ぎたら、★は出さない
    gymGoals(round) {
        const turns = gymById(this.controller.gym)?.turns ?? 0;
        return `<small class="turn-goals">${round <= turns ? `★${turns}` : ''}${this.ruleMark()}</small>`;
    }

    // ジムの対戦で、まだ手で動かしていなければ、おまかせ勝ちを狙える印
    ruleMark() {
        return isRuleOnly(this.controller.game.commands) ? ' <small class="rule-mark" title="おまかせ勝ちを狙えます" aria-label="おまかせ勝ちを狙えます">◎</small>' : '';
    }

    // 詰め問題の、戻る系のボタン
    puzzleButtons() {
        const off = this.controller.moves ? '' : ' disabled';
        return `<button type="button" class="act" data-act="undo"${off}>1手戻す</button><button type="button" class="act" data-act="reset"${off}>やり直す</button><button type="button" class="act ghost" data-act="puzzles">${this.puzzleReturn === 'record' ? '記録へ' : '問題一覧'}</button>`;
    }

    phaseButtons() {
        if (this.controller.puzzle) return this.puzzleButtons();
        return '<button type="button" class="act" data-act="all">全員おまかせ</button><button type="button" class="act ghost" data-act="end">フェイズ終了</button>';
    }

    // 技の結果を盤の上に出す（ダメージ・はずれ・効果）
    showEvents(v) {
        const fx = $('board').querySelector('.fx');
        if (!fx) return;
        const stacked = new Map(); // マスごとの、出した数
        for (const e of v.events) {
            if (e.type === 'move') continue;
            // 自分に使う技と、やけど・どく・反動は、そのポケモンの上に出す
            const own = e.type !== 'attack';
            const t = own ? v.sides[e.seat].units[e.unit] : v.sides[1 - e.seat].units[e.target];
            const p = this.screenPos(t.x, t.y);
            const el = document.createElement('div');
            const support = !own && MOVES[e.move].cat === 'st';
            const miss = !own && (!e.hit || support);
            el.className = `pop${miss ? ' miss' : ''}${!own && e.eff > 1 ? ' super' : ''}`;
            el.style.transform = `translate(${p.x * 100}%, ${p.y * 100}%)`;
            const nth = stacked.get(`${p.x},${p.y}`) ?? 0;
            stacked.set(`${p.x},${p.y}`, nth + 1);
            if (nth) el.style.top = `${nth * 18}px`;
            let main;
            let sub = '';
            if (e.type === 'tick') main = `-${e.damage}`;
            else if (e.type === 'heal') main = `+${e.heal}`;
            else if (e.type === 'self') main = e.heal !== undefined ? `+${e.heal}` : MOVES[e.move].protect ? 'まもる' : '↑';
            else {
                main = e.guarded ? 'まもった' : !e.hit ? 'はずれ' : support ? (e.status ? conditionText({ stages: {}, status: e.status })[0].split('（')[0] : '効かない') : e.damage ? `-${e.damage}` : e.eff === 0 ? 'こうかなし' : 'ふせいだ';
                if (e.hit && !support && e.damage && e.eff !== 1) sub = e.eff === 0 ? 'こうかなし' : e.eff > 1 ? 'ばつぐん' : 'いまひとつ';
            }
            el.innerHTML = `<b>${main}</b>${sub ? `<small>${sub}</small>` : ''}`;
            fx.appendChild(el);
            setTimeout(() => el.remove(), 1300); // 「動きを減らす」でも、ダメージは読めるだけ出す
            const target = $(`u-${1 - e.seat}-${e.target}`);
            if (!own && !support && e.hit && target && !reduceMotion()) {
                target.classList.remove('shake');
                void target.offsetWidth;
                target.classList.add('shake');
            }
        }
    }

    hintKey() {
        const v = this.view;
        return JSON.stringify([v.logTotal, v.current]);
    }

    showHint() {
        const h = this.controller?.suggest();
        if (this.controller?.puzzle) {
            if (!h || !this.isMyTurn()) return this.toast('ヒントは、最初に動かすポケモンだけです（やり直すと出ます）');
            music.play('select');
            this.sel = null;
            this.inspect = null;
            this.hint = { key: this.hintKey(), command: h.command };
            this.render();
            return this.toast(`最初に動かすのは ${this.view.sides[this.you].units[h.command.unit].name}`);
        }
        if (!h || !this.isMyTurn()) {
            this.toast('今はおすすめの手がありません');
            return;
        }
        music.play('select');
        const v = this.view;
        const c = h.command;
        this.sel = null;
        this.inspect = null;
        this.hint = { key: this.hintKey(), command: c };
        this.render();
        if (c.type === 'act') {
            const u = v.sides[this.you].units[c.unit];
            const stays = c.to.x === u.x && c.to.y === u.y; // 今の場所が勧めのとき
            const text = c.move === null ? (stays ? `${u.name}はその場で待機` : `${u.name}を動かして待機`) : c.target === null ? `${u.name}の${MOVES[u.moves[c.move]].name}` : `${u.name}の${MOVES[u.moves[c.move]].name}で${v.sides[1 - this.you].units[c.target].name}を攻撃`;
            this.toast(`おすすめ：${text}`);
        } else {
            this.toast('おすすめ：フェイズを終える');
        }
    }

    // ---- シート ----

    openSheet({ kind, title, html, items = [] }) {
        const redraw = this.sheetKind === kind; // 同じ窓の描き直し（閉じると null になる）
        this.sheetKind = kind;
        this.autoTimer?.();
        $('sheet-title').textContent = title;
        $('sheet-body').innerHTML = html;
        $('sheet-body').onclick = null;
        $('sheet-body').onchange = null;
        $('sheet').className = `sheet ${kind}`;
        this.sheetHandlers = items.map(item => item.run);
        $('sheet-buttons').innerHTML = items.map((item, i) => `<button type="button" class="btn ${item.primary ? 'primary' : 'secondary'}" data-i="${i}"${item.id ? ` id="${item.id}"` : ''}>${item.label}</button>`).join('');
        $('overlay').hidden = false;
        if (!redraw) $('sheet-body').scrollTop = 0; // 前の窓の位置を残さない（隠れている間は効かないので、出してから）
    }

    closeSheet() {
        $('overlay').hidden = true;
        this.sheetKind = null;
        this.sheetHandlers = null;
        if (this.view) this.scheduleAuto();
    }

    openHelp() {
        music.play('select');
        this.openSheet({ kind: 'help', title: '遊び方', html: `<div id="help" class="help" data-help-tabs>${HELP_HTML}</div>`, items: [{ label: '閉じる', run: () => this.closeSheet() }] });
    }

    openLog() {
        const v = this.view;
        if (!v) return;
        music.play('select');
        const rows = v.logs.slice().reverse().map(l => `<li class="${l.seat === null ? '' : l.seat === v.you ? 'own' : 'foe'}">${escapeHtml(l.text)}</li>`).join('');
        this.openSheet({ kind: 'log', title: '記録', html: `<ol class="log" id="log">${rows}</ol>`, items: [{ label: '閉じる', run: () => this.closeSheet() }] });
    }

    openResult() {
        const v = this.view;
        if (!v?.result) return;
        if (this.controller?.puzzle) return this.openPuzzleResult();
        const r = v.result;
        const me = v.you ?? 0;
        const title = r.winner === null ? '引き分け' : v.you === null ? `${v.players[r.winner].name}の勝ち` : r.winner === me ? 'あなたの勝ち！' : 'あなたの負け';
        const row = (seat) => `<div class="res-row ${seat === me ? 'own' : 'foe'}"><b>${escapeHtml(v.players[seat].name)}</b><span>${v.sides[seat].units.map(u => `<span class="mini${u.fainted ? ' out' : ''}" style="${typeBg(u.types)}">${u.short}</span>`).join('')}</span><small>残り ${r.left[seat]} 体・HP ${hpShares(v)[seat]}</small></div>`;
        // ジムめぐり：今回の星と、次の相手への道
        const gym = this.controller?.isOnline ? null : this.controller?.gym;
        const next = gym && r.winner === me ? nextGym(gym) : null;
        if (!this.controller?.isOnline && this.controller?.factory) return this.openFactoryResult(title, row(me) + row(1 - me));
        if (!this.controller?.isOnline && this.controller?.league) return this.league.openResult(title, row(me) + row(1 - me), TURNING_BOX);
        const review = this.reviewItem();
        const lost = r.winner === 1 - me && review.length > 0;
        this.openSheet({
            kind: 'result',
            title: gym && r.winner === me ? '突破！' : title,
            html: `<p class="sheet-text">${END_REASONS[r.reason]}（${v.round}ターン）</p>${judgeText(v) ? `<p class="sheet-text">${escapeHtml(judgeText(v))}</p>` : ''}${lost ? TURNING_BOX : ''}${gym ? resultHtml(gym, r, v.round) : ''}${gym === 'champion' && r.winner === me ? '<p class="ucond">次は、残りの★・■しばり勝ち・リーグ戦・バトルファクトリーの連勝に挑めます</p>' : ''}${gym && r.winner === me && isRuleOnly(this.controller.game.commands) ? '<p class="rule-mark got">◎ おまかせ勝ち：この相手に印が付きました</p>' : ''}${gym && r.winner === me && keptBind(gym, this.controller.game.commands) ? '<p class="rule-mark got">■ しばり勝ち：この相手に印が付きました</p>' : ''}${row(me)}${row(1 - me)}${gym && r.winner !== me ? '<p class="ucond order-tip">「この相手で試す」で、勝ちやすい並び順も探せます</p>' : ''}`,
            items: [
                ...(next ? [{ label: '次の相手', primary: true, run: () => { this.foeReturn = null; this.showFoe(next.id); } }] : []),
                // 記録から挑んだときは、記録へ戻る
                ...(gym ? [this.foeReturn === 'record' ? { label: '記録へ', run: () => this.showRecord() } : { label: 'ジム一覧', run: () => this.showGyms() }] : []),
                ...(gym && r.winner !== me ? [{ label: 'この相手で試す', run: () => { this.closeSheet(); this.openTrial('result', gym); } }] : []),
                // オンラインは、ロビーを出し、ホストの「もう一度」で再戦する
                { label: 'もう一度', primary: !next, run: () => (this.controller?.isOnline ? this.online.rematch() : this.playAgain()) },
                { label: 'ホーム', id: 'result-home', run: () => (this.controller?.isOnline ? this.online.leave() : this.showTitle()) },
                ...review,
                { label: '盤面を見る', run: () => this.closeSheet() }
            ]
        });
        if (lost) this.findTurning();
    }

    openFactoryResult(title, rows) {
        const run = Factory.loadRun();
        const won = run?.phase === 'swap';
        const line = run?.phase === 'over' ? `<p class="sheet-text">${overLine(run.streak, run.before)}</p>` : '';
        const v = this.view;
        const lost = v.result.winner === 1 - (v.you ?? 0) && this.reviewItem().length > 0;
        this.openSheet({
            kind: 'result',
            title,
            html: `<p class="sheet-text">${END_REASONS[v.result.reason]}（${v.round}ターン）</p>${judgeText(v) ? `<p class="sheet-text">${escapeHtml(judgeText(v))}</p>` : ''}<p class="sheet-text">${run?.streak ?? 0} 連勝（最高記録 ${Factory.loadBest()} 連勝）</p>${line}${lost ? TURNING_BOX : ''}${rows}`,
            items: [
                { label: won ? '入れ替えへ' : 'ファクトリーへ', primary: true, run: () => this.showFactory() },
                { label: 'ホーム', id: 'result-home', run: () => this.showTitle() },
                ...this.reviewItem(),
                { label: '盤面を見る', run: () => this.closeSheet() }
            ]
        });
        if (lost) this.findTurning();
    }

    // ---- ふり返り ----

    // 負けた結果の窓：調べ終わっていれば1行を出し、まだなら裏で調べ始める（窓は待たせない）
    findTurning() {
        $('sheet-body').onclick = (event) => {
            const button = event.target.closest('[data-turning]');
            if (button && this.review?.data) this.showScene(Number(button.dataset.turning), 'actual');
        };
        this.startAnalysis();
        this.showTurning();
    }

    showTurning() {
        const box = $('result-turn');
        if (box && this.review?.data) box.innerHTML = turningHtml(this.review.data);
    }

    // 結果の窓のボタン。版3の、この端末の対戦だけ（オンラインは記録が手元になく、前の版は特性のない決まりのため）
    reviewItem() {
        const c = this.controller;
        if (c?.isOnline || !c?.game?.isOver() || c.game.ver < 3) return [];
        return [{ label: 'ふり返り', id: 'open-review', run: () => this.openReview() }];
    }

    openReview() {
        if (this.sheetKind === 'review') return;
        if (this.review?.data) return this.openReviewList();
        music.play('select');
        this.openSheet({
            kind: 'review',
            title: 'ふり返り',
            html: '<p class="sheet-text" id="review-progress" role="status">調べています…</p><progress id="review-bar" class="rv-bar" max="1" value="0"></progress>',
            items: [{ label: 'やめる', run: () => { this.endReview(); this.openResult(); } }]
        });
        this.startAnalysis();
    }

    // 対戦を1回だけ調べる。届いたときに開いている窓（ふり返りか結果）にだけ出し、閉じていれば持っておく
    startAnalysis() {
        if (this.review) return;
        const current = { record: this.controller.game.persist(), data: null };
        this.review = current;
        current.stop = startReview(current.record, 0, {
            onProgress: ({ done, total }) => {
                if (this.review !== current || this.sheetKind !== 'review') return;
                $('review-progress').textContent = `調べています… ${done}/${total}手`;
                $('review-bar').value = done / total;
            },
            onDone: (data) => {
                if (this.review !== current) return;
                current.data = data;
                if (this.sheetKind === 'review') this.openReviewList();
                else if (this.sheetKind === 'result') this.showTurning();
            },
            onError: () => {
                if (this.review !== current) return;
                const asked = this.sheetKind === 'review';
                this.endReview();
                if (!asked) return;
                this.openResult();
                this.toast('ふり返りを作れませんでした');
            }
        });
    }

    // 調べた内容の一覧。盤で見ていたら、終局の盤に戻す
    openReviewList() {
        if (!this.review?.data) return;
        if (this.review.at !== undefined) {
            delete this.review.at;
            this.hint = null;
            this.view = this.controller.getView();
            this.render();
        }
        this.openSheet({
            kind: 'review',
            title: 'ふり返り',
            html: reviewHtml(this.review.data),
            items: [{ label: '結果に戻る', primary: true, run: () => this.openResult() }]
        });
        $('sheet-body').scrollTop = 0;
        const guard = performance.now() + GUARD_MS;
        $('sheet-body').onclick = (event) => {
            const pick = event.target.closest('[data-review]');
            if (!pick || (event.detail > 0 && performance.now() < guard)) return;
            this.showScene(Number(pick.dataset.review), 'actual');
        };
    }

    // 選んだ場面の盤を、今の描画で出す。side は 'actual'（実際の手）か 'best'（おすすめ）
    showScene(at, side) {
        const { record, data } = this.review;
        const pick = data.picks[at];
        const past = Game.replay(record.players, record.options, record.commands.slice(0, pick.index));
        this.closeSheet();
        this.sel = null;
        this.inspect = null;
        this.land = null;
        this.review.at = at;
        this.review.side = side;
        this.view = createGameView(past, 0);
        const action = side === 'best' ? pick.best : pick.actual;
        // 盤の印は、ヒントと同じ（動くポケモン・行き先・相手）
        this.hint = { key: this.hintKey(), command: action.type === 'end' ? {} : action };
        this.render();
    }

    renderScene() {
        const { data, at, side } = this.review;
        const pick = data.picks[at];
        const button = (act, label, on) => `<button type="button" class="act${on ? ' on' : ''}" data-act="${act}" aria-pressed="${on}">${label}</button>`;
        $('panel').classList.remove('picking');
        $('info').innerHTML = `<p class="status">${pick.turn}ターン目：${side === 'best' ? 'おすすめの手' : '実際の手'}</p><p class="ucond">${side === 'best' ? pick.bestText : pick.actualText}</p>`
            + (side === 'actual' && pick.luck.length ? `<p class="ucond">運：${pick.luck.join('。')}</p>` : '');
        this.shownButtons = 'review';
        $('actions').innerHTML = button('review-actual', '実際の手', side === 'actual') + button('review-best', 'おすすめ', side === 'best') + button('review-back', '一覧へ', false);
        $('hint').disabled = true;
    }

    endReview() {
        const review = this.review;
        if (!review) return;
        review.stop?.();
        this.review = null;
        if (review.at !== undefined) {
            this.hint = null;
            if (this.controller) this.view = this.controller.getView();
        }
    }

    toast(message) {
        const el = $('toast');
        el.textContent = message;
        // 盤の印と下のボタンを隠さない所に出す。縦は盤のすぐ下、盤が左にある横向きは右の欄のボタンの上。どちらでもなければ CSS の場所
        el.style.cssText = '';
        const board = $('board').getBoundingClientRect();
        const info = $('info').getBoundingClientRect();
        const dockTop = $('actions').parentElement.getBoundingClientRect().top;
        if (info.width > 0 && board.height > 0 && info.left >= board.right) {
            el.style.left = `${info.left + info.width / 2}px`;
            el.style.maxWidth = `${info.width}px`;
            el.style.top = `${Math.max(4, dockTop - el.offsetHeight - 6)}px`;
            el.style.bottom = 'auto';
        } else if (board.height > 0 && board.bottom + 8 + el.offsetHeight <= dockTop) {
            el.style.top = `${board.bottom + 8}px`;
            el.style.bottom = 'auto';
        }
        el.classList.add('show');
        clearTimeout(this.toastTimer);
        this.toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
    }
}

const slot1 = (i) => `${i + 1}番目`;

