/**
 * 指揮（手で出撃する）の画面：相手を選ぶ → 兵種を選んで盤の高さを押す → まとめ
 * 対戦の再生は main.js が受け持つ。ここは、始める前の選択、兵種のボタン、盤を押したときの出撃、終わったあとのまとめ
 */

import { ARMS, ARM_TYPES } from './arms.js';
import { armSvg } from './art.js';
import { CPU_LEVELS, cpuTactic, cpuTacticsOf, normalizeLevel } from './cpu-tactics.js';
import { STAGES, stageById, loadProgress, isOpen } from './stages.js';
import { orderSpawn, createCommandBattle, spendable } from './command.js';
import { loadMarks, stageOfFoe } from './command-marks.js';
import { normalizeTactic } from './rules.js';
import { observe, summarize } from './report.js';
import { rememberFlow } from './flow.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GUIDE = '兵種を選んで、盤の高さを押す';
export const SPEEDS = [0.5, 1];

// 相手の id（level:強さ・stage:ステージ）から { id, name, tactic }。分からなければ「ふつう」
export function foeOf(id, progress = loadProgress()) {
    const [kind, key] = String(id).split(':');
    if (kind === 'stage') {
        const stage = stageById(key);
        if (stage && isOpen(progress, stage.no - 1)) return { id, name: stage.who, tactic: stage.tactic };
    }
    const level = normalizeLevel(kind === 'level' ? key : 'sample');
    return { id: `level:${level}`, name: CPU_LEVELS.find((l) => l.id === level).label, tactic: cpuTactic(level) };
}

// 対戦の相手の戦術から、相手の id。分からなければ null
export function foeIdOf(tactic) {
    const stage = stageOfFoe(tactic);
    if (stage) return `stage:${stage}`;
    const key = (t) => JSON.stringify(normalizeTactic(t));
    const target = key(tactic);
    const level = CPU_LEVELS.find((l) => cpuTacticsOf(l.id).some((t) => key(t) === target));
    return level ? `level:${level.id}` : null;
}

/**
 * deps: { start(choice), settings(), save(changes), myTactic(), options(), run(), refresh(), toBoardY(clientY), sound(name) }
 */
