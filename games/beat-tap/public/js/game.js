/**
 * タップビートのルール（DOM にも音にも触れない）
 *
 * 押す時刻は、組み立てた曲（Sound.compileSong の結果）の旋律の音の並びから作る。乱数は使わない
 * 時刻は曲の頭からの秒。操作は applyCommand(state, { type: 'tap', lane, time }) の1つで、記録から同じ結果を作り直せる
 */

export const LANES = 4;
export const LEVELS = ['easy', 'normal', 'strong'];
export const LEVEL_LABELS = { easy: 'やさしい', normal: 'ふつう', strong: 'むずかしい' };

// grid：拾う音の位置（16分音符の何個ごと）。gap：となりの音との最短の間隔（秒）。approach：上から線まで落ちる秒数
export const LEVEL_RULES = {
    easy: { grid: 4, gap: 0.9, approach: 2, drums: false, chords: false },
    normal: { grid: 2, gap: 0.27, approach: 1.7, drums: false, chords: false },
    strong: { grid: 1, gap: 0.14, approach: 1.45, drums: true, chords: true }
};

// 判定の幅（秒）と点の割合
export const WINDOWS = { perfect: 0.055, good: 0.1, ok: 0.15 };
export const WEIGHTS = { perfect: 1, good: 0.7, ok: 0.4, miss: 0 };
export const JUDGE_LABELS = { perfect: 'ぴったり', good: 'いい', ok: 'おしい', miss: 'はずれ' };
export const MAX_SCORE = 1000000;

// 曲のステップ（16分音符の位置）を秒にする。裏拍の遅れ（swing）とわずかなずれは、エンジンの鳴らし方と同じ
export function eventTime(compiled, event) {
    const { song, stepSeconds } = compiled;
    const unit = song.swingUnit ?? 1;
    const swing = song.swing ?? 0;
    const beat = (event.start - unit) / (unit * 2);
    const swung = swing && Math.abs(beat - Math.round(beat)) < 1e-6 ? swing * unit * stepSeconds : 0;
    return event.start * stepSeconds + swung + (event.offset ?? 0);
}

export const songSeconds = (compiled) => compiled.length * compiled.stepSeconds;

// 区間ごとに、旋律の音を集める。旋律が休みの区間は、ベル（対旋律）を使う
function melodyEvents(compiled) {
    const main = compiled.song.melody ?? ['lead'];
    return compiled.sections.flatMap((section) => {
        const within = (e) => e.start >= section.start - 1e-6 && e.start < section.start + section.length - 1e-6;
        const own = compiled.events.filter((e) => within(e) && main.includes(e.part));
        return own.length ? own : compiled.events.filter((e) => within(e) && e.part === 'bell');
    });
}

const onGrid = (step, grid) => Math.abs(step / grid - Math.round(step / grid)) < 1e-6;

export function buildChart(compiled, level) {
    const rule = LEVEL_RULES[level] ?? LEVEL_RULES.normal;
    // 同じ位置の音（和音）は、いちばん高い音にまとめる
    const byStep = new Map();
    for (const event of melodyEvents(compiled)) {
        if (!onGrid(event.start, rule.grid)) continue;
        const found = byStep.get(event.start);
        if (!found || event.midi > found.midi) byStep.set(event.start, { start: event.start, midi: event.midi, time: eventTime(compiled, event) });
    }
    const picked = [];
    const fits = (time) => picked.every((note) => Math.abs(note.time - time) >= rule.gap);
    // 拍の頭の音を先に拾い、間を残りで埋める
    const candidates = [...byStep.values()].sort((a, b) => Number(!onGrid(a.start, 4)) - Number(!onGrid(b.start, 4)) || a.start - b.start);
    for (const note of candidates) if (fits(note.time)) picked.push(note);
    if (rule.drums) {
        // 旋律の間があく所は、太鼓（大太鼓・小太鼓）の拍で埋める。前奏は空けておく
        const intro = compiled.loopStart;
        for (const event of compiled.events) {
            if (event.start < intro || (event.drum !== 'kick' && event.drum !== 'snare') || !onGrid(event.start, 4)) continue;
            const time = eventTime(compiled, event);
            if (picked.every((note) => Math.abs(note.time - time) >= rule.gap * 2.5)) picked.push({ start: event.start, midi: null, time });
        }
    }
    picked.sort((a, b) => a.time - b.time);

    // レーン：前の音より高ければ右へ、低ければ左へ。端では折り返す
    const chart = [];
    let lane = 1;
    let midi = null;
    for (const note of picked) {
        if (note.midi === null) {
            lane = (lane + 2) % LANES;
        } else {
            if (midi !== null && note.midi !== midi) {
                const up = note.midi > midi;
                const move = Math.abs(note.midi - midi) >= 7 ? 2 : 1;
                let next = lane + (up ? move : -move);
                if (next >= LANES) next = LANES - 2;
                if (next < 0) next = 1;
                lane = next;
            }
            midi = note.midi;
        }
        chart.push({ time: note.time, lane });
        // 小節の頭は、ときどき2つ同時
        if (rule.chords && note.midi !== null && onGrid(note.start, compiled.stepsPerBar * 2)) {
            chart.push({ time: note.time, lane: (lane + 2) % LANES });
        }
    }
    return chart;
}

