// JavaScript のコードから、コメントを取り除く（判定の前処理）
// 文字列（'…' "…"）・テンプレート（`…${…}…`）・正規表現リテラル（/…/）の中の「//」「/*」はコメントとして扱わず、そのまま残す
// 完全な構文解析ではなく、字句だけを見る小さな走査（正規表現か割り算かは、直前の字句で決める）
const REGEX_PREV_WORDS = new Set(['return', 'typeof', 'instanceof', 'in', 'of', 'new', 'delete', 'void', 'throw', 'case', 'do', 'else', 'yield', 'await']);
const isIdentChar = (c) => /[\w$]/.test(c);

export const stripComments = (code) => {
    let out = '';
    let i = 0;
    // 直前の意味のある字句：'' は先頭、')' ']' '}' と識別子・数値は「値の終わり」（その後の / は割り算）、それ以外の記号の後の / は正規表現
    let prev = '';
    let prevWord = '';
    let wordOpen = false;
    // テンプレートの ${ の中に入ったときの、波かっこの深さの記録
    const templateDepths = [];
    let depth = 0;
    const emit = (text) => { out += text; };
    const setPrev = (value) => { prev = value; prevWord = ''; wordOpen = false; };
    const readQuoted = (quote) => {
        let j = i + 1;
        while (j < code.length && code[j] !== quote && code[j] !== '\n') j += code[j] === '\\' ? 2 : 1;
        emit(code.slice(i, j + 1));
        i = j + 1;
    };
    // テンプレートの文字の部分を、閉じる ` か ${ まで読む（${ で式に入ったら true）
    const readTemplate = () => {
        let j = i;
        while (j < code.length) {
            if (code[j] === '\\') j += 2;
            else if (code[j] === '`') { emit(code.slice(i, j + 1)); i = j + 1; return false; }
            else if (code[j] === '$' && code[j + 1] === '{') {
                emit(code.slice(i, j + 2));
                i = j + 2;
                templateDepths.push(depth);
                depth++;
                return true;
            } else j++;
        }
        emit(code.slice(i));
        i = code.length;
        return false;
    };
    const readRegex = () => {
        let j = i + 1;
        let inClass = false;
        while (j < code.length && code[j] !== '\n') {
            if (code[j] === '\\') { j += 2; continue; }
            if (code[j] === '[') inClass = true;
            else if (code[j] === ']') inClass = false;
            else if (code[j] === '/' && !inClass) break;
            j++;
        }
        if (code[j] !== '/') { emit(code[i]); i++; return false; }
        j++;
        while (j < code.length && /[a-z]/i.test(code[j])) j++;
        emit(code.slice(i, j));
        i = j;
        return true;
    };

    while (i < code.length) {
        const c = code[i];
        const next = code[i + 1];
        if (c === '/' && next === '*') {
            const end = code.indexOf('*/', i + 2);
            i = end < 0 ? code.length : end + 2;
            continue;
        }
        if (c === '/' && next === '/') {
            while (i < code.length && code[i] !== '\n') i++;
            continue;
        }
        if (c === '"' || c === "'") { readQuoted(c); setPrev('v'); continue; }
        if (c === '`') { emit(c); i++; setPrev(readTemplate() ? '{' : 'v'); continue; }
        if (c === '/') {
            const regexAllowed = prev === '' || (!['v', ')', ']', '}'].includes(prev) && !isIdentChar(prev)) || (isIdentChar(prev) && REGEX_PREV_WORDS.has(prevWord));
            if (regexAllowed && readRegex()) { setPrev('v'); continue; }
            emit(c); i++; setPrev('/');
            continue;
        }
        if (c === '{') depth++;
        if (c === '}') {
            depth--;
            if (templateDepths.length > 0 && templateDepths[templateDepths.length - 1] === depth) {
                templateDepths.pop();
                emit(c);
                i++;
                setPrev(readTemplate() ? '{' : 'v');
                continue;
            }
        }
        emit(c);
        i++;
        if (/\s/.test(c)) { wordOpen = false; continue; }
        if (isIdentChar(c)) {
            prevWord = wordOpen ? prevWord + c : c;
            prev = c;
            wordOpen = true;
        } else setPrev(c);
    }
    return out;
};
