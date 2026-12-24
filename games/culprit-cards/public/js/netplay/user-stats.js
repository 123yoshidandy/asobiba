// netplay-kit 1.40.1（a5f9d47d4）からコピーしたファイル。ここでは直さず、netplay-kit で直してから同期する
/**
 * 利用者ごとの記録（画面側）：ログインの名前、ローカル対戦（CPU・ひとり）の結果の送信、記録の読み込み
 * オンライン対戦の結果は、サーバー（netplay-kit の stats.js）が対戦の終わりに記録するので、ここからは送らない
 *
 * - ログインは名前だけ。名前はロビーと同じ netplay.name に入れる（全ゲームのロビーで、その名前が最初から入る）
 * - 結果は、まず端末の待ち行列（localStorage）に入れてから送る。送れなければ残し、次の読み込み・通信の回復・次の結果のときに送り直す
 *   サーバーは同じ id を2回数えないので、届いたか分からないときも送り直してよい
 *
 * 使い方（ゲームの画面。ローカル対戦が終わったとき）:
 *   import { recordResult, outcomeFromWinners } from './netplay/user-stats.js';
 *   recordResult({ game: 'azul', id: `azul-${seed}`, outcome: outcomeFromWinners(winners, humanSeat, players.length) });
 *   ログインしていなければ何もしない。id は同じ対戦なら同じになるもの（シードなど）にする
 */

import NetplayClient from './netplay-client.mjs';

export const NAME_KEY = 'netplay.name';
const QUEUE_KEY = 'netplay.statsQueue';
const LOCAL_STATS_URL = 'http://localhost:8787';
const MAX_NAME_LENGTH = 12;
const MAX_QUEUE = 200;              // 送れないまま、これより多くたまったら古いものから捨てる
const OUTCOMES = ['win', 'loss', 'draw'];

// 配備先の記録の API は、サイトの直下の online-url.js の DEPLOYED_STATS_URL（node scripts/set-online-url.mjs --stats <StatsApiUrl>）が正。
// 下の定数は、online-url.js を読めないときの控え。online-url.js に空（''）と書けば、公開したページでは記録を送らない
export const DEPLOYED_STATS_URL = 'https://2nbyr1nm21.execute-api.ap-northeast-1.amazonaws.com';

// online-url.js の置き場（このファイルから見て）：ゲームの js/netplay/ からは3つ上、入口のページの portal/ からは1つ上
export const statsUrlModule = (from = import.meta.url) => (/\/portal\/[^/]*$/.test(from) ? '../online-url.js' : '../../../online-url.js');

// 配備先の記録の API を online-url.js から読む（読めなければ何もしない）。手元と、手元のサーバーを指定したページでは読まない
export async function loadDeployedStatsUrl(specifier = statsUrlModule()) {
    if (typeof location === 'undefined' || NetplayClient.isLocalPage() || NetplayClient.overrideParam('stats')) return;
    try {
        await import(/* @vite-ignore */ new URL(specifier, import.meta.url).href);
    } catch {
        // 読めなければ控えの定数を使う
    }
}

const deployedStatsUrl = () => (typeof globalThis.DEPLOYED_STATS_URL === 'string' ? globalThis.DEPLOYED_STATS_URL : DEPLOYED_STATS_URL);

// 読み込みは1回だけ。送る・読む関数は、これを待ってから接続先を決める
let deployedLoading = null;
const statsUrlReady = () => (deployedLoading ??= loadDeployedStatsUrl());

const storage = () => {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
};

// 記録の API の場所：?stats= があればそれ、?server=（オンライン対戦の接続先）が ws なら同じ場所の http、
// 手元（localhost）なら手元のテスト用サーバー、なければ配備先（空なら null：送らない）
export function resolveStatsUrl({ deployed = deployedStatsUrl(), local = LOCAL_STATS_URL } = {}) {
    if (typeof location === 'undefined') return deployed || null;
    const override = NetplayClient.overrideParam('stats');
    if (override) return override.replace(/\/+$/, '');
    const server = NetplayClient.overrideParam('server');
    if (server && /^wss?:\/\//.test(server)) {
        const url = new URL(server);
        if (['localhost', '127.0.0.1'].includes(url.hostname)) return `http://${url.host}`;
    }
    if (NetplayClient.isLocalPage()) return local;
    return deployed || null;
}

