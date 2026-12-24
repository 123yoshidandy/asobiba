/**
 * ミニゴルフの絵（SVG）
 * コースは courses.js のデータから描く。画面・タイトル・遊び方の図が、同じ部品を使う
 * 世界の座標は 160×100（長い辺が横）。縦持ちの画面では、全体を90度回して描く（rotate: true）
 * 見分け：色だけに頼らない。水＝青い波、砂＝点、斜面＝矢印（向きつき）、ブースター＝オレンジのシェブロン、風車＝回る羽根、
 *         壁＝茶色の縁。ボールは色と、中の形（丸・三角・四角・十字）で見分ける
 */

import { WORLD_W, WORLD_H, BALL_R, CUP_R, millAngle, parsePath } from './physics.js';
import { windPower } from './courses.js';

export const COLORS = ['#e2463d', '#3f7fe0', '#f3c53a', '#35a653'];
const VIEW_R = 2.1; // ボールの描く半径（当たりの半径 BALL_R より少し大きく、見やすくする）

const f = (v) => Math.round(v * 100) / 100;
const pointsOf = (poly) => poly.map(([x, y]) => `${f(x)},${f(y)}`).join(' ');
const pathD = (d) => parsePath(d).map(poly => `M${poly.map(([x, y]) => `${f(x)} ${f(y)}`).join(' L')} Z`).join(' ');

// ---- 地面の模様 ----

const defs = (id, def) => {
    const arrows = [...(def.slopes ?? []).map((s, i) => ({ key: `s${i}`, angle: (Math.atan2(s.ay, s.ax) * 180) / Math.PI, kind: 'slope' })),
        ...(def.boosters ?? []).map((b, i) => ({ key: `b${i}`, angle: (Math.atan2(b.dy, b.dx) * 180) / Math.PI, kind: 'boost' }))];
    return `<defs>
        <pattern id="${id}-sand" width="4" height="4" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".45" fill="#b99555"/><circle cx="3" cy="3" r=".35" fill="#b99555"/></pattern>
        <pattern id="${id}-wave" width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5 Q2 .5 4 2.5 T8 2.5" fill="none" stroke="#bfe3ff" stroke-width=".7"/></pattern>
        ${arrows.map(a => `<pattern id="${id}-${a.key}" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(${f(a.angle)})">
            <path d="M1.4 1.4 L3.9 3.5 L1.4 5.6" fill="none" stroke="${a.kind === 'boost' ? '#fff' : '#1f5230'}" stroke-width="${a.kind === 'boost' ? 1 : .8}" stroke-linecap="round" stroke-linejoin="round"/>
        </pattern>`).join('')}
    </defs>`;
};

// ---- コース ----

// コースの動かない部分（外枠・島・砂・水・斜面・ブースター・カップ・ティー）
// 風の札：矢印と数字。向きは台に合わせて回り、数字は読める向きのまま
function windMarkup(wind, rotate) {
    if (!wind) return '';
    const [x, y] = wind.at;
    const deg = f(Math.atan2(wind.ay, wind.ax) * 180 / Math.PI);
    return `<g class="mg-wind" transform="translate(${x} ${y})"><g${rotate ? ' transform="rotate(-90)"' : ''}>
        <rect x="-10" y="-5" width="20" height="10" rx="5" fill="#fff" opacity=".88"/>
        <g transform="translate(-4 0) rotate(${rotate ? Number(deg) + 90 : deg})"><path d="M-4 0 H3 M0.5 -2.5 L3.5 0 L0.5 2.5" fill="none" stroke="#1d5f8a" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></g>
        <text x="4.5" y="2.6" text-anchor="middle" font-size="7.5" font-weight="700" fill="#1d5f8a">${windPower(wind)}</text></g></g>`;
}

