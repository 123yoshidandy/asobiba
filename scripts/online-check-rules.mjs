// オンライン対戦の誤り2種類の検査（scripts/online-check.mjs）の、判定の部分。テストは scripts/online-check.test.mjs

// コメントを空白にする（行の番号はずらさない）
export const strip = (source) => source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ''))
    .replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1');

const KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'else', 'do', 'try']);
// 関数やメソッドの始まりの行（名前は1つ目か2つ目の括弧）
const HEADER = /^( *)(?:export )?(?:default )?(?:static )?(?:async )?(?:function\*? )?([A-Za-z_$][\w$]*)\s*\(.*\)\s*\{|^( *)(?:export )?(?:const|let) ([A-Za-z_$][\w$]*) = (?:async )?(?:function\s*)?\(?[^=]*\)?\s*=>\s*\{/;

function headerOf(line) {
    const match = HEADER.exec(line);
    if (!match) return null;
    const name = match[2] ?? match[4];
    return KEYWORDS.has(name) ? null : { name, indent: (match[1] ?? match[3]).length };
}

// 関数の名前ごとの本文の一覧
export function functionBodies(source) {
    const lines = strip(source).split('\n');
    const bodies = new Map();
    lines.forEach((line, index) => {
        // 画面を組むときに渡す関数（onBegin: (game) => ui.beginOnline(game) など）も、名前でたどる
        const property = /^\s*(on[A-Z]\w*):\s*(?:async )?(?:\([^()]*\)|[\w$]+)\s*=>\s*(?!\{)(.+)$/.exec(line);
        if (property) bodies.set(property[1], [...bodies.get(property[1]) ?? [], `{ ${property[2]}`]);
        const header = headerOf(line);
        if (!header) return;
        let end = index;
        if (!/\}\s*[,;]?\s*$/.test(line) || /\{\s*$/.test(line)) {
            const close = new RegExp(`^ {${header.indent}}\\}`);
            end = lines.findIndex((other, i) => i > index && close.test(other));
            if (end < 0) end = lines.length - 1;
        }
        bodies.set(header.name, [...bodies.get(header.name) ?? [], lines.slice(index, end + 1).join('\n')]);
    });
    return bodies;
}

// ---- 1. 再戦で前の窓が残る

// 同じ進行役のときは通らない分岐（if (… !== controller) の1行か、その波括弧の中）を除く
export function dropNewControllerOnly(body) {
    const lines = body.split('\n');
    const kept = [];
    for (let i = 0; i < lines.length; i++) {
        const match = /^( *)if \([^\n]*!==? *(?:this\.)?controller\b[^\n]*?\)\s*(.*)$/.exec(lines[i]) ?? /^( *)if \((?:this\.)?controller *!==?[^\n]*?\)\s*(.*)$/.exec(lines[i]);
        if (!match) {
            kept.push(lines[i]);
        } else if (match[2] === '{') {
            const close = new RegExp(`^${match[1]}\\}`);
            while (i + 1 < lines.length && !close.test(lines[i + 1])) i++;
            if (/else/.test(lines[i + 1] ?? '')) lines[i + 1] = `${match[1]}{`;
            else i++;
        }
    }
    return kept.join('\n');
}

// 窓を閉じる書き方。開いている窓をまとめて閉じるか、結果の窓を閉じるもの（札を選ぶ下の窓だけを閉じるものは数えない）
const CLOSES = [
    /dialog\[open\]/,
    /\b(?:close|hide)(?:All\w*|Dialogs|Modals|Overlays|Result\w*)\s*(?:\?\.)?\(/,
    /\b(?:close|hide)\w*\(\s*['"`]#?result[\w-]*['"`]/,
    /result[^\n;]*\.close(?:\?\.)?\(\)/i,
    /result[^\n;]*(?:\.hidden = true|classList\.add\('hidden'\)|classList\.remove\('(?:show|open|active)'\))/i
];

// たどらない関数（結果の窓を開く側の中の「閉じる」は、始めるときに通るとは限らない）
const NO_FOLLOW = /^(?:render\w*|onUpdate|show\w*Result\w*|openResult\w*|finish\w*|stopGame|if|for|while|switch|catch)$/;
const DEPTH = 6;    // 競争のゲームは attach → update → begin → onBegin → 画面の始める関数、と深い

// 対局の窓があるか（遊び方の窓だけの画面は、残っても困らないので見ない）
export function hasGameDialog(html, scripts) {
    const tags = html.match(/<dialog\b[^>]*>/g) ?? [];
    return tags.some((tag) => !/id="[^"]*(help|rule)/i.test(tag)) || scripts.some((source) => source.includes("createElement('dialog')"));
}

// 「onStart:」の後ろの式（次の行の on…: の手前まで）
export function onStartExpressions(source) {
    const lines = strip(source).split('\n');
    const found = [];
    lines.forEach((line, index) => {
        const match = /^( *)(?:.*[{,]\s*)?onStart(?::\s*(.*)|\s*(\(.*\)\s*\{.*))$/.exec(line);
        if (!match || /=\s*\(\)\s*=>\s*\{\s*\}/.test(line)) return;
        const own = [match[2] ?? match[3]];
        for (let i = index + 1; i < lines.length && own.length < 20; i++) {
            const indent = lines[i].search(/\S/);
            if (indent >= 0 && indent <= match[1].length && !/^\s*[})\]]/.test(lines[i])) break;
            own.push(lines[i]);
            if (indent === match[1].length) break;
        }
        found.push(own.join('\n'));
    });
    return found;
}

const calls = (code) => [...code.matchAll(/\b([A-Za-z_$][\w$]*)(?:\?\.)?\(/g)].map((m) => m[1]);

/**
 * onStart から呼ぶ関数が、同じ進行役の再戦でも窓を閉じるか。
 * sources は画面の js の中身の並び。onStart がなければ null、閉じていれば true
 */
export function closesOnStart(sources) {
    const expressions = sources.flatMap(onStartExpressions);
    if (expressions.length === 0) return null;
    const bodies = new Map();
    sources.forEach((source) => functionBodies(source).forEach((list, name) => bodies.set(name, [...bodies.get(name) ?? [], ...list])));
    const seen = new Set();
    const closes = (code, depth) => {
        const rest = dropNewControllerOnly(code);
        if (CLOSES.some((pattern) => pattern.test(rest))) return true;
        if (depth >= DEPTH) return false;
        return calls(rest).filter((name) => !NO_FOLLOW.test(name) && bodies.has(name) && !seen.has(`${name}:${depth}`)).some((name) => {
            seen.add(`${name}:${depth}`);
            return bodies.get(name).some((body) => closes(body.slice(body.indexOf('{') + 1), depth + 1));
        });
    };
    return expressions.every((expression) => closes(expression, 0));
}

// ---- 2. ローカルの進行役にしかない関数を、オンラインでも呼ぶ

// クラスの本文にある、メソッドと項目の名前
export function memberNames(source, classPattern) {
    const lines = strip(source).split('\n');
    const names = new Set();
    let inside = false;
    for (const line of lines) {
        const start = /^(?:export )?(?:default )?class (\w+)/.exec(line);
        if (start) inside = classPattern.test(start[1]);
        else if (/^\}/.test(line)) inside = false;
        else if (inside) {
            const method = /^ {4}(?:static )?(?:async )?(?:get |set )?\*?([A-Za-z_$][\w$]*)\s*(?:\(|=)/.exec(line);
            if (method) names.add(method[1]);
            for (const m of line.matchAll(/this\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) names.add(m[1]);
        }
    }
    return names;
}

// 呼び出しより前の同じ関数に、ローカル対戦だと分かる書き方があれば、呼んでよい
const GUARD = /isOnline|isLocal|isReplay|instanceof\s+\w*Online|\bonline\b\s*(?:\)|\?|&&|\|\|)|instanceof\s+\w*Local|new\s+\w*(?:Local\w*|GameController)\s*\(/;

// ヒントのボタンをオンラインで出さない画面か（出さなければ、suggest はローカルでしか呼ばれない）
export const hidesHintOnline = (sources) => sources.some((source) => /hint[^\n]*isOnline|isOnline[^\n]*hint/i.test(strip(source)));

// オンラインの進行役を画面の形に合わせる箇所（{ canControl: (seat) => … } や controller.x = …）で足している名前
export function addedMembers(source) {
    const code = strip(source);
    return [
        ...[...code.matchAll(/^\s*([A-Za-z_$][\w$]*)\s*:\s*(?:async )?(?:\([^()\n]*\)|[A-Za-z_$][\w$]*)\s*=>/gm)].map((m) => m[1]),
        ...[...code.matchAll(/\bcontroller\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)].map((m) => m[1])
    ];
}

/**
 * 画面の js が呼ぶ controller の関数のうち、localOnly にあって、守りのないもの { name, line, text }
 */
export function unguardedCalls(source, localOnly) {
    const lines = strip(source).split('\n');
    const found = [];
    lines.forEach((text, index) => {
        for (const match of text.matchAll(/\bcontroller(?:\?\.|\.)([A-Za-z_$][\w$]*)\(/g)) {
            const name = match[1];
            if (!localOnly.has(name)) continue;
            let start = index;
            while (start > 0 && !(headerOf(lines[start])?.indent <= 4)) start--;
            const before = [...lines.slice(start, index), text.slice(0, match.index)].join('\n');
            const exists = new RegExp(`controller(?:\\?\\.|\\.)${name}(?![\\w$(])`);
            if (GUARD.test(before) || exists.test(before)) continue;
            found.push({ name, line: index + 1, text: text.trim().slice(0, 120) });
        }
    });
    return found;
}
