// 標準の項目の定義と、それぞれの判定（rules）。項目の定義は docs/standards.md が元
import { existsSync } from 'node:fs';
import { join, basename, relative } from 'node:path';
import { hasOnlinePlay } from '../portal/metadata.mjs';
import { readPrecache } from '../../packages/pwa/tools/precache.mjs';
import { readText } from './files.mjs';
import { stripComments } from './lexer.mjs';
import { hasTitleSize } from './title-size.mjs';
import { unescapedNameLines } from './escape-names.mjs';

export const OK = '✓';
export const NG = '✗';
export const NA = 'n/a';

// 段階：必須は --check で落とす。推奨は表で追う。ゲームによるは、当てはまるゲームだけで追う（当てはまらなければ宣言で n/a）
export const LEVELS = ['必須', '推奨', 'ゲームによる'];

const yes = (ok) => (ok ? OK : NG);

// 保存の名前の頭（「頭.save」の形と、puzzle-kit 系の `STORAGE_PREFIX = 'sudoku.'` の形）を集める。check-games も同じものを使う
export function storagePrefixes(text) {
    const prefixes = new Set([...text.matchAll(/['"`]([A-Za-z][\w-]*)[.:](?:save|settings|level|online|sound|bgm|setup|name|progress|decks)\b/g)].map((m) => m[1]));
    const constPrefix = text.match(/PREFIX\s*=\s*['"]([A-Za-z][\w-]*)[.:]['"]/)?.[1];
    if (constPrefix) prefixes.add(constPrefix);
    return prefixes;
}
// HTML の文字参照を戻す（manifest の生の文字と比べるため）
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" };
const decodeEntities = (text) => text?.replace(/&(amp|lt|gt|quot|#39);/g, (_, name) => ENTITIES[name]);
// アシスト（hint）：CSS の .hint や「ヒント」の文言では判定しない（説明の文に多く、誤って ✓ になる）
// id="hint"・id: 'hint'・.id = 'hint' か、katan の class="assist-toggle"
export const hasHintButton = (code) => /\bid\s*[=:]\s*["'`]hint["'`]/.test(code) || /class=["'][^"']*\bassist-toggle\b/.test(code);
// 名前を素のまま HTML に入れている場所（「ファイル:行」）
const unescapedNames = (c) => c.ownJsFiles.flatMap((file) => unescapedNameLines(readText(file)).map((line) => `${relative(c.dir, file)}:${line}`));
export const exportsSuggest = (code) => /export\s+(?:async\s+)?function\s+suggest\s*\(|export\s+(?:const|let)\s+suggest\s*=|export\s*\{[^}]*\bsuggest\b[^}]*\}/.test(stripComments(code));

// 項目。並びは docs/standards.md の表と同じ。requires の項目が n/a なら、この項目も n/a にする
export const ITEMS = [
    // ---- PWA
    {
        id: 'manifest', name: 'manifest の必須項目', category: 'PWA', level: '必須',
        check: (c) => {
            const m = c.manifest;
            if (!m) return NG;
            const icons = Array.isArray(m.icons) ? m.icons : [];
            return yes(['name', 'short_name', 'start_url', 'scope', 'display', 'background_color', 'theme_color', 'lang'].every((key) => m[key])
                && icons.some((i) => i.sizes === '192x192')
                && icons.some((i) => i.sizes === '512x512' && (i.purpose ?? 'any').includes('any'))
                && icons.some((i) => (i.purpose ?? '').includes('maskable')));
        }
    },
    {
        id: 'orientation', name: '向きの宣言', category: 'スマホ', level: '必須',
        check: (c) => yes(['portrait', 'landscape', 'any'].includes(c.manifest?.orientation) || c.declarations.orientation === 'any')
    },
    {
        id: 'icons', name: 'アイコン一式', category: 'PWA', level: '必須',
        check: (c) => yes(['favicon.svg', 'favicon.png', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']
            .every((file) => existsSync(join(c.pub, file)))
            && /rel="apple-touch-icon"/.test(c.html) && /rel="manifest"/.test(c.html))
    },
    {
        id: 'sw', name: 'service worker の先読み', category: 'PWA', level: '必須',
        check: (c) => {
            const precache = readPrecache(c.sw);
            if (!precache?.length || !/const CACHE = '/.test(c.sw)) return NG;
            const listed = new Set(precache);
            const missing = [...listed].some((file) => file !== './' && !existsSync(join(c.pub, file)));
            const jsListed = c.jsFiles.every((file) => listed.has(file.slice(c.pub.length + 1)));
            return yes(!missing && jsListed);
        }
    },
    {
        id: 'sw-register', name: 'service worker の登録', category: 'PWA', level: '必須',
        check: (c) => yes(/serviceWorker\.register|registerServiceWorker\(/.test(c.js + c.html))
    },
    {
        id: 'pwa-test', name: 'PWA のテスト', category: '品質', level: '必須',
        // pending（まだ満たさない検査を it.todo にする）が空でなければ、PWA のテストを通しきっていない
        check: (c) => yes(/describePwa/.test(c.tests) && !/pending\s*:\s*\[\s*['"]/.test(c.tests))
    },
    {
        id: 'offline-font', name: '字体のオフライン', category: 'PWA', level: '推奨',
        check: (c) => (/fonts\.googleapis/.test(c.html) ? yes(/FONT_HOSTS|fonts\.gstatic/.test(c.sw)) : NA)
    },
    // ---- 画面の流れ
    {
        id: 'portal-link', name: 'ゲーム一覧へのリンク', category: '画面の流れ', level: '必須',
        // 見た目は、あそびばのロゴ（packages/pwa の asobiba-logo.svg の写し）
        check: (c) => yes(/class="[^"]*\bportal-link\b[^"]*"[^>]*href="\.\.\/"|href="\.\.\/"[^>]*class="[^"]*\bportal-link\b/.test(c.html + c.js) && /asobiba-logo\.svg/.test(c.html + c.js))
    },
    {
        id: 'title', name: 'タイトル画面', category: '画面の流れ', level: '必須',
        check: (c) => yes(/id="screen-title"|\.id\s*=\s*'screen-title'/.test(c.html + c.js))
    },
    {
        id: 'help', name: '遊び方', category: '画面の流れ', level: '必須',
        check: (c) => {
            if (/id="open-help-title"/.test(c.html) && /id="open-help-game"/.test(c.html)) return OK;
            const triggers = [...(c.html + c.js).matchAll(/<(button|a)\b[^>]*>[\s\S]*?<\/\1>/g)]
                .filter(([tag]) => /遊び方|ルール/.test(tag) && !/class="[^"]*close/.test(tag));
            return yes(triggers.length >= 2);
        }
    },
    {
        id: 'feedback', name: '要望・不具合の報告', category: '画面の流れ', level: '必須',
        // 要望・不具合のページ（_site/feedback/。docs/feedback.md）を、自分のフォルダ名を付けて開く。
        // タイトル画面（.portal-link のある画面）にも、近くに同じリンクがあること（portal-link のないゲームは、リンクがあればよい）
        check: (c) => {
            const text = c.html + c.js;
            if (!text.includes(`../feedback/?game=${c.game}`)) return NG;
            const portal = text.search(/class="[^"]*\bportal-link\b/);
            if (portal < 0) return OK;
            // HTML なら portal-link のある section・main の中、JS で作るなら前後の近く
            const open = Math.max(text.lastIndexOf('<section', portal), text.lastIndexOf('<main', portal));
            const ends = ['</section>', '</main>'].map((tag) => text.indexOf(tag, portal)).filter((i) => i >= 0);
            const region = portal < c.html.length && open >= 0 && ends.length > 0
                ? text.slice(open, Math.min(...ends))
                : text.slice(Math.max(0, portal - 1200), portal + 1800);
            return yes(/feedback-link|id="topFeedback"/.test(region));
        }
    },
    {
        id: 'home', name: 'タイトルへ戻る', category: '画面の流れ', level: '必須',
        check: (c) => yes(/id="home|aria-label="[^"]*(ホーム|タイトル|メニュー)|data-action="(home|title|menu)"|>ホーム|ホームに戻る|タイトルへ|タイトルに戻る/.test(c.html + c.js))
    },
    {
        id: 'result', name: '結果と「もう一度」', category: '画面の流れ', level: '推奨',
        check: (c) => yes(/もう一度|もう1回|もういちど|再戦|同じ設定で|新しい対局|次の対局|新しいゲーム/.test(c.html + c.js))
    },
    {
        id: 'resume', name: '続きから', category: '遊び', level: '必須',
        check: (c) => yes(/続きから/.test(c.html + c.js))
    },
    // ---- 音
    {
        id: 'bgm', name: 'BGM と効果音', category: '音', level: '必須',
        check: (c) => yes(c.soundFiles.some((file) => /^engine\.m?js$/.test(file)) && c.soundFiles.includes('bgm.js')
            && /createPlayer\(|setupGameMusic\(/.test(c.js))
    },
    {
        id: 'sound-toggle', name: '音の ON/OFF', category: '音', level: '必須',
        check: (c) => {
            // sound-toggle（BGM と効果音をまとめて切り替える）が今の名前。移す途中は、前の bgm-toggle も認める
            if (/class="[^"]*\b(sound|bgm)-toggle\b/.test(c.html + c.js)) return OK;
            // 独自の音（js/sound.js）のゲームは、BGM と効果音の切り替えを自前の作りで持つ
            const ownSound = c.ownJsFiles.some((file) => basename(file) === 'sound.js');
            return yes(ownSound && /BGM/.test(c.html + c.js) && /効果音/.test(c.html + c.js)
                && /aria-pressed|sound-toggle|label: 'BGM'/.test(c.html + c.js));
        }
    },
    // ---- 遊び
    {
        id: 'cpu', name: 'CPU 対戦', category: '遊び', level: 'ゲームによる',
        check: (c) => yes(c.cpuFiles.length > 0)
    },
    {
        id: 'cpu-level', name: 'CPU の強さ', category: '遊び', level: '推奨', requires: 'cpu',
        check: (c) => yes(/data-level|level-select|id="level|name="level|やさしい|つよい|強さ/.test(c.html + c.js))
    },
    {
        id: 'seeded-rng', name: 'シード付きの乱数', category: '遊び', level: '必須',
        // Math.random は、乱数の部品（random.js の createSeed）の中だけ
        check: (c) => yes(!c.logicFiles.some((file) => basename(file) !== 'random.js' && /Math\.random/.test(stripComments(readText(file)))))
    },
    {
        id: 'cpu-rng', name: 'CPU の乱数も決定的', category: '遊び', level: '推奨', requires: 'cpu',
        check: (c) => (c.cpuFiles.length === 0 ? NA
            : yes(!c.cpuFiles.some((file) => /=\s*Math\.random\b|Math\.random\(\)/.test(stripComments(readText(file))))))
    },
    {
        id: 'replay', name: '記録と再現', category: '遊び', level: '必須',
        check: (c) => yes(/applyCommand|dispatch\(/.test(c.js) && /replay/i.test(c.js))
    },
    {
        id: 'replay-test', name: '再現のテスト', category: '品質', level: '必須', requires: 'replay',
        check: (c) => yes(/replay|再現/i.test(c.tests))
    },
    {
        id: 'log', name: '履歴', category: '遊び', level: '推奨',
        check: (c) => yes(/id="log|id="history|履歴|ログ|棋譜/.test(c.html + c.js))
    },
    {
        id: 'undo', name: '待った', category: '遊び', level: 'ゲームによる',
        check: (c) => yes(/待った|一手戻|1手戻|undo\(/i.test(c.html + c.js))
    },
    {
        id: 'hint', name: 'アシスト', category: '遊び', level: '推奨',
        // ボタン（id="hint"。katan の前からの assist-toggle も認める）と、おすすめを出す中身（CPU のファイルの suggest か、test/hint.test.js）の両方
        check: (c) => yes(hasHintButton(c.html + '\n' + c.js)
            && (c.cpuFiles.some((file) => exportsSuggest(readText(file))) || c.testFiles.some((file) => /[/\\]hint\.test\.m?js$/.test(file))))
    },
    {
        id: 'debug-hook', name: '確かめる口', category: '品質', level: '推奨',
        check: (c) => yes(/window\.__app/.test(c.js))
    },
    // ---- オンライン
    {
        id: 'game-definition', name: 'オンラインの定義', category: 'オンライン', level: '推奨',
        check: (c) => yes(existsSync(join(c.dir, 'server', 'src', 'game-definition.js')))
    },
    {
        id: 'game-definition-test', name: '定義のテスト', category: 'オンライン', level: '推奨', requires: 'game-definition',
        check: (c) => (!existsSync(join(c.dir, 'server', 'src', 'game-definition.js')) ? NA
            : yes(c.testFiles.some((file) => /game-definition/.test(file)) || /game-definition/.test(c.tests)))
    },
    {
        id: 'online', name: 'オンライン対戦', category: 'オンライン', level: 'ゲームによる',
        check: (c) => yes(hasOnlinePlay(c.dir, c.pub))
    },
    // ---- スマホ
    {
        id: 'no-zoom', name: 'ズームの無効化', category: 'スマホ', level: '必須',
        check: (c) => yes(/user-scalable=no/.test(c.html) && /gesturestart|preventZoom\(/.test(c.js + c.html))
    },
    {
        id: 'touch-css', name: 'タッチの CSS', category: 'スマホ', level: '必須',
        check: (c) => yes([/touch-action/, /overscroll-behavior/, /\d+dvh/, /safe-area-inset/].every((re) => re.test(c.css + c.html)) && /viewport-fit=cover/.test(c.html))
    },
    {
        id: 'reduced-motion', name: '動きを減らす', category: 'スマホ', level: '推奨',
        check: (c) => yes(/prefers-reduced-motion/.test(c.css + c.js))
    },
    {
        // 今は manifest が landscape のゲームがなく、全ゲーム n/a（横専用のゲームを足したら使う）
        id: 'rotate', name: '縦持ちで横のゲーム', category: 'スマホ', level: 'ゲームによる',
        check: (c) => (c.manifest?.orientation !== 'landscape' ? NA : yes(/orientation:\s*portrait/.test(c.css) || /orientation\.lock/.test(c.js)))
    },
    // ---- 品質
    {
        id: 'tests', name: 'テスト', category: '品質', level: '必須',
        check: (c) => yes(/vitest/.test(c.pkg.scripts?.test ?? '') && c.testFiles.length > 0)
    },
    {
        id: 'cpu-match', name: 'CPU 同士の対戦', category: '品質', level: '推奨', requires: 'cpu',
        check: (c) => yes(existsSync(join(c.dir, 'scripts', 'cpu-match.mjs')))
    },
    {
        id: 'readme', name: 'README の節', category: '品質', level: '推奨',
        check: (c) => {
            const headings = [...c.readme.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
            const rules = headings.some((h) => /遊び方|ルール|遊ぶ/.test(h));
            const cpu = 'cpu' in c.declarations.skip || headings.some((h) => /CPU/.test(h));
            const dev = headings.some((h) => /開発|テスト|構成|ファイル/.test(h));
            return yes(rules && cpu && dev);
        }
    },
    // ---- 情報
    {
        id: 'portal-meta', name: '入口のページの情報', category: '情報', level: '必須',
        check: (c) => yes(c.meta.errors.length === 0)
    },
    {
        id: 'storage-prefix', name: '保存の名前', category: '情報', level: '必須',
        check: (c) => {
            const text = c.jsFiles.map(readText).join('\n') + c.html;
            if (!/localStorage/.test(text)) return NA;
            const prefixes = storagePrefixes(text);
            return yes(prefixes.size === 1);
        }
    },
    {
        id: 'names-match', name: '名前と色の一致', category: '情報', level: '推奨',
        check: (c) => {
            const m = c.manifest;
            if (!m) return NG;
            const theme = c.html.match(/<meta name="theme-color" content="([^"]+)"/)?.[1];
            const appTitle = decodeEntities(c.html.match(/<meta name="apple-mobile-web-app-title" content="([^"]+)"/)?.[1]);
            const title = decodeEntities(c.html.match(/<title>([^<]*)<\/title>/)?.[1]);
            return yes(theme?.toLowerCase() === m.theme_color?.toLowerCase()
                && (appTitle ?? m.short_name) === m.short_name
                && Boolean(title) && (title === m.name || title.includes(m.short_name)));
        }
    },
    {
        id: 'effects', name: '効果音', category: '音', level: '推奨',
        check: (c) => {
            // 独自の音（js/sound.js）のゲームは、効果音も自前で持つ
            if (c.ownJsFiles.some((file) => basename(file) === 'sound.js')) return OK;
            return yes(/\.play\(\s*['"](select|place|capture|cancel|error|turn|notify|dice|draw|shuffle|gain|pay|win|lose)['"]/.test(c.js));
        }
    },
    {
        id: 'title-size', name: 'タイトル画面の寸法', category: '画面の流れ', level: '必須',
        // 見出しの段階と開始ボタン・上部バーの寸法をそろえる共通の CSS（値は docs/mobile-and-layout.md）
        check: (c) => yes(hasTitleSize(c.html, c.css))
    },
    {
        id: 'escape-names', name: '名前のエスケープ', category: '品質', level: '必須',
        check: (c) => yes(unescapedNames(c).length === 0),
        detail: (c) => unescapedNames(c).join('、')
    }
];