// サーバーと同じ揃え方（全角・半角、区切りの |、前後の空白、12文字まで）
export function normalizeName(name) {
    return String(name ?? '').normalize('NFKC')
        .replace(/[\u0000-\u001f\u007f|]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, MAX_NAME_LENGTH)
        .trim();
}

// ===== ログイン =====

export function currentUser() {
    try {
        return normalizeName(storage()?.getItem(NAME_KEY) ?? '');
    } catch {
        return '';
    }
}

// 名前でログインする（ロビーの名前も同じになる）。揃えた名前を返す（空なら ''）
export function login(name) {
    const normalized = normalizeName(name);
    if (!normalized) return '';
    try {
        storage()?.setItem(NAME_KEY, normalized);
    } catch {
        // 保存できなくても、この画面のあいだは使える
    }
    return normalized;
}

export function logout() {
    try {
        storage()?.removeItem(NAME_KEY);
    } catch {
        // 消せなくてもよい
    }
}

// ===== 結果 =====

// 勝った席の一覧から、その席の結果：全員（count 人）が勝ちなら引き分け、入っていれば勝ち、ほかは負け
export function outcomeFromWinners(winners, seat, count = Infinity) {
    if (!Array.isArray(winners) || winners.length === 0) return null;
    if (!winners.includes(seat)) return 'loss';
    return new Set(winners).size >= count ? 'draw' : 'win';
}

function readQueue() {
    try {
        const queue = JSON.parse(storage()?.getItem(QUEUE_KEY) ?? '[]');
        return Array.isArray(queue) ? queue : [];
    } catch {
        return [];
    }
}

function writeQueue(queue) {
    try {
        if (queue.length === 0) storage()?.removeItem(QUEUE_KEY);
        else storage()?.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)));
    } catch {
        // 保存できなければ、この結果は送れない
    }
}

export const pendingResults = () => readQueue();

// ===== CPU の強さの勧め（1.39.0） =====
// 同じ強さで3回続けて負けたら弱く、勝ったら強くするボタンを、結果の窓に足す。ログインしていなくても端末に覚える。
// ゲームは強さを渡さないので、画面の欄から読む。標準の形（欄の値が easy・normal・strong、窓が dialog#result か
// dialog#result-dialog）でないゲームには、何もしない

const STREAK_KEY = 'netplay.cpuStreak';
const STREAK_LIMIT = 3;
const LEVELS = ['easy', 'normal', 'strong'];
const LEVEL_FIELDS = '#cpu-level, #level, #level-select';
const MODE_FIELDS = '#mode, #mode-select, #opponent, #play-mode';
const RESULT_DIALOGS = 'dialog#result, dialog#result-dialog';
const SUGGEST_CLASS = 'netplay-level-suggest';
// 勧めないゲーム：勝敗がチップの増減で CPU の強さと関係しないもの、CPU が味方の協力ゲーム
const SKIP_GAMES = ['baccarat', 'blackjack', 'roulette', 'three-card-poker', 'hanabi', 'sky-team', 'the-crew', 'the-game'];
const WAIT_STEP_MS = 200;
const WAIT_STEPS = 30;              // 結果の窓が開くのを待つのは6秒まで

let waiting = null;

const valueOf = (button) => button.dataset.value ?? button.dataset.level ?? button.dataset.mode ?? button.dataset.opponent;
const isPicked = (button) => button.getAttribute('aria-checked') === 'true' || button.getAttribute('aria-pressed') === 'true'
    || ['active', 'selected', 'on'].some(name => button.classList.contains(name));

// いまの対局が CPU との対戦なら、強さの欄を返す（2人で1台・協力などは null）
function cpuLevelField() {
    if (typeof document === 'undefined') return null;
    for (const field of document.querySelectorAll(MODE_FIELDS)) {
        const buttons = [...field.querySelectorAll('button')];
        if (buttons.some(b => valueOf(b) === 'cpu') && !buttons.some(b => valueOf(b) === 'cpu' && isPicked(b))) return null;
    }
    for (const field of document.querySelectorAll(LEVEL_FIELDS)) {
        // 画面ごと隠れているのは対局中なら当たり前なので、欄とその行だけを見る
        if ([field, field.parentElement].some(e => e && (e.hidden || e.classList.contains('off')))) continue;
        const byLevel = Object.fromEntries([...field.querySelectorAll('button')].map(b => [valueOf(b), b]));
        if (!LEVELS.every(level => byLevel[level])) continue;
        const level = LEVELS.find(value => isPicked(byLevel[value]));
        if (level) return { byLevel, level };
    }
    return null;
}

