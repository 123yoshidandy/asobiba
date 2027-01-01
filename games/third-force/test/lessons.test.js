import { describe, it, expect, beforeEach } from 'vitest';
import { LESSONS, LESSONS_KEY, passes, loadDone, markDone, nextLesson, lessonEntry } from '../public/js/lessons.js';
import { normalizeTactic } from '../public/js/rules.js';
import { lineText } from '../public/js/rules-text.js';
import { createLessonScreen, verdictText } from '../public/js/lesson-screen.js';

const data = new Map();
globalThis.localStorage = {
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k)
};

describe('戦術の手ほどき', () => {
    it('5〜6課で、戦術はエディタで作れる形。課題の説明は短い', () => {
        expect(LESSONS.length).toBeGreaterThanOrEqual(5);
        expect(LESSONS.length).toBeLessThanOrEqual(6);
        for (const lesson of LESSONS) {
            for (const t of [lesson.start, lesson.foe, lesson.solution]) expect(normalizeTactic(t)).toEqual(t);
            expect(lesson.task.length).toBeLessThanOrEqual(60);
        }
    });

    it.each(LESSONS.map((l) => [l.id, l]))('%s：始めのままでは不合格、解の例で合格', (id, lesson) => {
        expect(passes(lesson, lesson.start)).toBe(false);
        expect(passes(lesson, lesson.solution)).toBe(true);
    });

    describe('終えた課', () => {
        beforeEach(() => data.clear());

        it('端末に残り、壊れた値は読み飛ばす', () => {
            for (const text of ['{', 'null', '3', '{"done":5}', '{"done":["x"]}']) {
                data.set(LESSONS_KEY, text);
                expect(loadDone()).toEqual([]);
            }
            markDone(LESSONS[2].id);
            markDone(LESSONS[0].id);
            markDone(LESSONS[0].id);
            markDone('nothing');
            expect(loadDone()).toEqual([LESSONS[0].id, LESSONS[2].id]);
        });
    });
});

describe('出撃ルールの文', () => {
    const text = (when, act) => lineText({ when, act });

    it('組み合わせて読んで、意味が通る', () => {
        expect(text([{ k: 'always' }], { k: 'spawn', unit: 'random', at: 'random' })).toBe('いつでも → ランダムな兵種をランダムな高さに');
        expect(text([{ k: 'threat', cls: 'all', dist: 50, unless: ['tank'] }], { k: 'spawn', unit: 'tank', at: 'weakest' }))
            .toBe('敵が自陣から50以内（戦車が迎えていない） → 戦車を味方の手薄な高さに');
        expect(text([{ k: 'money', op: 'lt', n: 2000 }], { k: 'save' })).toBe('お金が2000未満 → 出さずにためる');
        expect(text([{ k: 'count', who: 'enemy', cls: 'air', op: 'ge', n: 2 }, { k: 'near', cls: 'antiAir', has: false }], { k: 'formation', i: 1 }))
            .toBe('敵の空の兵器が2体以上、対象の高さに空を撃てる敵がいない → 編成Bを出撃');
    });
});

describe('タイトルの手ほどきの入口', () => {
    const ids = LESSONS.map((l) => l.id);

    it('1課も終えていない・途中・全部で、文と次の課が変わる', () => {
        expect(lessonEntry([])).toBe('はじめての方は「戦術の手ほどき」');
        expect(nextLesson([])).toBe(LESSONS[0]);
        expect(lessonEntry(ids.slice(0, 2))).toBe(`手ほどきの続き（2/${LESSONS.length}）`);
        expect(nextLesson([ids[0], ids[2]])).toBe(LESSONS[1]);
        expect(lessonEntry(ids)).toBeNull();
        expect(nextLesson(ids)).toBeNull();
    });
});

describe('合格の記録', () => {
    it('決着した時点で、勝ったときだけ記録する（結果の窓を待たない）', () => {
        const data = new Map();
        globalThis.localStorage = { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)), removeItem: (k) => data.delete(k) };
        globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
        const screen = createLessonScreen({});
        delete globalThis.document;
        screen.settle(LESSONS[0].id, 1);
        expect(loadDone()).toEqual([]);
        screen.settle(LESSONS[0].id, 0);
        screen.settle(LESSONS[0].id, 0);
        expect(loadDone()).toEqual([LESSONS[0].id]);
        delete globalThis.localStorage;
    });
});

describe('「最初に戻す」を確かめるかどうか', () => {
    it('始めの戦術のままなら進みなし、直してあれば進みあり', () => {
        globalThis.document = { getElementById: () => ({ addEventListener() {} }) };
        const screen = createLessonScreen({});
        delete globalThis.document;
        const lesson = LESSONS[0];
        expect(screen.edited(lesson.id, structuredClone(lesson.start))).toBe(false);
        expect(screen.edited(lesson.id, structuredClone(lesson.solution))).toBe(true);
    });
});

describe('合格できなかったときの文', () => {
    it('引き分けは、敵の陣地を削れたかで言い分ける', () => {
        expect(verdictText({ winner: 1, ownRaids: 0 })).toBe('負け。');
        expect(verdictText({ winner: null, ownRaids: 0 })).toBe('引き分け。敵の陣地を削れていません。');
        expect(verdictText({ winner: null, ownRaids: 2 })).toBe('引き分け。陣地の体力が同じでした。');
    });
});
