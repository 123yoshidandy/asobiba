// packages/solo-race-kit 0.3.5 からコピーしたファイル。ここでは直さず、packages/solo-race-kit で直してから同期する
/**
 * ひとり用のゲームの「同じ配牌で競う」オンラインのロジック（サーバーのゲームの定義と、画面の表示で使う。DOM に触れない）
 *
 * サーバーがシードを決め、全員に同じシード（deal.seed）と設定を配る。各人は自分の端末で、同じ配牌・盤面を遊ぶ
 * 端末は、遊んだ記録（操作の列）をときどき送る（progress）。サーバーはゲームの game.js で記録を再生して確かめ、結果（measure）を覚える
 *   記録は、前に受け付けた記録の続きだけを受ける（書き直し＝待ったはできない）。再生できない記録は断る
 *   終わった（measure.done）・あきらめた・時間切れで送った（finish）ら、その人はそこで確定する
 * 人（退出していない人）が全員確定するか、制限時間（＋猶予）を過ぎたら終わる。順位はゲームの決め方（adapter.order）で付ける
 * CPU は始めるときに、ゲームの CPU の1手（adapter.cpu.step）を時間に並べて、時刻ごとの結果（plan）を決めておく
 *
 * シードは端末に配るので、端末を調べれば伏せた札・先の出現は分かる（不正は防がない。docs/online-solo-race.md）
 *
 * adapter（ゲームごと。public/js/race-adapter.js）:
 *   order: 'score' | 'clear'           'score' は点の高い順。'clear' はクリアした人を早い順、ほかは点の高い順
 *   settings: { defaults(), validate(next) }   ロビーの設定（ゲームの分だけ。cpuLevel は部品が持つ）。validate はだめなら Error を投げる
 *   timeLimitMs(settings)              制限時間（ミリ秒）
 *   create({ seed, settings })         ゲームを作る
 *   replay({ seed, settings, log })    記録から作り直す（正しくない記録なら投げる）
 *   logOf(game)                        記録（文字列か配列。JSON にできるもの）
 *   measure(game)                      { score: 数, done: 終わったか, cleared: クリアしたか, ...表示用の数 }
 *   maxLogChars                        記録の大きさの上限（JSON の文字数。既定 16000）
 *   diffLog                            true なら、端末は記録をまるごとではなく、増えた分だけ送る（progress / finish { from, add }）。
 *                                      長い記録（アクション）向き。記録は、前の記録が次の記録の頭になる文字列にする（時刻は前との差で持つなど）
 *   logBoundary(log, from, to)         差分を分けて送るとき、(from, to] のうちで記録を切ってよい最も後ろの位置を返す（任意。サーバーは届いた記録を毎回再生するので、
 *                                      1 操作の途中では切れないゲームが書く。なければ to で切る）
 *                                      （操作のない間も時間が進むゲームは、logOf が、今の時刻までの進みも記録に入れる。入れ方は、前の記録が頭になるようにする）
 *   cpu: { step(game, { level, random, cache }), msPerStep(level, settings) }
 *        step は CPU の1手を game に入れる（入れられなければ false）。msPerStep はその強さの1手にかかる時間
 *        cache は、対戦の始めに全部の CPU の席で使い回す Map（同じ配牌なので、重い読みの答えを覚えておける）。
 *        覚えるのは、乱数や強さによらず局面だけで決まる答えにする（あってもなくても、予定が変わらないこと）。試験の道具から呼ぶときは無いことがある
 *
 * game：{ settings, seed, startAt, endsAt, clock, phase, players, commands }
 *   players[i]：{ name, isCPU, left, log, measure, reachedAt（点が最後に変わった時刻）, finishedAt（確定した時刻 | null）, plan（CPU だけ） }
 *   時刻はどれも、始めてからのミリ秒。clock は、サーバーが最後に見た時刻（ビューで CPU の進みを出すのに使う）
 */