function readStreaks() {
    try {
        const streaks = JSON.parse(storage()?.getItem(STREAK_KEY) ?? '{}');
        return streaks && typeof streaks === 'object' && !Array.isArray(streaks) ? streaks : {};
    } catch {
        return {};
    }
}

function writeStreak(game, streak) {
    try {
        storage()?.setItem(STREAK_KEY, JSON.stringify({ ...readStreaks(), [game]: streak }));
    } catch {
        // 保存できなければ、勧めないだけ
    }
}

function storedEntries() {
    const entries = new Map();
    try {
        const store = storage();
        for (let i = 0; i < store.length; i++) entries.set(store.key(i), store.getItem(store.key(i)));
    } catch {
        // 読めなければ、控えは直さない
    }
    return entries;
}

// 「もう一度」は、対局を始めたときの設定の控え（<設定の鍵>.start）を使う。強さのボタンで書き換わった鍵を調べて、控えも直す
function updateStartSettings(before, level, next) {
    for (const [key, raw] of storedEntries()) {
        if (before.get(key) === raw) continue;
        try {
            const saved = JSON.parse(raw);
            const start = JSON.parse(storage().getItem(`${key}.start`));
            const field = Object.keys(saved).find(name => saved[name] === next && start?.[name] === level);
            if (field) storage().setItem(`${key}.start`, JSON.stringify({ ...start, [field]: next }));
        } catch {
            // 設定でない鍵・書けないときは、そのまま
        }
    }
}

const removeSuggestion = () => document.querySelectorAll(`.${SUGGEST_CLASS}`).forEach(e => e.remove());

function addSuggestion(dialog, level, next, stronger, label) {
    const line = document.createElement('p');
    line.className = SUGGEST_CLASS;
    line.style.cssText = 'margin:0;text-align:center';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = stronger ? 'CPU を強くする' : 'CPU を弱くする';
    button.style.cssText = 'background:none;border:0;box-shadow:none;width:auto;min-height:44px;margin:0;padding:4px 12px;'
        + 'color:inherit;font:inherit;font-size:13px;line-height:1.4;text-decoration:underline;white-space:nowrap;cursor:pointer';
    button.addEventListener('click', () => {
        // 欄を描き直すゲームがあるので、押すときに読み直す
        const before = storedEntries();
        cpuLevelField()?.byLevel[next].click();
        if (cpuLevelField()?.level !== next) return line.remove();
        updateStartSettings(before, level, next);
        button.textContent = `次の対局から「${label}」にします`;
        button.disabled = true;
    });
    line.appendChild(button);
    dialog.appendChild(line);
    // 窓を閉じたら消す（次の対局の結果に残さない）。閉じてすぐ開き直したときは残す
    dialog.addEventListener('close', () => { if (!dialog.open) line.remove(); }, { once: true });
}

// CPU との対戦の勝ち負けを覚え、続いたら勧める
function noteCpuResult({ game, id, outcome }) {
    if (!game || !id || !OUTCOMES.includes(outcome) || SKIP_GAMES.includes(game)) return;
    const field = cpuLevelField();
    if (!field) return;
    const { level, byLevel } = field;
    const last = readStreaks()[game];
    if (last?.id === String(id)) return; // 同じ対局を2回数えない
    clearTimeout(waiting);
    removeSuggestion();
    const same = last?.level === level && last?.outcome === outcome;
    const count = outcome === 'draw' ? 0 : same ? (Number(last.count) || 0) + 1 : 1;
    const streak = { id: String(id), level, outcome, count };
    writeStreak(game, streak);
    const next = LEVELS[LEVELS.indexOf(level) + (outcome === 'win' ? 1 : -1)];
    if (count < STREAK_LIMIT || !next || !document.querySelector(RESULT_DIALOGS)) return;
    const label = byLevel[next].textContent.trim();
    let steps = 0;
    const show = () => {
        const dialog = [...document.querySelectorAll(RESULT_DIALOGS)].find(d => d.open);
        if (!dialog) {
            if (++steps < WAIT_STEPS) waiting = setTimeout(show, WAIT_STEP_MS);
            return;
        }
        addSuggestion(dialog, level, next, outcome === 'win', label);
        writeStreak(game, { ...streak, count: 0 }); // 出すのは1回。次は、もう3回続いてから
    };
    waiting = setTimeout(show, 0);
}

