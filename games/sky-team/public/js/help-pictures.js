/**
 * 遊び方の図：操縦席と同じ部品（ダイス・置き場・軸と速度の計器・進入路のマス）で、小さな場面を描く（docs/help-pictures.md）
 * 遊び方は help.js の文字列なので、pic(名前) が HTML の文字列を返し、help.js の中に直接入れる
 *   場面：turn / axis / engine / radio / gear / coffee / lose / landing
 */

import { PILOT, COPILOT, AXIS_LIMIT, BASE_BLUE, BASE_ORANGE, MAX_COFFEE, BRAKE_VALUES } from './rules.js';

// main.js の dieSvg と同じ（main.js は読み込むと画面を作り始めるので、ここに写す）
function die(value, seat, extra = '') {
    const pips = {
        1: [[12, 12]], 2: [[7, 7], [17, 17]], 3: [[7, 7], [12, 12], [17, 17]], 4: [[7, 7], [17, 7], [7, 17], [17, 17]],
        5: [[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]], 6: [[7, 6], [17, 6], [7, 12], [17, 12], [7, 18], [17, 18]]
    }[value] ?? [];
    return `<svg class="die die-${seat === PILOT ? 'p' : 'c'} ${extra}" viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="5"/>${pips.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.2"/>`).join('')}</svg>`;
}
// main.js の planeSvgPath と同じ（横から見た飛行機）
const planePath = (body, accent) => `<path d="M2 14 Q2 9 10 9 L46 9 Q58 9 60 14 Q58 18 46 18 L10 18 Q4 18 2 14Z" fill="${body}"/>
    <path d="M22 13 L36 13 L28 28 L22 28Z" fill="${accent}"/><path d="M4 10 L2 0 L8 0 L14 10Z" fill="${accent}"/>`;

// 置き場（main.js の slotHtml と同じクラス。押せないように span にする）
//   inner：{ die: [目, 席] } でダイス、'lamp' で出した印、文字なら置ける目
const slot = (owner, inner = '', extra = '') => {
    const state = inner?.die ? 'filled' : inner === 'lamp' ? 'done' : '';
    const body = inner?.die ? die(inner.die[0], inner.die[1], 'placed') : inner === 'lamp' ? '<span class="lamp"></span>' : `<span class="need">${inner}</span>`;
    return `<span class="slot own-${owner} ${state} ${extra}">${body}</span>`;
};
// 軸の計器（main.js の renderCockpit と同じ形）
const axisGauge = (axis) => {
    const marks = [-3, -2, -1, 0, 1, 2, 3].map(v => `<span class="tick${v === axis ? ' on' : ''}${Math.abs(v) === AXIS_LIMIT ? ' danger' : ''}">${Math.abs(v) === AXIS_LIMIT ? '×' : ''}</span>`).join('');
    const label = axis > 0 ? `機長側に${axis}` : axis < 0 ? `副操縦士側に${-axis}` : '水平';
    return `<div class="gauge"><span class="g-label">軸 <b>${label}</b></span><div class="axis-gauge" style="--tilt:${axis * -9}deg"><div class="ticks">${marks}</div><svg class="horizon" viewBox="0 0 80 14" aria-hidden="true"><path d="M2 7h76M34 7l6-5 6 5" /></svg></div></div>`;
};
// 速度の計器（blue・orange：帯の境、brake：ブレーキの値）
const speedGauge = (speed, { blue = BASE_BLUE, orange = BASE_ORANGE, brake = 0 } = {}) => {
    const marks = Array.from({ length: 11 }, (_, i) => i + 2).map(v => {
        const zone = v <= blue ? 'z0' : v <= orange ? 'z1' : 'z2';
        return `<span class="sp ${zone}${v === speed ? ' on' : ''}${v < brake ? ' brake' : ''}">${v}</span>`;
    }).join('');
    return `<div class="gauge"><span class="g-label">速度 <b>${speed}</b></span><div class="speed-gauge">${marks}</div></div>`;
};
// 進入路のマス（planes：マスごとの飛行機の数、here：自分のいるマス、hit：✕を付けるマスの番号、ng：進めないマス）
const track = (planes, { here = 0, hit = null, ng = null, airport = null } = {}) => `<div class="track pic-track"><div class="cells" style="--n:${planes.length}">${planes.map((n, i) => {
    const traffic = Array.from({ length: n }, (_, k) => `<span class="traffic${hit === i && k === 0 ? ' pic-gone' : ''}"></span>`).join('');
    return `<div class="cell${i === here ? ' here' : ''}${i === airport ? ' airport' : ''}${i === ng ? ' pic-ngcell' : ''}"><span class="cell-no">${i === airport ? '空港' : i - here}</span><span class="cell-planes">${traffic}</span>${i === here ? `<svg class="me-plane" viewBox="0 0 62 30" aria-hidden="true">${planePath('#eef3fb', '#3b6fb6')}</svg>` : ''}</div>`;
}).join('')}</div></div>`;

const cups = (n) => `<span class="cups">${Array.from({ length: MAX_COFFEE }, (_, i) => `<span class="cup${i < n ? ' full' : ''}"></span>`).join('')}</span>`;
const arrow = '<span class="pic-arrow" aria-hidden="true">→</span>';
const note = (text) => `<span class="pic-note">${text}</span>`;
const row = (body) => `<div class="pic-row">${body}</div>`;
const caption = (lines) => `<div class="pic-cap">${lines.map(line => `<div>${line}</div>`).join('')}</div>`;
const inline = (value, seat) => die(value, seat, 'pic-inline');

const SCENES = {
    // 1回の流れ：4個ずつ振り、交互に1個ずつ置く
    turn: () => `<div class="pic pic-stack">
        ${row(`${note('機長')}${[2, 3, 5, 6].map(v => die(v, PILOT)).join('')}`)}
        ${row(`${note('副操縦士')}${[1, 3, 4, 6].map(v => die(v, COPILOT)).join('')}`)}
        ${caption(['交互に1個ずつ置く（奇数の回は機長から）', '軸とエンジンには毎回2人とも1個ずつ'])}</div>`,

    // 軸：2人の目の差だけ、高い目の側へ傾く
    axis: () => `<div class="pic pic-stack"><div class="instrument pic-inst">${slot('p', { die: [5, PILOT] })}${axisGauge(2)}${slot('c', { die: [3, COPILOT] })}</div>${caption([
        `${inline(5, PILOT)} − ${inline(3, COPILOT)} = 2 → 機長側に2傾く`,
        `× の${AXIS_LIMIT}に届くと墜落`
    ])}</div>`,

    // エンジン：合計が速度。青以下 0・橙以下 1・橙より上 2マス
    engine: () => `<div class="pic pic-stack"><div class="instrument pic-inst">${slot('p', { die: [4, PILOT] })}${speedGauge(9)}${slot('c', { die: [5, COPILOT] })}</div>${caption([
        `${inline(4, PILOT)} + ${inline(5, COPILOT)} = 速度9`,
        `<i class="pic-z z0"></i>${BASE_BLUE}以下 0　<i class="pic-z z1"></i>${BASE_ORANGE}以下 1　<i class="pic-z z2"></i>上 2マス`,
        '→ 9 なので2マス進む'
    ])}</div>`,

    // 無線：目の数だけ先のマス（1なら今いるマス）の飛行機を1機消す
    radio: () => `<div class="pic">${slot('p', { die: [3, PILOT] })}${arrow}${track([0, 1, 2, 0, 1], { hit: 2 })}${caption([
        `${inline(3, PILOT)} → 2マス先の飛行機を1機消す`,
        `${inline(1, PILOT)} なら今いるマス`
    ])}</div>`,

    // 着陸装置とフラップ
    gear: () => `<div class="pic pic-stack">
        ${row(`${note('着陸装置')}${slot('p', 'lamp')}${slot('p', { die: [4, PILOT] })}${slot('p', '5-6')}<span class="pic-note">青 ${BASE_BLUE + 1} → ${BASE_BLUE + 2}</span>`)}
        ${row(`${note('フラップ')}${slot('c', 'lamp')}${slot('c', '2-3')}${slot('c', '4-5', 'pic-ng')}${slot('c', '5-6')}`)}
        ${caption(['着陸装置は目が合えば、どれからでも', 'フラップは上から順。次は 2-3 だけ（✕ は置けない）'])}</div>`,

    // コーヒー：1杯につき目を1変える
    coffee: () => `<div class="pic">${die(3, PILOT)}${cups(2)}${arrow}${die(5, PILOT)}${caption([
        'コーヒー2杯で 3 → 5',
        `どの目でも置くと1杯（${MAX_COFFEE}杯まで）`
    ])}</div>`,

    // 負け：飛行機の残ったマスから進む
    lose: () => `<div class="pic">${track([1, 0, 1], { ng: 1 })}${caption([
        '今のマスに飛行機が残ったまま',
        '進むと負け（✕）'
    ])}</div>`,

    // 着陸：すべてそろえば勝ち
    landing: () => `<div class="pic pic-stack">
        ${row(`${note('着陸装置')}${slot('p', 'lamp')}${slot('p', 'lamp')}${slot('p', 'lamp')}`)}
        ${row(`${note('フラップ')}${slot('c', 'lamp')}${slot('c', 'lamp')}${slot('c', 'lamp')}${slot('c', 'lamp')}`)}
        <div class="instrument pic-inst">${axisGauge(0)}${speedGauge(5, { blue: BASE_BLUE + 3, orange: BASE_ORANGE + 4, brake: BRAKE_VALUES.at(-1) })}</div>
        ${caption([`軸が水平・速度5がブレーキ${BRAKE_VALUES.at(-1)}より小さい（赤い線）`, '空港にいて、飛行機が残っていなければ着陸'])}</div>`
};

export const pic = (name) => SCENES[name]();
