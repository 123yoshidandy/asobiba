/**
 * 自分のルールの組：いま選んでいる決まりに名前を付けて、端末に保存する（対局・設定とは別の鍵）
 */
import { RULES, normalizeRules } from './game.js';
import { loadJson, saveJson } from './safe-storage.js';

export const MY_RULES_KEY = 'daifugo.myrules';
export const MY_RULES_MAX = 5;
export const MY_RULES_NAME_MAX = 12;

// 名前は前後の空白を除いて12文字まで（絵文字などを途中で切らないように、文字単位で数える）
export const cleanName = (name) => [...String(name ?? '').trim()].slice(0, MY_RULES_NAME_MAX).join('').trim();

export function loadMyRules() {
    const saved = loadJson(MY_RULES_KEY, []);
    if (!Array.isArray(saved)) return [];
    const list = [];
    for (const item of saved) {
        const name = typeof item?.name === 'string' ? cleanName(item.name) : '';
        if (!name || list.some(e => e.name === name)) continue;
        list.push({ name, rules: normalizeRules(item.rules) });
    }
    return list.slice(0, MY_RULES_MAX);
}

// 同じ名前があれば上書きする。戻り値は { list } か { error }
export function addMyRules(name, rules) {
    const label = cleanName(name);
    if (!label) return { error: '名前を入れてください' };
    const list = loadMyRules();
    const entry = { name: label, rules: normalizeRules(rules) };
    const index = list.findIndex(e => e.name === label);
    if (index >= 0) list[index] = entry;
    else if (list.length >= MY_RULES_MAX) return { error: `保存できるのは${MY_RULES_MAX}つまでです。どれかを消してください` };
    else list.push(entry);
    if (!saveJson(MY_RULES_KEY, list)) return { error: 'この端末には保存できませんでした' };
    return { list };
}

export function removeMyRules(name) {
    const list = loadMyRules().filter(e => e.name !== name);
    saveJson(MY_RULES_KEY, list);
    return list;
}

export const sameRules = (a, b) => Object.keys(RULES).every(key => a[key] === b[key]);
