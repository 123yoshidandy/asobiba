/**
 * 車・道・札の絵（HTML と CSS と SVG）。車は数字で見分けるので、色が分からなくても遊べる
 * 道は SVG、車と標識は上に重ねた HTML のマス（文字が画面の大きさで縮まない）
 */

import { TRACKS, LAP, nextCorner } from './track.js';

const attr = (text) => String(text).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
export const carHtml = (seat, cls = '', name = '') => `<span class="car c${seat} ${cls}" role="img" aria-label="${attr(name || `${seat + 1}番の車`)}">${seat + 1}</span>`;

const W = 44;
const H = 40;
const range = (from, to) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => (from < to ? from + i : from - i));

// 1周の道。8×6 のマス目を一筆で回り、左の列を上ってスタートに戻る。順に [列, 行]
const LOOP = [
    ...range(0, 7).map(x => [x, 0]),
    ...range(1, 4).flatMap(y => (y % 2 ? range(7, 1) : range(1, 7)).map(x => [x, y])),
    ...range(7, 0).map(x => [x, 5]),
    ...range(4, 1).map(y => [0, y])
];

const center = ([x, y]) => [x * W + W / 2, y * H + H / 2];
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const toward = (a, b, len) => {
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [a[0] + (b[0] - a[0]) / d * len, a[1] + (b[1] - a[1]) / d * len];
};
const pt = (p) => `${+p[0].toFixed(1)} ${+p[1].toFixed(1)}`;

// 曲がる所を丸めた道の形
function roadPath(pts, closed) {
    const n = pts.length;
    let d = '';
    pts.forEach((p, i) => {
        const end = !closed && (i === 0 || i === n - 1);
        const prev = pts[(i + n - 1) % n];
        const next = pts[(i + 1) % n];
        const straight = !end && (prev[0] === next[0] || prev[1] === next[1]);
        const head = d ? 'L' : 'M';
        if (end || straight) d += `${head}${pt(p)}`;
        else d += `${head}${pt(toward(p, prev, 16))}Q${pt(p)} ${pt(toward(p, next, 16))}`;
    });
    return closed ? `${d}Z` : d;
}

// a から b へ進む向きに直交して置いた線（a と b の境目）
function cross(a, b, half, attrs) {
    const m = mid(a, b);
    const dx = Math.sign(b[0] - a[0]);
    const dy = Math.sign(b[1] - a[1]);
    return `<path d="M${pt([m[0] - dy * half, m[1] + dx * half])}L${pt([m[0] + dy * half, m[1] - dx * half])}" ${attrs}/>`;
}

const angle = (a, b) => Math.round(Math.atan2(b[1] - a[1], b[0] - a[0]) * 180 / Math.PI);

// ゴール線（市松模様）
function goalLine(a, b) {
    const m = mid(a, b);
    const squares = range(0, 5).map(i => `<rect x="${i % 2 ? 0 : -5}" y="${-15 + i * 5}" width="5" height="5" fill="#14141c"/>`).join('');
    return `<g transform="translate(${pt(m)}) rotate(${angle(a, b)})"><rect x="-5" y="-15" width="10" height="30" fill="#fff"/>${squares}</g>`;
}

/**
 * 道の一区切り。path はマスの位置の並び、corners は { 並びの番号: 限り }
 * cars はマスごとの車の HTML、ahead は黄色い線を引く区間 [from, 角の番号]
 */