export const COUNTDOWN_MS = 3500;
export const GRACE_MS = 5000;          // 時間切れのあと、最後の記録（finish）を受け付ける猶予
export const DEFAULT_MAX_LOG_CHARS = 16000;
export const DIFF_CHUNK = 12000;       // 差分送りで、1回のメッセージに入れる記録の長さ（文字列。配列は DIFF_CHUNK_ITEMS 個）
export const DIFF_CHUNK_ITEMS = 300;
export const CPU_LEVELS = [
    { id: 'easy', label: 'やさしい' },
    { id: 'normal', label: 'ふつう' },
    { id: 'strong', label: 'つよい' }
];
export const normalizeCpuLevel = (value) => (CPU_LEVELS.some(level => level.id === value) ? value : 'normal');

// 試験の道具（test-kit の picker・online-e2e）が人の席の手を CPU に選ばせるとき、1回にのばす手数と、finish を送るまでの手数
export const TOOL_STEPS = 30;
export const TOOL_FINISH_STEPS = 90;

const elapsedAt = (game, now) => now - game.startAt;
const clampTime = (game, at) => Math.min(Math.max(0, at), game.endsAt - game.startAt);

// 結果のうち、数と真偽値だけを残す（端末へそのまま配るため。文字列は入れない）
export function cleanMeasure(measure) {
    const out = { score: 0, done: false, cleared: false };
    if (!measure || typeof measure !== 'object') return out;
    for (const [key, value] of Object.entries(measure)) {
        if (!/^[A-Za-z]\w{0,23}$/.test(key)) continue;
        if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
        else if (typeof value === 'boolean') out[key] = value;
    }
    return out;
}

const measureOf = (adapter, game) => cleanMeasure(adapter.measure(game));
const logSize = (log) => JSON.stringify(log ?? null).length;

// next が prev の続きか（同じ型で、prev を頭に含む）
export function extendsLog(prev, next) {
    if (typeof prev === 'string') return typeof next === 'string' && next.startsWith(prev);
    if (Array.isArray(prev)) {
        return Array.isArray(next) && next.length >= prev.length
            && JSON.stringify(next.slice(0, prev.length)) === JSON.stringify(prev);
    }
    return false;
}

export const logLength = (log) => (typeof log === 'string' || Array.isArray(log) ? log.length : 0);

// 差分（prev の from から先に add を足したもの）。prev の from から先と add の頭が同じなら、重なる分は受け流す（届いた順がずれても受け付けるため）。
// 続きにならなければ null
export function mergeDiff(prev, from, add) {
    const length = logLength(prev);
    if (!Number.isInteger(from) || from < 0 || from > length) return null;
    if (typeof prev === 'string' ? typeof add !== 'string' : !Array.isArray(add) || !Array.isArray(prev)) return null;
    const tail = prev.slice(from);
    if (!extendsLog(tail, add)) return null;
    return typeof prev === 'string' ? prev + add.slice(tail.length) : [...prev, ...add.slice(tail.length)];
}

// ---------- 作る ----------

export function createSoloRace({ adapter, players, settings, random, now }) {
    const seed = Math.floor(random() * 2 ** 32) >>> 0;
    const startAt = now + COUNTDOWN_MS;
    const limit = adapter.timeLimitMs(settings);
    const first = adapter.create({ seed, settings });
    const initialLog = adapter.logOf(first);
    const initial = measureOf(adapter, first);
    const game = {
        settings: { ...settings },
        seed,
        startAt,
        endsAt: startAt + limit,
        clock: -COUNTDOWN_MS,
        phase: 'playing',
        players: players.map(player => ({
            name: player.name,
            isCPU: Boolean(player.isCPU),
            left: false,
            log: structuredClone(initialLog),
            measure: { ...initial },
            reachedAt: 0,
            finishedAt: null,
            plan: null
        })),
        commands: []
    };
    const cache = new Map();
    game.players.forEach(player => {
        if (player.isCPU) player.plan = planCpu(adapter, game, random, cache);
    });
    return game;
}