export function courseMarkup(def, id = 'h', rotate = false) {
    const outline = (Array.isArray(def.outline) ? def.outline : [def.outline]).map(pathD).join(' ');
    const islands = (def.islands ?? []).map(pathD);
    const ground = [outline, ...islands].join(' ');
    const sand = (def.sand ?? []).map(d => `<path class="mg-sand" d="${pathD(d)}"/><path d="${pathD(d)}" fill="url(#${id}-sand)"/>`).join('');
    const water = (def.water ?? []).map(d => `<path class="mg-water" d="${pathD(d)}"/><path d="${pathD(d)}" fill="url(#${id}-wave)"/>`).join('');
    const slopes = (def.slopes ?? []).map((s, i) => `<path class="mg-slope" d="${pathD(s.path)}"/><path d="${pathD(s.path)}" fill="url(#${id}-s${i})"/>`).join('');
    const boosters = (def.boosters ?? []).map((b, i) => `<path class="mg-boost" d="${pathD(b.path)}"/><path d="${pathD(b.path)}" fill="url(#${id}-b${i})"/>`).join('');
    const [cx, cy] = def.cup;
    const [tx, ty] = def.tee;
    return `${defs(id, def)}
        <path class="mg-rail-outer" d="${outline}"/>
        <path class="mg-rail" d="${outline}"/>
        <path class="mg-ground" fill-rule="evenodd" d="${ground}"/>
        ${sand}${slopes}${boosters}${water}
        ${islands.map(d => `<path class="mg-island" d="${d}"/>`).join('')}
        <circle class="mg-tee" cx="${tx}" cy="${ty}" r="3.4"/>
        <circle class="mg-cup-rim" cx="${cx}" cy="${cy}" r="${CUP_R + 0.9}"/>
        <circle class="mg-cup" cx="${cx}" cy="${cy}" r="${CUP_R}"/>
        <g${rotate ? ` transform="rotate(-90 ${cx} ${cy})"` : ''}><path class="mg-flag-pole" d="M${cx} ${cy} V${cy - 10}"/>
        <path class="mg-flag" d="M${cx} ${cy - 10} L${cx + 6} ${cy - 7.5} L${cx} ${cy - 5} Z"/></g>${windMarkup(def.wind, rotate)}`;
}

// 風車（羽根の向きは時計 clock の刻みで決まる）
export function millsMarkup(def, clock = 0) {
    return (def.mills ?? []).map((m, i) => {
        const deg = (millAngle(m, clock) * 180) / Math.PI;
        const arms = Array.from({ length: m.arms }, (_, k) => {
            const a = (k * 360) / m.arms;
            return `<g transform="rotate(${a} ${m.cx} ${m.cy})"><rect class="mg-blade" x="${m.cx}" y="${m.cy - 1}" width="${m.length}" height="2" rx=".8"/><rect class="mg-blade-tip" x="${m.cx + m.length - 4}" y="${m.cy - 1}" width="4" height="2" rx=".8"/></g>`;
        }).join('');
        return `<g class="mill" data-mill="${i}" transform="rotate(${f(deg)} ${m.cx} ${m.cy})">${arms}</g><circle class="mg-hub" cx="${m.cx}" cy="${m.cy}" r="2.4"/>`;
    }).join('');
}

// ボールの中の印（色だけでなく形でも見分ける：丸・三角・四角・十字）
const markShape = (color) => ['<circle r=".75"/>', '<path d="M0 -1 L.95 .7 L-.95 .7 Z"/>', '<rect x="-.75" y="-.75" width="1.5" height="1.5"/>', '<path d="M-1 -.3 H-.3 V-1 H.3 V-.3 H1 V.3 H.3 V1 H-.3 V.3 H-1 Z"/>'][color % 4];

// ボール1つ（transform で動かす）。balls: [{ color, x, y, holed, current }]
export function ballMarkup(b, seat = b.color, unrotate = false) {
    if (b.holed) return '';
    const ring = b.current ? `<circle class="mg-ball-turn" r="${VIEW_R + 1.6}"/>` : '';
    return `<g class="ball${b.current ? ' current' : ''}" data-seat="${seat}" transform="translate(${f(b.x)} ${f(b.y)})">
        ${ring}<circle class="mg-ball-shadow" cx=".5" cy=".7" r="${VIEW_R}"/><circle class="mg-ball c${b.color}" r="${VIEW_R}" fill="${COLORS[b.color]}"/>
        <g class="mg-ball-mark${b.color === 2 ? ' dark' : ''}"${unrotate ? ' transform="rotate(-90)"' : ''}>${markShape(b.color)}</g></g>`;
}

// 人の欄に出す、ボールの小さな絵（色と形）
export const markSvg = (color, px = 18) => `<svg class="mark-svg" viewBox="-3 -3 6 6" width="${px}" height="${px}" aria-hidden="true"><circle class="mg-ball c${color}" r="2.6" fill="${COLORS[color]}"/><g class="mg-ball-mark${color === 2 ? ' dark' : ''}" transform="scale(1.5)">${markShape(color)}</g></svg>`;

export const ballsMarkup = (balls, unrotate = false) => balls.map((b, i) => ballMarkup(b, b.seat ?? i, unrotate)).join('');