// ローカル対戦の結果を1つ記録する（ログインしていなければ何もしない）。待ち行列に入れたら true
// outcome: 'win' / 'loss' / 'draw' / null（勝ち負けのないゲーム：回数だけ）
export function recordResult({ game, id, outcome = null, name = currentUser() }) {
    try {
        noteCpuResult({ game, id, outcome });
    } catch {
        // 勧めの失敗で、記録を止めない
    }
    const user = normalizeName(name);
    if (!user || !game || !id) return false;
    const result = { id: String(id), name: user, game, outcome: OUTCOMES.includes(outcome) ? outcome : null, at: Date.now() };
    const queue = readQueue();
    if (queue.some(entry => entry.id === result.id && entry.game === game && entry.name === user)) return false;
    queue.push(result);
    writeQueue(queue);
    flushResults();
    return true;
}

let flushing = null;

// 待ち行列を送る。届いた（200）・形が違うと断られた（400・422 など）ものは消し、送れなかったもの（つながらない・5xx・429・
// 403・404。送り先の URL が古い・経路が変わったときの失敗で、結果の形のせいではない）は残して次の機会に送る
// 送り終えた数を返す。同時に呼ばれたら、前の送信を待つ
export function flushResults({ fetchImpl = globalThis.fetch, url: given } = {}) {
    if (flushing) return flushing;
    flushing = (async () => {
        const url = given === undefined ? await statsUrlReady().then(() => resolveStatsUrl()) : given;
        if (!url || typeof fetchImpl !== 'function') return 0;
        let sent = 0;
        for (const result of readQueue()) {
            let status = 0;
            try {
                const response = await fetchImpl(`${url}/results`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ id: result.id, name: result.name, game: result.game, outcome: result.outcome })
                });
                status = response.status;
            } catch {
                break; // つながらなければ、残りも次の機会に送る
            }
            if (status >= 500 || status === 429 || status === 403 || status === 404) break;
            writeQueue(readQueue().filter(entry => !(entry.id === result.id && entry.game === result.game && entry.name === result.name)));
            if (status >= 200 && status < 300) sent++;
        }
        return sent;
    })().finally(() => { flushing = null; });
    return flushing;
}

// 記録を読む。{ name, games: { <ゲーム>: { plays, wins, losses, draws, online, vs: [...] } } }。読めなければ null
export async function fetchStats(name = currentUser(), { fetchImpl = globalThis.fetch, url: given } = {}) {
    const user = normalizeName(name);
    const url = given === undefined ? await statsUrlReady().then(() => resolveStatsUrl()) : given;
    if (!user || !url || typeof fetchImpl !== 'function') return null;
    try {
        const response = await fetchImpl(`${url}/stats?name=${encodeURIComponent(user)}`);
        if (!response.ok) return null;
        return await response.json();
    } catch {
        return null;
    }
}

// 全ゲームの、ロビーで人を待っている部屋（入口のページの「いま立っている部屋」）。読めなければ null
// [{ game, roomCode, hostName, players, maxPlayers, createdAt }]（新しい順）。入るときは <ゲーム>/?room=<部屋番号>（招待URLと同じ）
export async function fetchOpenRooms({ fetchImpl = globalThis.fetch, url: given } = {}) {
    const url = given === undefined ? await statsUrlReady().then(() => resolveStatsUrl()) : given;
    if (!url || typeof fetchImpl !== 'function') return null;
    try {
        const response = await fetchImpl(`${url}/rooms`);
        if (!response.ok) return null;
        const { rooms } = await response.json();
        return Array.isArray(rooms) ? rooms : null;
    } catch {
        return null;
    }
}

// ブラウザで読み込まれたら、残っている結果を送り、通信が戻ったときにも送る
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    statsUrlReady(); // 画面が resolveStatsUrl を直接呼ぶ前に、配備先を読んでおく
    window.addEventListener('online', () => flushResults());
    setTimeout(() => flushResults(), 1500);
}