// CPU の進み：1手ごとに時間を足し、結果が変わった時刻を残す（1秒に1つまで）。終わるか、制限時間を過ぎたら止める
export function planCpu(adapter, game, random, cache = new Map()) {
    const level = normalizeCpuLevel(game.settings.cpuLevel);
    const limit = game.endsAt - game.startAt;
    const local = adapter.create({ seed: game.seed, settings: game.settings });
    const plan = [];
    let at = 0;
    let measure = measureOf(adapter, local);
    let pending = null;   // 前の項目から 1 秒たっていないので、まだ入れていない最新の結果
    const perStep = Math.max(50, adapter.cpu.msPerStep(level, game.settings));
    for (let steps = 0; steps < 100000 && !measure.done; steps++) {
        at += perStep * (0.6 + random() * 0.8);
        if (at > limit) break;
        if (adapter.cpu.step(local, { level, random, cache }) === false) break;
        const next = measureOf(adapter, local);
        if (JSON.stringify(next) === JSON.stringify(measure)) continue;
        measure = next;
        const entry = { at: Math.round(at), measure };
        if (!plan.length || entry.at - plan[plan.length - 1].at >= 1000 || measure.done) {
            plan.push(entry);
            pending = null;
        } else pending = entry;
    }
    if (pending) plan.push(pending);
    return plan;
}

// CPU の、その時刻（始めてからのミリ秒）の結果
export function cpuMeasureAt(player, at) {
    let measure = player.measure;
    for (const entry of player.plan ?? []) {
        if (entry.at > at) break;
        measure = entry.measure;
    }
    return measure;
}

// ---------- 端末からの操作 ----------

// 操作を確かめる（game は変えない）。受けるなら { ok: true, ... }、断るなら { ok: false, error }
export function checkSoloRaceCommand(adapter, game, seat, command, now) {
    const player = game.players[seat];
    if (game.phase !== 'playing') return { ok: false, error: 'もう終わっています' };
    if (!player || player.isCPU || player.left) return { ok: false, error: 'この席では操作できません' };
    if (player.finishedAt !== null) return { ok: false, error: 'もう結果は決まっています' };
    if (!command || (command.type !== 'progress' && command.type !== 'finish')) return { ok: false, error: '受け付けない操作です' };
    const at = elapsedAt(game, now);
    if (at < 0) return { ok: false, error: 'まだ始まっていません' };
    if (at > game.endsAt - game.startAt + GRACE_MS) return { ok: false, error: '時間切れです' };
    // 記録は、まるごと（log）か、増えた分だけ（from・add）で届く
    const diff = command.log === undefined && command.from !== undefined;
    const log = diff ? mergeDiff(player.log, command.from, command.add) : command.log;
    if (diff && log === null) return { ok: false, error: '記録が前に送った分の続きになっていません' };
    if (logSize(log) > (adapter.maxLogChars ?? DEFAULT_MAX_LOG_CHARS)) return { ok: false, error: '記録が長すぎます' };
    if (!extendsLog(player.log, log)) return { ok: false, error: '記録が前に送った分の続きになっていません' };
    let local;
    try {
        local = adapter.replay({ seed: game.seed, settings: game.settings, log });
    } catch {
        return { ok: false, error: '記録を再現できません' };
    }
    return { ok: true, log, measure: measureOf(adapter, local), at, finish: command.type === 'finish' };
}

// 確かめた操作を入れる
export function applySoloRaceCommand(game, seat, checked) {
    const player = game.players[seat];
    const at = clampTime(game, checked.at);
    if (checked.measure.score !== player.measure.score) player.reachedAt = at;
    player.log = checked.log;
    player.measure = checked.measure;
    if (checked.finish || checked.measure.done) player.finishedAt = at;
    finishIfDone(game);
}

// 退出した人は、その時点の結果で確定する
export function freezePlayer(game, seat, now) {
    const player = game.players[seat];
    if (!player) return;
    player.left = true;
    if (player.finishedAt === null) player.finishedAt = clampTime(game, elapsedAt(game, now));
    finishIfDone(game);
}

// 人（退出していない人）が全員確定したら終える
export function finishIfDone(game) {
    if (game.phase !== 'playing') return false;
    if (game.players.some(p => !p.isCPU && !p.left && p.finishedAt === null)) return false;
    endRace(game);
    return true;
}

