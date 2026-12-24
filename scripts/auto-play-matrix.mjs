// 自動対局の「総当たり」モード（auto-play.mjs --matrix）：CPU だけで、部屋の設定を1つずつ替え、強さごとに最後まで進むかを調べる
// - 設定は既定と、1つだけ替えたもの（選べる値は auto-play-room.mjs と同じ拾い方）。強さは level・cpuLevel の設定がある分だけ
// - 人数は、既定の設定では最少と最多。替えた設定では、最少と最多を順に回す
// - --max-steps 手で終わらなければ「終わらない」（失敗）。--seconds で打ち切った分は「時間切れ」、--budget を使い切った残りは「未実行」として一覧に出す
import { loadDefinition as load } from './dev-online.mjs';
import { wordsIn, sourcesOf } from './auto-play-room.mjs';

const LEVELS = ['easy', 'normal', 'strong'];
const LEVEL_KEYS = ['level', 'cpuLevel'];
const MAX_VALUES = 12; // 設定1つにつき試す値の数

// ソースに書かれた整数（枚数のような選択肢は、配列に書かれていることが多い）
export const numbersIn = (sources) => [...new Set(sources.flatMap((source) => [...source.matchAll(/(?<![\w.#])\d{1,4}(?![\w.%])/g)].map(([n]) => Number(n))))];

// 既定から1つだけ替えた設定の一覧 [{ key, value }]。型は限らない（false・true・'quad' が混ざる設定がある）
export function matrixVariants(settings, { words = [], options = [], numbers = [] } = {}, max = MAX_VALUES) {
    if (!settings?.validate) return [];
    const defaults = settings.defaults?.() ?? {};
    const accepts = (key, value) => {
        try {
            return settings.validate({ [key]: value }, { ...defaults })?.[key] === value;
        } catch {
            return false;
        }
    };
    return Object.entries(defaults).flatMap(([key, value]) => {
        // 何でも受け付ける設定は、選択肢に書かれた値だけにする
        const pool = accepts(key, '__none__') || accepts(key, 987654) ? options : [true, false, ...options, ...words, ...numbers, ...numbers.map(String)];
        const values = [...new Set(pool)].filter((next) => next !== value && accepts(key, next));
        // 多いときは、端から端まで間を空けて選ぶ
        const picked = values.length <= max ? values : Array.from({ length: max }, (_, i) => values[Math.round(i * (values.length - 1) / (max - 1))]);
        return picked.map((next) => ({ key, value: next }));
    });
}

// 1つの値に替えた設定。選べなければ元のまま
function withValue(definition, settings, key, value) {
    try {
        return definition.settings.validate({ [key]: value }, { ...settings }) ?? settings;
    } catch {
        return settings;
    }
}

// 流す組み合わせ [{ count, level, variant, settings, label }]
export function matrixCases(definition, variants = []) {
    const min = definition.minPlayers ?? 2;
    const counts = [...new Set([min, definition.maxPlayers ?? min])];
    const defaults = definition.settings?.defaults?.() ?? {};
    const levelKey = LEVEL_KEYS.find((key) => Object.hasOwn(defaults, key));
    const accepted = levelKey ? LEVELS.filter((level) => withValue(definition, defaults, levelKey, level)[levelKey] === level) : [];
    const levels = accepted.length ? accepted : [null];
    const plain = counts.map((count) => ({ count, variant: null }));
    const changed = variants.filter((v) => !LEVEL_KEYS.includes(v.key)).map((variant, i) => ({ count: counts[i % counts.length], variant }));
    const between = Array.from({ length: (definition.maxPlayers ?? min) - min + 1 }, (_, i) => min + i);
    return [...plain, ...changed].flatMap(({ count: wanted, variant }) => levels.map((level) => {
        let settings = definition.settings ? { ...defaults } : undefined;
        if (variant) settings = withValue(definition, settings, variant.key, variant.value);
        if (level) settings = withValue(definition, settings, levelKey, level);
        if (definition.settings?.forStart) settings = definition.settings.forStart(settings);
        // 替えた設定がその人数で始められないときは、始められる人数にする（値を試し損ねないように）
        const count = !variant ? wanted : [wanted, ...between].find((n) => !blocked(definition, { count: n, settings })) ?? wanted;
        const label = [`${count}人`, level && `強さ=${level}`, variant && `${variant.key}=${variant.value}`].filter(Boolean).join('・');
        return { count, level, variant, settings, label };
    }));
}

// その人数と設定で始められないときの理由（始められるなら null）
function blocked(definition, matrixCase) {
    const players = Array.from({ length: matrixCase.count }, (_, id) => ({ id, name: `CPU${id + 1}`, isCPU: true }));
    return definition.canStart?.({ players, settings: matrixCase.settings }) || null;
}

export function matrixReport(results, seed) {
    const list = (title, status) => {
        const found = results.filter((r) => r.status === status);
        if (!found.length) return [];
        return [`\n## ${title}（${found.length}）`, ...found.map((r) => `- ${r.game}（${r.case}）${r.reason ?? ''}`)];
    };
    const of = (status) => results.filter((r) => r.status === status).length;
    return [
        ...list('終わらない・失敗', 'fail'),
        ...list('時間切れ（終わるか未確認）', 'partial'),
        ...list('未実行', 'unrun'),
        `\n種 ${seed}：成功 ${of('ok')}・失敗 ${of('fail')}・時間切れ ${of('partial')}・未実行 ${of('unrun')}・対象外 ${of('skip')}`
    ].join('\n');
}

export async function runMatrix({ root, games, args, playOnce, seedOf, onGame, loadDefinition = load }) {
    const results = [];
    for (const game of games) {
        const started = performance.now();
        const definition = await loadDefinition(game);
        if (!definition) throw new Error(`${game} にゲームの定義がありません`);
        if (!definition.cpu?.step) {
            results.push({ game, case: '—', status: 'skip', reason: 'CPU の定義がない' });
            continue;
        }
        const sources = sourcesOf(root, game);
        const variants = matrixVariants(definition.settings, { ...wordsIn(sources), numbers: numbersIn(sources) });
        const cases = matrixCases(definition, variants).filter((c) => !args.case || c.label === args.case);
        for (let round = 1; round <= args.rounds; round++) {
            for (const matrixCase of cases) {
                const base = { game, round, case: matrixCase.label };
                const reason = blocked(definition, matrixCase);
                if (reason) {
                    results.push({ ...base, status: 'skip', reason });
                    continue;
                }
                if (performance.now() - started > args.budget * 1000) {
                    results.push({ ...base, status: 'unrun', reason: '1本の持ち時間を使い切った' });
                    continue;
                }
                console.error(`… ${game}（${matrixCase.label}）`); // 返ってこない組を、ログで分かるようにする
                const played = playOnce(definition, {
                    seed: seedOf(`${game}:${matrixCase.label}`, args.seed, round), seconds: args.seconds,
                    count: matrixCase.count, settings: matrixCase.settings, maxSteps: args.maxSteps
                });
                const result = { ...base, ...played };
                if (played.status === 'partial') {
                    if (played.steps >= args.maxSteps) Object.assign(result, { status: 'fail', reason: `終わらない（${played.steps} 手）` });
                    else result.reason = `${played.steps} 手で打ち切り`;
                }
                results.push(result);
                if (result.status === 'fail') {
                    console.log(`NG ${game}（${matrixCase.label}・${round}局目）${result.reason}\n   やり直す：node scripts/auto-play.mjs --matrix ${game} --seed ${args.seed} --games ${round} --max-steps ${args.maxSteps} --case '${matrixCase.label}'`);
                }
            }
        }
        onGame?.(results);
    }
    console.log(matrixReport(results, args.seed));
    return results;
}