export function createCommandScreen({ start, settings, save, myTactic, options, run, refresh, toBoardY, sound }) {
    let selected = 'infantry';
    let messageTimer = null;

    const speed = () => (SPEEDS.includes(settings().commandSpeed) ? settings().commandSpeed : SPEEDS[0]);

    function renderSetup() {
        const progress = loadProgress();
        const current = foeOf(settings().commandFoe, progress).id;
        const option = (value, label) => `<option value="${value}"${value === current ? ' selected' : ''}>${esc(label)}</option>`;
        const marked = loadMarks(); // 手伝いなしで勝った相手
        const stages = STAGES.filter((s, i) => isOpen(progress, i)).map((s) => option(`stage:${s.id}`, `${marked.includes(s.id) ? '✓ ' : ''}${s.no}. ${s.title}`)).join('');
        $('command-foe').innerHTML = `<optgroup label="組み込み">${CPU_LEVELS.map((l) => option(`level:${l.id}`, l.label)).join('')}</optgroup><optgroup label="勝ち抜きの相手">${stages}</optgroup>`;
        $('command-tactic').innerHTML = options();
        $('command-help').setAttribute('aria-pressed', String(settings().commandHelp === true));
        $('command-help').textContent = settings().commandHelp === true ? '手伝い：入' : '手伝い：切';
    }

    function open() {
        renderSetup();
        $('command-dialog').showModal();
    }

    // 今の選びで始める。「もう一度」は、終わった対戦の相手（foeId）・戦術・手伝い（same）にする
    function begin(foeId, same) {
        const foe = foeOf(foeId ?? settings().commandFoe);
        start({ foe, tactic: myTactic(), help: settings().commandHelp === true, ...same, speed: speed() });
    }

    function say(text, bad = false) {
        const el = $('command-msg');
        el.textContent = text;
        el.classList.toggle('warn', bad);
        clearTimeout(messageTimer);
        if (text !== GUIDE) messageTimer = setTimeout(() => say(GUIDE), 1800);
    }

    // 兵種のボタンの、今出せるか。変わったときだけ書き換える
    function update() {
        const current = run();
        if (current?.mode !== 'command') return;
        const dropped = current.battle.dropped ?? [];
        if (dropped.length > (current.toldDropped ?? 0)) {
            current.toldDropped = dropped.length;
            say(`${ARMS[dropped.at(-1).type].name}は、出口が味方でふさがって出せなかった`, true);
        }
        const money = spendable(current.battle, current.record.manual);
        for (const button of $('command-units').children) {
            const poor = ARMS[button.dataset.type].cost > money;
            if (button.classList.contains('poor') !== poor) button.classList.toggle('poor', poor);
        }
    }

    // 対戦の画面を、指揮か観るだけかに合わせる
    function show(current) {
        const commanding = current.mode === 'command';
        $('screen-game').classList.toggle('commanding', commanding);
        $('command-panel').hidden = !commanding;
        if (!commanding) return;
        for (const b of $('command-speed').children) b.setAttribute('aria-checked', String(Number(b.dataset.speed) === current.speed));
        say(current.paused ? '一時停止中。▶ で再開' : GUIDE);
        current.toldDropped = current.battle.dropped?.length ?? 0; // 続きからで早送りした分は、知らせない
        update();
    }

    // 一時停止を切り替えたときの知らせ
    function paused(current) {
        if (current.mode === 'command') say(current.paused ? '一時停止中。▶ で再開' : GUIDE);
    }

    function tap(event) {
        const current = run();
        if (current?.mode !== 'command' || current.battle.over) return;
        const y = toBoardY(event.clientY);
        const result = orderSpawn(current.battle, current.record.manual, selected, y);
        if (!result.ok) { say(result.reason, true); sound('error'); return; }
        say(current.paused ? `${ARMS[selected].name}は、再開すると出ます` : `${ARMS[selected].name}を出撃`);
        sound('place');
        update();
        refresh();
    }

    function select(type) {
        selected = type;
        for (const b of $('command-units').children) b.setAttribute('aria-pressed', String(b.dataset.type === type));
    }

    // 終わったあとのまとめ（出した兵種と数・お金の余り・負けた理由）
    function summaryMarkup(record, foe) {
        const battle = createCommandBattle(record);
        const tally = observe(record, battle);
        rememberFlow(record, tally.flow);
        const spawned = ARM_TYPES.filter((t) => tally.ownSpawns[t] > 0).map((t) => `${ARMS[t].name} ${tally.ownSpawns[t]}`).join('、');
        const { lines, mix } = summarize([tally], { rules: [] }, { manual: true });
        return `<h3 class="list-head">出した兵器</h3><p class="stage-mix">${spawned || 'なし'}</p>
            <p class="note">お金の余り：最後 ${battle.sides[0].money}・平均 ${tally.money}</p>
            <ul class="stage-report">${lines.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
            <h3 class="list-head">${esc(foe)}が出した兵器</h3>
            <p class="stage-mix">${mix.map((m) => `<span>${esc(ARMS[m.type].name)} ${m.percent}%</span>`).join('') || '<span>なし</span>'}</p>`;
    }

    $('command-units').innerHTML = ARM_TYPES.map((type) => `<button type="button" data-type="${type}" aria-pressed="${type === selected}" aria-label="${ARMS[type].name} ${ARMS[type].cost}">
        ${armSvg(type, 0, { size: 24 })}<b>${esc(ARMS[type].short)}</b><small>${ARMS[type].cost}</small></button>`).join('');
    $('command-units').addEventListener('click', (event) => {
        const b = event.target.closest('[data-type]');
        if (!b) return;
        select(b.dataset.type);
        say(`${ARMS[selected].name}：${ARMS[selected].note}`);
        sound('select');
    });
    $('command-speed').addEventListener('click', (event) => {
        const b = event.target.closest('[data-speed]');
        const current = run();
        if (!b || !current) return;
        current.speed = Number(b.dataset.speed);
        save({ commandSpeed: current.speed });
        for (const other of $('command-speed').children) other.setAttribute('aria-checked', String(other === b));
        sound('select');
    });
    $('board').addEventListener('pointerdown', tap);
    $('command-foe').addEventListener('change', (e) => { save({ commandFoe: e.target.value }); sound('select'); });
    $('command-tactic').addEventListener('change', (e) => { save({ tactic: e.target.value }); sound('select'); });
    $('command-help').addEventListener('click', () => { save({ commandHelp: settings().commandHelp !== true }); renderSetup(); sound('select'); });
    $('command-start').addEventListener('click', () => { $('command-dialog').close(); begin(); });
    $('command-close').addEventListener('click', () => { $('command-dialog').close(); sound('cancel'); });

    return { open, begin, show, paused, update, summaryMarkup, speed };
}
