/**
 * 顔の部品・質問の一覧・顔の SVG（DOM に依存しない）
 * 質問にするのは、髪の色・髪型・帽子・めがね・服の色・持ち物だけ。肌の色は見た目の違いで、質問にしない
 */

import { shuffle } from './random.js';

export const FACE_COUNT = 24;

export const ATTRIBUTES = {
    color: ['black', 'brown', 'gold', 'white'],
    style: ['short', 'long', 'curly', 'bun'],
    hat: ['none', 'none', 'cap', 'knit'],
    glasses: ['none', 'none', 'round', 'square'],
    shirt: ['red', 'blue', 'green', 'yellow'],
    item: ['none', 'muffler', 'bandage', 'badge']
};

const q = (id, attr, values, text, chip) => ({ id, attr, values, text, chip });

export const GROUPS = [
    { id: 'color', label: '髪の色', questions: [
        q('black', 'color', ['black'], '髪は黒？', '黒'), q('brown', 'color', ['brown'], '髪は茶色？', '茶'),
        q('gold', 'color', ['gold'], '髪は金色？', '金'), q('white', 'color', ['white'], '髪は白い？', '白')] },
    { id: 'style', label: '髪型', questions: [
        q('short', 'style', ['short'], '髪はみじかい？', 'みじかい'), q('long', 'style', ['long'], '髪はながい？', 'ながい'),
        q('curly', 'style', ['curly'], '髪はくるくる？', 'くるくる'), q('bun', 'style', ['bun'], 'おだんご頭？', 'おだんご')] },
    { id: 'hat', label: '帽子', questions: [
        q('hat', 'hat', ['cap', 'knit'], '帽子をかぶってる？', 'かぶってる'), q('cap', 'hat', ['cap'], 'つばのある帽子？', 'つば付き'),
        q('knit', 'hat', ['knit'], 'ニット帽？', 'ニット帽')] },
    { id: 'glasses', label: 'めがね', questions: [
        q('glasses', 'glasses', ['round', 'square'], 'めがねをかけてる？', 'かけてる'), q('round', 'glasses', ['round'], '丸いめがね？', '丸い'),
        q('square', 'glasses', ['square'], '四角いめがね？', '四角い')] },
    { id: 'shirt', label: '服', questions: [
        q('red', 'shirt', ['red'], '服は赤？', '赤'), q('blue', 'shirt', ['blue'], '服は青（しま）？', '青しま'),
        q('green', 'shirt', ['green'], '服は緑（ぎざぎざ）？', '緑ぎざ'), q('yellow', 'shirt', ['yellow'], '服は黄（水玉）？', '黄水玉')] },
    { id: 'item', label: '持ち物', questions: [
        q('item', 'item', ['muffler', 'bandage', 'badge'], '持ち物がある？', 'ある'), q('muffler', 'item', ['muffler'], 'マフラーをしてる？', 'マフラー'),
        q('bandage', 'item', ['bandage'], 'ばんそうこうがある？', 'ばんそうこう'), q('badge', 'item', ['badge'], '星のバッジがある？', '星バッジ')] }
];

export const QUESTIONS = GROUPS.flatMap(g => g.questions);
const BY_ID = new Map(QUESTIONS.map(x => [x.id, x]));
export const question = (id) => BY_ID.get(id) ?? null;
export const hasFeature = (face, id) => question(id).values.includes(face[question(id).attr]);

const SKINS = 3;
const differs = (a, b) => Object.keys(ATTRIBUTES).filter(k => a[k] !== b[k]).length;

// 24人分の顔。部品の数はだいたい均等にし、どの2人も2か所以上違う
export function makeFaces(random) {
    for (;;) {
        const columns = Object.fromEntries(Object.entries(ATTRIBUTES).map(([key, values]) =>
            [key, shuffle(Array.from({ length: FACE_COUNT }, (_, i) => values[i % values.length]), random)]));
        const faces = Array.from({ length: FACE_COUNT }, (_, i) => Object.fromEntries(Object.keys(ATTRIBUTES).map(k => [k, columns[k][i]])));
        if (faces.every((a, i) => faces.every((b, j) => j <= i || differs(a, b) >= 2))) {
            return faces.map(f => ({ ...f, skin: Math.floor(random() * SKINS) }));
        }
    }
}

