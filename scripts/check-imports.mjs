// import の行き先と名前を確かめる（なくなった export を import すると、ブラウザではページ全体が開かなくなる）
// - public/ の HTML の <script> から、import 文・動的な import・new Worker をたどり、届くファイルだけを調べる
// - server/src/game-definition.js と test/ の JS からも同じようにたどる
// - 見るもの：相対パスと packages/* の import 先のファイルがあるか（大文字・小文字も）、import した名前が相手の export にあるか
// - 行き先を変数で渡す import は追わない
// - テストのファイル（*.test.js・*.test.mjs）は、describe・expect などを読み込まずに呼んでいないかも見る
// 使い方: node scripts/check-imports.mjs [ゲーム名…]
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listGames, publicDirOf, definitionFile } from './lib/games.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// ---- 読み取り（文字列・コメント・正規表現の中は読み飛ばす） ----

// 本文の走査で立ち止まる所
const STOP = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"|[`{}/]|(?<![\w$.])(?:import|export|new[ \t\r\n]+(?:(?:Shared)?Worker|URL))(?![\w$])/g;
// テンプレート文字列の中身（` か ${ の手前まで）
const TEMPLATE_CHUNK = /(?:\\[\s\S]|[^\\`$]|\$(?!\{))*/y;
const SKIP = /(?:\s+|\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))*/y;
const STRING = /'(?:\\[\s\S]|[^'\\\n])*'|"(?:\\[\s\S]|[^"\\\n])*"/y;
const WORD = /[\p{ID_Continue}$\u200c\u200d]+/uy;
const REGEX = /\/(?![*/])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*/y;
// この単語のあとの / は、割り算でなく正規表現
const BEFORE_REGEX = new Set(['return', 'typeof', 'instanceof', 'case', 'delete', 'void', 'throw', 'new', 'in', 'of', 'else', 'do', 'yield', 'await']);

const regexAllowedAfter = (token) => {
    if (!token) return true;
    if (token.type === 'word') return BEFORE_REGEX.has(token.value);
    if (token.type === 'punct') return token.value !== ')' && token.value !== ']';
    return false;
};

const matchAt = (re, source, at) => {
    re.lastIndex = at;
    return re.exec(source)?.[0] ?? null;
};

// テンプレート文字列を、開きの ` の次から読み飛ばす
function skipTemplate(source, at) {
    while (at < source.length) {
        at += matchAt(TEMPLATE_CHUNK, source, at).length;
        if (source[at] !== '$') return at + 1;
        const next = tokenReader(source, at + 2);
        for (let depth = 1, token; depth > 0;) {
            token = next();
            if (!token) return source.length;
            if (token.value === '{') depth += 1;
            if (token.value === '}') depth -= 1;
            at = token.end;
        }
    }
    return at;
}

// at から1語ずつ読む。{ type, value, start, end, newline }
function tokenReader(source, at) {
    let previous = { type: 'punct', value: '(' };
    return () => {
        const space = matchAt(SKIP, source, at);
        const start = at + space.length;
        if (start >= source.length) return null;
        const char = source[start];
        let type = 'punct';
        let text = char;
        let value = char;
        let found;
        if ((char === "'" || char === '"') && (found = matchAt(STRING, source, start))) {
            [type, text, value] = ['string', found, found.slice(1, -1)];
        } else if (char === '`') {
            text = source.slice(start, skipTemplate(source, start + 1));
            [type, value] = [text.includes('${') ? 'template' : 'string', text.slice(1, -1)];
        } else if (char === '/' && regexAllowedAfter(previous) && (found = matchAt(REGEX, source, start))) {
            [type, text, value] = ['regex', found, found];
        } else if ((found = matchAt(WORD, source, start))) {
            [type, text, value] = ['word', found, found];
        }
        at = start + text.length;
        previous = { type, value, start, end: at, newline: space.includes('\n') };
        return previous;
    };
}

// { … } の中の「名前 [as 別名]」を読む（{ の次から）
function readNames(next) {
    const names = [];
    let token = next();
    while (token && token.value !== '}') {
        const name = token.value;
        let alias = name;
        token = next();
        if (token?.value === 'as') {
            alias = next()?.value;
            token = next();
        }
        names.push({ name, alias });
        if (token?.value === ',') token = next();
    }
    return names;
}

const OPEN = new Set(['{', '[', '(']);
const CLOSE = new Set(['}', ']', ')']);

// const / let / var の宣言が作る名前（a = 1, { b, c: d } = x, [e] = y）
function readDeclared(next) {
    const names = [];
    let token = next();
    while (token) {
        if (token.value === '{' || token.value === '[') {
            const object = [token.value === '{'];
            let last = null;
            let inDefault = 0;
            while (object.length > 0 && (token = next())) {
                const { value } = token;
                const depth = object.length;
                if (inDefault && depth <= inDefault && (value === ',' || value === '}' || value === ']')) inDefault = 0;
                if (!inDefault && (value === ',' || value === '}' || value === ']') && last) names.push(last);
                if (value === '{' || value === '[' || (inDefault && value === '(')) object.push(value === '{');
                else if (CLOSE.has(value)) object.pop();
                if (inDefault) continue;
                if (value === '=') inDefault = depth;
                last = token.type === 'word' ? value : null;
            }
        } else {
            names.push(token.value);
        }
        // 次の宣言（, のあと）を探す。; か、文の切れ目で終わる
        let depth = 0;
        let previous = null;
        for (;;) {
            token = next();
            if (!token) return names;
            const { value, type } = token;
            if (depth === 0) {
                if (value === ';') return names;
                if (value === ',') break;
                const ended = previous && (previous.type !== 'punct' || CLOSE.has(previous.value));
                if (ended && token.newline && type === 'word' && value !== 'in' && value !== 'instanceof') return names;
            }
            if (OPEN.has(value)) depth += 1;
            else if (CLOSE.has(value)) depth -= 1;
            previous = token;
        }
        token = next();
    }
    return names;
}

function readImport(source, at, result) {
    const next = tokenReader(source, at);
    let token = next();
    if (!token || token.value === '.' || token.value === ':') return;
    if (token.value === '(') {
        const target = next();
        const after = next();
        if (target?.type === 'string' && (after?.value === ')' || after?.value === ',')) {
            result.imports.push({ spec: target.value, names: [] });
        }
        return;
    }
    const names = [];
    while (token && token.type !== 'string') {
        if (token.value === '{') {
            names.push(...readNames(next).map((entry) => entry.name));
        } else if (token.value === '*') {
            next();
            next();
        } else if (token.type === 'word') {
            // from は「from '…'」なら区切り、それ以外は default の別名
            const after = tokenReader(source, token.end)();
            if (!(token.value === 'from' && after?.type === 'string')) names.push('default');
        } else if (token.value !== ',') {
            return;
        }
        token = next();
    }
    if (token) result.imports.push({ spec: token.value, names });
}

function readExport(source, at, result) {
    const next = tokenReader(source, at);
    let token = next();
    if (!token) return;
    if (token.value === 'default') {
        result.exports.add('default');
    } else if (token.value === '{') {
        const names = readNames(next);
        const from = next();
        if (from?.value === 'from') {
            const spec = next()?.value;
            result.imports.push({ spec, names: names.map((entry) => entry.name) });
        }
        names.forEach((entry) => result.exports.add(entry.alias));
    } else if (token.value === '*') {
        token = next();
        const alias = token?.value === 'as' ? next()?.value : null;
        if (alias) next();
        const spec = next()?.value;
        result.imports.push({ spec, names: [] });
        if (alias) result.exports.add(alias);
        else result.stars.push(spec);
    } else if (['const', 'let', 'var'].includes(token.value)) {
        readDeclared(next).forEach((name) => result.exports.add(name));
    } else {
        if (token.value === 'async') token = next();
        if (token?.value !== 'function' && token?.value !== 'class') return;
        token = next();
        if (token?.value === '*') token = next();
        if (token?.type === 'word') result.exports.add(token.value);
    }
}

// new Worker('…') と new URL('…', import.meta.url)
function readUrl(source, at, isWorker, result) {
    const next = tokenReader(source, at);
    if (next()?.value !== '(') return;
    let target = next();
    // new Worker(new URL('…', import.meta.url)) は、ないと誤り
    if (isWorker && target?.value === 'new' && next()?.value === 'URL' && next()?.value === '(') {
        target = next();
        if (target?.type === 'string') result.imports.push({ spec: target.value, names: [] });
        return;
    }
    if (target?.type !== 'string') return;
    if (isWorker) {
        // 文字列で直接渡す形は、ページから見たパス
        result.imports.push({ spec: target.value, names: [], fromPage: true });
        return;
    }
    const rest = [next(), next(), next(), next(), next(), next()].map((token) => token?.value).join('');
    if (rest === ',import.meta' && /\.m?js$/.test(target.value)) result.imports.push({ spec: target.value, names: [], optional: true });
}

// 直前の語（コメントを飛ばす）。/ が正規表現か割り算かを決めるのに使う
function tokenBefore(source, at, comments) {
    let i = at - 1;
    for (;;) {
        while (i >= 0 && /\s/.test(source[i])) i -= 1;
        const start = comments.get(i + 1);
        if (start === undefined) break;
        i = start - 1;
    }
    if (i < 0) return null;
    // } のあとは、文の切れ目とみなす
    if (!/[\p{ID_Continue}$'"`]/u.test(source[i])) return { type: 'punct', value: source[i] };
    if (/['"`]/.test(source[i])) return { type: 'string' };
    let from = i;
    while (from > 0 && /[\p{ID_Continue}$.]/u.test(source[from - 1])) from -= 1;
    return { type: 'word', value: source.slice(from, i + 1) };
}

// 1つのファイルの import（{ spec, names }）・export の名前・export * の行き先
export function parseModule(source) {
    const result = { imports: [], exports: new Set(), stars: [] };
    const comments = new Map(); // 終わりの位置 → 始まりの位置
    const braces = []; // true は ${ の中かっこ
    const scan = new RegExp(STOP);
    const template = (at) => {
        const end = at + matchAt(TEMPLATE_CHUNK, source, at).length;
        if (source[end] === '$') {
            braces.push(true);
            return end + 2;
        }
        return end + 1;
    };
    for (let match; (match = scan.exec(source));) {
        const [text] = match;
        const at = match.index;
        const after = at + text.length;
        if (text === '`') {
            scan.lastIndex = template(after);
        } else if (text === '{') {
            braces.push(false);
        } else if (text === '}') {
            if (braces.pop()) scan.lastIndex = template(after);
        } else if (text === '/') {
            const regex = regexAllowedAfter(tokenBefore(source, at, comments)) && matchAt(REGEX, source, at);
            if (regex) scan.lastIndex = at + regex.length;
        } else if (text[0] === '/') {
            comments.set(after, at);
        } else if (text === 'import') {
            readImport(source, after, result);
        } else if (text === 'export') {
            readExport(source, after, result);
        } else if (text[0] === 'n') {
            readUrl(source, after, text.endsWith('Worker'), result);
        }
    }
    return result;
}

// ---- テストの道具の読み込み漏れ ----

const TEST_TOOLS = ['describe', 'it', 'test', 'expect', 'vi', 'beforeEach', 'afterEach', 'beforeAll', 'afterAll'];
const TOOL_CALL = new RegExp(`(?<![\\w$.])(${TEST_TOOLS.join('|')})\\s*[(.]`, 'g');

// テストの道具のうち、import も宣言もせずに呼んでいる名前。引数の名前は、ファイル全体で宣言とみなす
export function missingTestImports(source) {
    // 速くするため、まず字面だけを見て、import 文に名前がないものがあるときだけ、字句を読む
    const imported = new Set([...source.matchAll(/^import\s([^'";]*?)\sfrom\b/gm)].flatMap((match) => match[1].match(/[\w$]+/g) ?? []));
    if ([...source.matchAll(TOOL_CALL)].every((match) => imported.has(match[1]))) return [];

    const tokens = [];
    const next = tokenReader(source, 0);
    for (let token; (token = next());) tokens.push(token);

    const declared = new Set();
    const called = new Set();
    const groups = []; // かっこの中に、そのまま置かれた名前（関数の引数かもしれない）
    const isArrow = (index) => tokens[index]?.value === '=' && tokens[index + 1]?.value === '>';
    tokens.forEach((token, i) => {
        const { type, value } = token;
        if (type === 'punct') {
            if (value === '(') groups.push([]);
            else if (value === ')') {
                const names = groups.pop() ?? [];
                // 「) =>」か「) {」なら、引数の並び
                if (isArrow(i + 1) || tokens[i + 1]?.value === '{') names.forEach((name) => declared.add(name));
            }
            return;
        }
        if (type !== 'word') return;
        const before = tokens[i - 1]?.value;
        const after = tokens[i + 1]?.value;
        if (value === 'import' && after !== '(' && after !== '.') {
            for (let j = i + 1; j < tokens.length && tokens[j].type !== 'string'; j += 1) declared.add(tokens[j].value);
        } else if ((value === 'const' || value === 'let' || value === 'var') && before !== '.') {
            readDeclared(tokenReader(source, token.end)).forEach((name) => declared.add(name));
        }
        if (!TEST_TOOLS.includes(value)) return;
        if (before === 'function' || before === 'class' || isArrow(i + 1)) declared.add(value);
        else if ((after === '(' || after === '.') && (before !== '.' || tokens[i - 2]?.value === '.')) called.add(value);
        else if (after !== ':' && before !== '.') groups.at(-1)?.push(value);
    });
    return TEST_TOOLS.filter((name) => called.has(name) && !declared.has(name));
}

// フォルダの下のテストのファイルを調べ、漏れの行を返す
export function checkTestImports(dir, base) {
    return walkScripts(dir).filter((file) => /\.test\.m?js$/.test(file)).flatMap((file) => {
        const missing = missingTestImports(readFileSync(file, 'utf8'));
        return missing.length > 0 ? [`${relative(base, file)}: ${missing.join('・')} を読み込まずに使っている`] : [];
    });
}

// HTML の <script> の src と、中に書かれたコード
export function scriptsOfHtml(html) {
    const found = [];
    for (const [, attributes, body] of html.replace(/<!--[\s\S]*?-->/g, '').matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        const src = /\bsrc\s*=\s*["']([^"']+)["']/.exec(attributes)?.[1];
        if (src) found.push({ src });
        else if (!/\btype\s*=\s*["'](?!module|text\/javascript)/i.test(attributes)) found.push({ code: body });
    }
    return found;
}

// ---- たどる ----

export function createChecker(packagesDir = join(root, 'packages')) {
    const listings = new Map();
    const modules = new Map(); // ファイル → 読んだ結果
    const parsed = new Map(); // 中身 → 読んだ結果（写しは中身が同じ）

    const entriesOf = (dir) => {
        if (!listings.has(dir)) listings.set(dir, existsSync(dir) && statSync(dir).isDirectory() ? new Set(readdirSync(dir)) : new Set());
        return listings.get(dir);
    };
    // 大文字・小文字まで同じ名前のファイルがあるか（公開先は区別する）
    const isFile = (file) => {
        // ファイル名と、上の3つのフォルダ名を見る
        for (let path = file, depth = 0; depth < 4 && path !== dirname(path); path = dirname(path), depth += 1) {
            if (!entriesOf(dirname(path)).has(path.slice(dirname(path).length + 1))) return false;
        }
        return existsSync(file) && statSync(file).isFile();
    };

    const packages = new Map();
    for (const name of existsSync(packagesDir) ? readdirSync(packagesDir) : []) {
        const file = join(packagesDir, name, 'package.json');
        if (!existsSync(file)) continue;
        const pkg = JSON.parse(readFileSync(file, 'utf8'));
        packages.set(pkg.name, { dir: join(packagesDir, name), exports: pkg.exports });
    }

    // import の行き先のファイル。追わないもの（node: や外の依存）は null、ないものは undefined
    const resolveSpec = (from, spec, base) => {
        const path = spec.split(/[?#]/)[0];
        if (/^\.\.?(\/|$)/.test(path)) {
            const file = resolve(base ?? dirname(from), path);
            return isFile(file) ? file : undefined;
        }
        const [name, ...rest] = path.split('/');
        const pkg = packages.get(name);
        if (!pkg) return null;
        const sub = rest.length ? `./${rest.join('/')}` : '.';
        let target = sub;
        if (pkg.exports) {
            const key = Object.keys(pkg.exports).find((entry) => {
                const [head, tail] = entry.split('*');
                return tail === undefined ? entry === sub : sub.startsWith(head) && sub.endsWith(tail);
            });
            if (!key) return undefined;
            const value = pkg.exports[key];
            const [head, tail = ''] = key.split('*');
            target = (typeof value === 'string' ? value : value.import ?? value.default).replace('*', sub.slice(head.length, sub.length - tail.length));
        }
        const file = join(pkg.dir, target);
        return isFile(file) ? file : undefined;
    };

    const load = (file) => {
        if (!modules.has(file)) {
            const source = readFileSync(file, 'utf8');
            if (!parsed.has(source)) parsed.set(source, parseModule(source));
            modules.set(file, parsed.get(source));
        }
        return modules.get(file);
    };

    const isScript = (file) => /\.[mc]?js$/.test(file);

    const hasExport = (file, name, seen = new Set()) => {
        const module = load(file);
        if (module.exports.has(name)) return true;
        if (name === 'default' || seen.has(file)) return false;
        seen.add(file);
        return module.stars.some((spec) => {
            const target = resolveSpec(file, spec);
            // 追えない行き先の export * は、あるとみなす。ないファイルは、行き先の誤りとして別に出る
            return target === null || (target !== undefined && hasExport(target, name, seen));
        });
    };

    // entries（{ file } か { code, file }）から届くファイルを調べ、誤りの行を返す
    return (entries, pageDir) => {
        const errors = [];
        const seen = new Set();
        const queue = [...entries];
        while (queue.length > 0) {
            const { file, code } = queue.pop();
            if (code === undefined) {
                if (seen.has(file)) continue;
                seen.add(file);
            }
            const module = code === undefined ? load(file) : parseModule(code);
            for (const { spec, names, fromPage, optional } of module.imports) {
                if (typeof spec !== 'string') continue;
                const relativeToPage = fromPage && !/^([a-z]+:|\/)/i.test(spec);
                const target = relativeToPage
                    ? resolveSpec(file, `./${spec.replace(/^\.\//, '')}`, pageDir ?? dirname(file))
                    : resolveSpec(file, spec);
                if (target === null) continue;
                if (target === undefined) {
                    if (!optional) errors.push({ file, spec });
                    continue;
                }
                if (!isScript(target)) continue;
                queue.push({ file: target });
                for (const name of names) {
                    if (!hasExport(target, name)) errors.push({ file, spec, name });
                }
            }
        }
        return errors;
    };
}

const walkScripts = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }) : []).flatMap((entry) => {
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : walkScripts(join(dir, entry.name));
    return /\.m?js$/.test(entry.name) ? [join(dir, entry.name)] : [];
});

// ゲームの誤りの行の一覧（なければ空）
export function checkImports(gamesDir, games = listGames(gamesDir), { packagesDir } = {}) {
    const check = createChecker(packagesDir);
    const lines = new Set();
    for (const game of games) {
        const publicDir = publicDirOf(gamesDir, game);
        const entries = [];
        for (const html of existsSync(publicDir) ? readdirSync(publicDir).filter((name) => name.endsWith('.html')) : []) {
            const page = join(publicDir, html);
            for (const { src, code } of scriptsOfHtml(readFileSync(page, 'utf8'))) {
                if (code !== undefined) entries.push({ file: page, code });
                else if (!/^([a-z]+:|\/|\.\.\/)/i.test(src)) {
                    // ../ は公開のときに作られる（online-url.js）ので見ない
                    const file = resolve(publicDir, src.split(/[?#]/)[0]);
                    if (existsSync(file)) entries.push({ file });
                    else lines.add(`${game}: public/${html} の <script> の ${src} がない`);
                }
            }
        }
        const definition = definitionFile(gamesDir, game);
        if (existsSync(definition)) entries.push({ file: definition });
        entries.push(...walkScripts(join(gamesDir, game, 'test')).map((file) => ({ file })));

        const gameDir = join(gamesDir, game);
        checkTestImports(join(gameDir, 'test'), gamesDir).forEach((line) => lines.add(line));
        for (const { file, spec, name } of check(entries, publicDir)) {
            const inGame = relative(gameDir, file);
            const where = inGame.startsWith('..') ? relative(join(gamesDir, '..'), file) : `${game}/${inGame}`;
            lines.add(name === undefined
                ? `${where}: import 先の ${spec} がない`
                : `${where}: ${spec} に export「${name}」がない`);
        }
    }
    return [...lines];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const gamesDir = join(root, 'games');
    const all = listGames(gamesDir);
    const names = process.argv.slice(2);
    const unknown = names.filter((name) => !all.includes(name));
    if (unknown.length > 0) {
        console.error(`ないゲーム: ${unknown.join(', ')}`);
        process.exit(2);
    }
    const games = names.length > 0 ? names : all;
    const errors = checkImports(gamesDir, games);
    if (names.length === 0) {
        // ゲームのほかのテスト
        const packages = readdirSync(join(root, 'packages')).map((name) => join('packages', name, 'test'));
        for (const dir of [...packages, 'server', 'scripts']) errors.push(...checkTestImports(join(root, dir), root));
    }
    if (errors.length > 0) {
        console.error(errors.join('\n'));
        console.error(`import の誤り ${errors.length} 件`);
        process.exit(1);
    }
    console.log(`import の確認：${games.length} 本、誤りなし`);
}