function roadHtml({ path, cols, rows, closed = false, corners = {}, cars = [], aim = null, ahead = null, goal = null, cls = '' }) {
    const n = path.length;
    const pts = path.map(center);
    const at = (i) => pts[((i % n) + n) % n];
    const has = (i) => closed || (i >= 0 && i < n);
    const d = roadPath(pts, closed);
    let marks = '';
    for (const key of Object.keys(corners)) {
        const i = Number(key);
        const from = has(i - 1) ? mid(at(i - 1), at(i)) : at(i);
        const to = has(i + 1) ? mid(at(i), at(i + 1)) : at(i);
        marks += `<path d="M${pt(from)}L${pt(at(i))}L${pt(to)}" fill="none" stroke="#8e3b45" stroke-width="29"/>`;
    }
    for (let i = 0; i < n; i++) {
        if (has(i + 1)) marks += cross(at(i), at(i + 1), 14.5, 'stroke="rgba(255,255,255,.28)" stroke-width="1"');
        const straight = has(i - 1) && has(i + 1) && (at(i - 1)[0] === at(i + 1)[0] || at(i - 1)[1] === at(i + 1)[1]);
        if (straight && i % 3 === 2 && !corners[i]) {
            marks += `<path transform="translate(${pt(at(i))}) rotate(${angle(at(i), at(i + 1))})" d="M-4 -6L3 0L-4 6" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="2.5" stroke-linecap="round"/>`;
        }
    }
    for (const key of Object.keys(corners)) {
        const i = Number(key);
        if (has(i - 1)) marks += cross(at(i - 1), at(i), 17, 'stroke="#ff5a5f" stroke-width="4"');
    }
    if (goal !== null) marks += goalLine(at(goal - 1), at(goal));
    if (ahead) {
        const [from, to] = ahead;
        const way = [];
        for (let i = from; i % n !== to; i++) way.push(at(i));
        way.push(mid(at(to - 1), at(to)));
        marks += `<path d="M${way.map(pt).join('L')}" fill="none" stroke="#ffc94d" stroke-width="3" stroke-dasharray="6 5" stroke-linejoin="round"/>`;
    }
    const squares = path.map(([x, y], i) => {
        const limit = corners[i];
        const sign = limit ? `<span class="sign ${ahead && ahead[1] === i ? 'next' : ''}" role="img" aria-label="曲がり角、限り${limit}">${limit}</span>` : '';
        return `<div class="sq ${limit ? 'corner' : ''} ${aim === i ? 'aim' : ''}" style="grid-area:${y + 1}/${x + 1}">${sign}${cars[i] ?? ''}</div>`;
    }).join('');
    const curb = `<path d="${d}" fill="none" stroke="#e8e2d4" stroke-width="34" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="#474854" stroke-width="29" stroke-linejoin="round"/>`;
    return `<div class="road ${cls}" style="--cols:${cols};--rows:${rows}"><svg viewBox="0 0 ${cols * W} ${rows * H}" preserveAspectRatio="none" aria-hidden="true">${curb}${marks}</svg>${squares}</div>`;
}

export function trackHtml(course, players, aim = null, you = null) {
    const cars = [];
    // 自分の車は最後に描く（いちばん手前）
    [...players].sort((a, b) => (a.id === you) - (b.id === you)).forEach(p => {
        const i = p.progress % LAP;
        cars[i] = (cars[i] ?? '') + carHtml(p.id, p.id === you ? 'me' : '', p.id === you ? 'あなたの車' : p.name);
    });
    const corners = Object.fromEntries(TRACKS[course].corners.map(c => [c.at, c.limit]));
    let ahead = null;
    if (you !== null) {
        const from = players[you].progress;
        ahead = [from % LAP, (from + nextCorner(course, from).distance) % LAP];
    }
    return roadHtml({ path: LOOP, cols: 8, rows: 6, closed: true, corners, cars, ahead, aim: aim === null ? null : aim % LAP, goal: 0, cls: 'track' });
}

// まっすぐな4マス（遊び方の図）。from は1周の中のマス
export function stripHtml(course, from, cars = {}) {
    const corners = {};
    for (const c of TRACKS[course].corners) if (c.at >= from && c.at < from + 4) corners[c.at - from] = c.limit;
    return roadHtml({ path: range(0, 3).map(x => [x, 0]), cols: 4, rows: 1, corners, cars: range(0, 3).map(i => cars[i] ?? ''), cls: 'strip' });
}

// タイトルの絵：道の折り返し
export function sceneHtml() {
    const path = [...range(0, 5).map(x => [x, 0]), ...range(5, 0).map(x => [x, 1])];
    const cars = [];
    cars[2] = carHtml(2);
    cars[3] = carHtml(1);
    cars[8] = carHtml(0, 'me');
    return roadHtml({ path, cols: 6, rows: 2, corners: { 5: 4 }, cars, goal: 1, cls: 'scene' });
}