// 終える。まだ確定していない人は、制限時間で確定する。CPU は決めておいた最後の結果になる
export function endRace(game) {
    const limit = game.endsAt - game.startAt;
    game.players.forEach(player => {
        if (player.isCPU) {
            const last = player.plan?.[player.plan.length - 1];
            if (last) player.measure = last.measure;
            player.finishedAt = last?.measure.done ? last.at : limit;
        } else if (player.finishedAt === null) player.finishedAt = limit;
    });
    game.phase = 'end';
}

// ---------- 順位 ----------

// 順位：order が 'clear' なら、クリアした人を確定の早い順に先に。あとは点の高い順、同じ点なら先にその点になった順
export function standings(game, order = 'score') {
    const rows = game.players.map((player, seat) => {
        const measure = player.isCPU && game.phase !== 'end' ? cpuMeasureAt(player, game.clock) : player.measure;
        return { seat, measure, finishedAt: player.finishedAt, reachedAt: player.reachedAt };
    });
    rows.sort((a, b) => {
        if (order === 'clear') {
            if (a.measure.cleared !== b.measure.cleared) return a.measure.cleared ? -1 : 1;
            if (a.measure.cleared) return (a.finishedAt ?? Infinity) - (b.finishedAt ?? Infinity) || a.seat - b.seat;
        }
        return b.measure.score - a.measure.score || (a.reachedAt ?? 0) - (b.reachedAt ?? 0) || a.seat - b.seat;
    });
    // 並びの決め手（クリアと確定の時刻、点と到達の時刻）がすべて同じ人は、同じ順位にする
    const keyOf = (row) => JSON.stringify(order === 'clear' && row.measure.cleared
        ? ['clear', row.finishedAt]
        : [row.measure.score, row.reachedAt ?? 0, order === 'clear' ? row.measure.cleared : null]);
    return rows.reduce((out, row, i) => {
        const previous = out[i - 1];
        out.push({ ...row, rank: previous && keyOf(previous) === keyOf(row) ? previous.rank : i + 1 });
        return out;
    }, []);
}

// 各席に送るビュー（シードと設定、全員の結果。記録そのものと CPU の先の予定は入れない）
export function soloRaceView(game, seat, order = 'score') {
    return {
        seat,
        phase: game.phase,
        deal: { seed: game.seed, settings: game.settings },
        startAt: game.startAt,
        endsAt: game.endsAt,
        players: game.players.map(player => ({
            name: player.name,
            isCPU: player.isCPU,
            left: player.left,
            measure: player.isCPU && game.phase !== 'end' ? cpuMeasureAt(player, game.clock) : player.measure,
            finishedAt: player.isCPU && game.phase !== 'end' ? null : player.finishedAt,
            accepted: player.isCPU ? 0 : logLength(player.log)
        })),
        ranking: game.phase === 'end' ? standings(game, order).map(({ seat: s, rank }) => ({ seat: s, rank })) : null
    };
}

// ---------- 試験の道具が人の席の手を選ぶとき ----------

// CPU にした人の席（plan がない席）の記録を TOOL_STEPS 手のばして、操作として記録に残す
export function toolStep(adapter, game, random) {
    const seat = game.players.findIndex(p => p.isCPU && !p.plan && !p.left && p.finishedAt === null);
    if (seat < 0) return false;
    const player = game.players[seat];
    const level = normalizeCpuLevel(game.settings.cpuLevel);
    const local = adapter.replay({ seed: game.seed, settings: game.settings, log: player.log });
    let moved = 0;
    while (moved < TOOL_STEPS && !measureOf(adapter, local).done && adapter.cpu.step(local, { level, random }) !== false) moved++;
    const log = adapter.logOf(local);
    const finish = moved < TOOL_STEPS || logLength(log) >= TOOL_FINISH_STEPS || measureOf(adapter, local).done;
    const command = { type: finish ? 'finish' : 'progress', log };
    game.commands.push({ seat, command });
    player.log = log;
    if (finish) player.finishedAt = 0;
    return true;
}