export function createState(chart) {
    return {
        chart,
        judged: chart.map(() => null),
        head: 0,            // ここより前は、すべて判定が済んでいる
        combo: 0,
        maxCombo: 0,
        counts: { perfect: 0, good: 0, ok: 0, miss: 0 },
        fast: 0,
        slow: 0,
        log: []
    };
}

function judge(state, index, result) {
    state.judged[index] = result;
    state.counts[result]++;
    state.combo = result === 'miss' ? 0 : state.combo + 1;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
}

// time までに押されなかった音を、はずれにする。はずれにした数を返す
export function advance(state, time) {
    let missed = 0;
    const { chart } = state;
    while (state.head < chart.length) {
        if (state.judged[state.head] === null) {
            if (chart[state.head].time + WINDOWS.ok >= time) break;
            judge(state, state.head, 'miss');
            missed++;
        }
        state.head++;
    }
    return missed;
}

// 押した。当たれば { index, result, delta }、当たる音がなければ null（何も減らない）
export function applyCommand(state, command) {
    if (command?.type !== 'tap' || !Number.isInteger(command.lane) || command.lane < 0 || command.lane >= LANES || !Number.isFinite(command.time)) return null;
    const { lane, time } = command;
    state.log.push({ type: 'tap', lane, time });
    advance(state, time);
    for (let i = state.head; i < state.chart.length; i++) {
        const note = state.chart[i];
        if (note.time - time > WINDOWS.ok) break;
        if (note.lane !== lane || state.judged[i] !== null) continue;
        const delta = time - note.time;
        const size = Math.abs(delta);
        if (size > WINDOWS.ok) continue;
        const result = size <= WINDOWS.perfect ? 'perfect' : size <= WINDOWS.good ? 'good' : 'ok';
        judge(state, i, result);
        if (result !== 'perfect') state[delta < 0 ? 'fast' : 'slow']++;
        return { index: i, result, delta };
    }
    return null;
}

export function replay(chart, log, until = Infinity) {
    const state = createState(chart);
    for (const command of log) applyCommand(state, command);
    advance(state, until);
    return state;
}

export function ratio(state) {
    if (!state.chart.length) return 0;
    const sum = Object.entries(state.counts).reduce((total, [key, count]) => total + WEIGHTS[key] * count, 0);
    return sum / state.chart.length;
}

export const scoreOf = (state) => Math.round(MAX_SCORE * ratio(state));
export const RANKS = [['S', 0.95], ['A', 0.85], ['B', 0.7], ['C', 0]];
export const rankOf = (value) => RANKS.find(([, border]) => value >= border)[0];
export const isFullCombo = (state) => state.chart.length > 0 && state.counts.miss === 0 && state.judged.every((r) => r !== null);

export const OFFSET_LIMIT = 300;
export const clampOffset = (ms) => (Number.isFinite(ms) ? Math.max(-OFFSET_LIMIT, Math.min(OFFSET_LIMIT, Math.round(ms))) : 0);

// ずれの調整：拍に合わせて押した時刻と拍の時刻の差（秒）のまん中の値を、ミリ秒で返す。少なすぎれば null
export function offsetFromTaps(diffs, needed = 6) {
    const usable = diffs.filter((d) => Number.isFinite(d) && Math.abs(d) <= 0.3).sort((a, b) => a - b);
    if (usable.length < needed) return null;
    const half = usable.length >> 1;
    const median = usable.length % 2 ? usable[half] : (usable[half - 1] + usable[half]) / 2;
    return clampOffset(median * 1000);
}