// ねらいの矢印：ボール (x, y) から角度 angle の向きへ、強さ power に応じた長さ。hint なら金色の破線
export function aimMarkup(aim) {
    if (!aim) return '';
    const { x, y, angle, power } = aim;
    const len = 8 + power * 46;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    const ex = x + ux * len;
    const ey = y + uy * len;
    const head = 4.2;
    const lx = ex - ux * head - uy * head * 0.6;
    const ly = ey - uy * head + ux * head * 0.6;
    const rx = ex - ux * head + uy * head * 0.6;
    const ry = ey - uy * head - ux * head * 0.6;
    const cls = aim.hint ? 'mg-aim hint' : 'mg-aim';
    const pull = aim.pull ? `<path class="mg-pull" d="M${f(x)} ${f(y)} L${f(x - ux * aim.pull)} ${f(y - uy * aim.pull)}"/>` : '';
    return `${pull}<path class="${cls}" d="M${f(x + ux * (VIEW_R + 1))} ${f(y + uy * (VIEW_R + 1))} L${f(ex)} ${f(ey)}"/><path class="${cls} head" d="M${f(lx)} ${f(ly)} L${f(ex)} ${f(ey)} L${f(rx)} ${f(ry)}"/>`;
}

// ---- 全体 ----

// 世界の座標を、縦持ち（rotate）なら90度回して画面に置く変換
export const worldTransform = (rotate) => (rotate ? `translate(${WORLD_H} 0) rotate(90)` : '');
export const viewBoxOf = (rotate) => (rotate ? `0 0 ${WORLD_H} ${WORLD_W}` : `0 0 ${WORLD_W} ${WORLD_H}`);

/**
 * 画面の <svg> に、コースを描く（動かない部分と、風車・ボール・ねらいを入れる層）
 * 風車・ボール・ねらいは、あとから updateMills・updateBalls・updateAim で更新する
 */
export function drawCourse(svg, def, { rotate = false, id = 'h' } = {}) {
    svg.setAttribute('viewBox', viewBoxOf(rotate));
    svg.dataset.rotate = rotate ? '1' : '0';
    svg.innerHTML = `<g class="world" transform="${worldTransform(rotate)}">
        <g class="layer-course">${courseMarkup(def, id, rotate)}</g>
        <g class="layer-mills"></g><g class="layer-aim"></g><g class="layer-balls"></g></g>`;
}

export function updateMills(svg, def, clock) {
    const layer = svg.querySelector('.layer-mills');
    if (layer) layer.innerHTML = millsMarkup(def, clock);
}

// 風車の羽根の向きだけを変える（描き直さない）
export function turnMills(svg, def, clock) {
    svg.querySelectorAll('.mill').forEach(el => {
        const m = def.mills?.[Number(el.dataset.mill)];
        if (m) el.setAttribute('transform', `rotate(${f((millAngle(m, clock) * 180) / Math.PI)} ${m.cx} ${m.cy})`);
    });
}

export function updateBalls(svg, balls) {
    const layer = svg.querySelector('.layer-balls');
    if (layer) layer.innerHTML = ballsMarkup(balls, svg.dataset.rotate === '1');
}

// ボール（席 seat）を (x, y) に動かす
export function moveBall(svg, seat, x, y) {
    const el = svg.querySelector(`.layer-balls .ball[data-seat="${seat}"]`);
    if (el) el.setAttribute('transform', `translate(${f(x)} ${f(y)})`);
}

export function updateAim(svg, aim) {
    const layer = svg.querySelector('.layer-aim');
    if (layer) layer.innerHTML = aimMarkup(aim);
}

// 画面上の点（clientX, clientY）を、世界の座標にする。変換できなければ null
export function toWorld(svg, clientX, clientY) {
    const world = svg.querySelector('.world');
    const ctm = world?.getScreenCTM();
    if (!ctm) return null;
    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const p = point.matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
}

/**
 * 図やタイトルに使う、完成した <svg> の文字列
 *   balls: [{ color, x, y, current }]、aim：ねらいの矢印、clock：風車の時計、px：幅（高さは比で決まる）
 *   viewBox を渡すと、その範囲だけを切り出す（"x y w h"）
 */
export function courseSvg(def, { balls = [], aim = null, clock = 0, px = 160, viewBox = null, id = 'h', extra = '', rotate = false } = {}) {
    const box = viewBox ?? viewBoxOf(rotate);
    const [, , w, h] = box.split(' ').map(Number);
    return `<svg class="course-svg" viewBox="${box}" width="${px}" height="${f((px * h) / w)}" aria-hidden="true">
        <g class="world" transform="${worldTransform(rotate)}">${courseMarkup(def, id, rotate)}${millsMarkup(def, clock)}${extra}${aimMarkup(aim)}${ballsMarkup(balls, rotate)}</g></svg>`;
}

export { WORLD_W, WORLD_H, BALL_R, VIEW_R };
