// 観戦の通し試験（scripts/online-e2e-scenes.mjs の観戦の場面）の判定。ブラウザを使わない部分
// 「秘密」は、ある席のビューにだけある値：同じ場所（パス）に同じ値を持つ席がほかにない、文字列と、数や文字の並び（手札など）
// 真偽値と単独の数は、観戦のビューの値と偶然そろうので数えない

// この長さ以上の秘密の文字列は、場所が違っても、観戦のビューや画面の HTML にあれば漏れとみなす
export const LONG_SECRET = 8;

export const canSpectate = (definition) => Boolean(definition?.spectatorView) && (definition.maxSpectators ?? 0) > 0;

const isPrimitive = (value) => value === null || typeof value !== 'object';

// ビューを「パス → 値」にする（値は、空でない文字列か、空でない数・文字の並び）
export function leaves(view, path = '', found = new Map()) {
    if (typeof view === 'string') {
        if (view !== '') found.set(path, view);
    } else if (Array.isArray(view) && view.every(isPrimitive)) {
        if (view.length > 0) found.set(path, view);
    } else if (!isPrimitive(view)) {
        for (const [key, value] of Object.entries(view)) leaves(value, path ? `${path}.${key}` : key, found);
    }
    return found;
}

// 席のビューごとに、その席だけの値。[{ seat, path, value }]
export function secretsOf(seatViews) {
    const all = seatViews.map((view) => leaves(view));
    return all.flatMap((own, seat) => [...own]
        .filter(([path, value]) => all.every((other, i) => i === seat || JSON.stringify(other.get(path)) !== JSON.stringify(value)))
        .map(([path, value]) => ({ seat, path, value })));
}

// 観戦のビュー（と画面の HTML）に出ている秘密の場所。['席0の mine', …]
export function leakedSecrets(spectatorView, seatViews, html = '') {
    const shown = leaves(spectatorView);
    const text = `${JSON.stringify(spectatorView)}\n${html}`;
    return secretsOf(seatViews)
        .filter(({ path, value }) => JSON.stringify(shown.get(path)) === JSON.stringify(value)
            || (typeof value === 'string' && value.length >= LONG_SECRET && text.includes(value)))
        .map(({ seat, path }) => `席${seat}の ${path}`);
}