const HAIR = { black: '#26211f', brown: '#8a4b23', gold: '#f2c230', white: '#e9edf2' };
const SKIN = ['#ffe0c2', '#eebc8e', '#b9825a'];
const SHIRT = { red: '#d8443c', blue: '#2f6fd0', green: '#2f9a55', yellow: '#efc22d' };
const PATTERN = {
    red: '',
    blue: '<path d="M7 51h34M5 55h38M4 59h40" stroke="#fff" stroke-width="1.6" fill="none"/>',
    green: '<path d="M6 55l5-4 5 4 5-4 3 3 3-3 5 4 5-4 5 4" stroke="#fff" stroke-width="1.6" fill="none"/>',
    yellow: '<g fill="#7a4a00"><circle cx="11" cy="55" r="1.7"/><circle cx="18" cy="51" r="1.7"/><circle cx="17" cy="58" r="1.7"/><circle cx="30" cy="51" r="1.7"/><circle cx="31" cy="58" r="1.7"/><circle cx="37" cy="55" r="1.7"/></g>'
};
const STROKE = 'stroke="#3a2c28" stroke-width=".9"';

export function faceSvg(face) {
    const hair = HAIR[face.color];
    const fill = `fill="${hair}" ${STROKE}`;
    const back = face.style === 'long' ? `<path d="M9 28C9 6 39 6 39 28v22h-8V30H17v20H9z" ${fill}/>` : '';
    const curls = [[12, 19], [11, 27], [12, 35], [36, 19], [37, 27], [36, 35], [17, 13], [24, 11], [31, 13]];
    const front = {
        short: `<path d="M12.5 29C10 6 38 6 35.5 29l-3-9c-6-3-12-3-17 0z" ${fill}/>`,
        long: `<path d="M13 25C13 8 35 8 35 25c-6-1-11-4-13-8-2 4-5 7-9 8z" ${fill}/>`,
        curly: curls.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="5" ${fill}/>`).join(''),
        bun: `<circle cx="9" cy="17" r="7" ${fill}/><circle cx="39" cy="17" r="7" ${fill}/><path d="M13 26C11 8 37 8 35 26l-4-7c-5-2-9-2-14 0z" ${fill}/>`
    }[face.style];
    const hat = {
        none: '',
        cap: `<path d="M13 18C13 3 35 3 35 18z" fill="#5b4bb5" ${STROKE}/><path d="M12 17h30c2 0 2 4-1 4H12z" fill="#40348a" ${STROKE}/>`,
        knit: `<circle cx="24" cy="5" r="3.6" fill="#fff" ${STROKE}/><path d="M13 19C12 3 36 3 35 19z" fill="#e8772e" ${STROKE}/><path d="M12.5 15h23v5h-23z" fill="#fff" ${STROKE}/>`
    }[face.hat];
    const glass = { none: '', round: '<circle cx="18.5" cy="28" r="4.6"/><circle cx="29.5" cy="28" r="4.6"/>', square: '<path d="M14 24h9v8h-9zM25 24h9v8h-9z"/>' }[face.glasses];
    const glasses = glass && `<g fill="rgba(160,220,255,.35)" stroke="#111" stroke-width="1.5">${glass}<path d="M23 27h2" fill="none"/></g>`;
    const item = {
        none: '',
        muffler: `<path d="M13 40c6 6 16 6 22 0l2 6c-7 6-19 6-26 0z" fill="#f4f0e6" ${STROKE}/><path d="M29 47h6v11h-6z" fill="#f4f0e6" ${STROKE}/>`,
        bandage: `<g transform="rotate(-30 31 36)"><rect x="26.5" y="34" width="10" height="4.4" rx="2" fill="#fff" ${STROKE}/><path d="M30 35v2.4M33 35v2.4" stroke="#c98" stroke-width="1"/></g>`,
        badge: `<path d="M34 47l2 4.2 4.6.6-3.4 3.2.9 4.5-4.1-2.3-4.1 2.3.9-4.5-3.4-3.2 4.6-.6z" fill="#fff" stroke="#111" stroke-width="1.1"/>`
    }[face.item];
    return `<svg viewBox="0 0 48 60" aria-hidden="true">${back}<path d="M4 60c0-13 9-17 20-17s20 4 20 17z" fill="${SHIRT[face.shirt]}" ${STROKE}/>${PATTERN[face.shirt]}<ellipse cx="24" cy="28" rx="11.5" ry="14" fill="${SKIN[face.skin]}" ${STROKE}/><circle cx="19" cy="28" r="1.4" fill="#222"/><circle cx="29" cy="28" r="1.4" fill="#222"/><path d="M19 35q5 4 10 0" fill="none" stroke="#7a2e2e" stroke-width="1.3" stroke-linecap="round"/>${front}${hat}${glasses}${item}</svg>`;
}
