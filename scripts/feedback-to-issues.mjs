// 受け付けた要望・不具合（DynamoDB の FEEDBACK#…。server/src/feedback.js）を GitHub の Issue にする（docs/feedback.md）
// GitHub Actions の feedback-to-issues.yml が、日本時間の 8時と20時に動かす（遅れることがある）。AWS には OIDC で入り、テーブルは AWS CLI で読み書きする（依存なし）
// - Issue のタイトルは「[ゲーム名] タイトル」（ゲームがなければタイトルだけ。#133 で【要望・不具合】の接頭辞をやめた）。種別に応じて enhancement・bug のラベルも付ける。ゲーム名は games/<名前>/ の manifest の name
// - Issue にしたら、受け付けた内容を status: done にし、issueNumber を書いて、7日で消えるようにする
// - 1回に Issue にするのは MAX_PER_RUN 件まで（残りは次の回）。1件で失敗しても、ほかの件は続ける
// 使い方: FEEDBACK_TABLE_NAME=… GITHUB_TOKEN=… GITHUB_REPOSITORY=… node scripts/feedback-to-issues.mjs [--dry-run]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REPOSITORY } from './portal/links.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export const MAX_PER_RUN = 20;
const DONE_TTL_SECONDS = 7 * 24 * 60 * 60;
// 製作者以外のフォーム由来の Issue に付けるラベル（#124・#176）。無ければ main の ensureLabel が先に作る
export const FEEDBACK_LABEL = 'user-feedback';
// 種別に付ける GitHub の標準のラベル（#133。その他は feedback だけ）
export const KIND_ISSUE_LABELS = { request: 'enhancement', bug: 'bug' };
// 製作者の表示名（#176）。この名前で送られた受け付けは、ラベルを付けず、通常の Issue と同じ扱い（基本的にすべて対応する）にする。なりすましは気にしない（利用者の意向）。決め打ちはここだけ
export const OWNER_NAME = 'かずき';
const normalizeName = (name) => String(name ?? '').normalize('NFKC').replace(/\s+/g, ' ').trim();
export const isOwner = (item) => normalizeName(item.name) === normalizeName(OWNER_NAME);
// ensureLabel が作るラベルの色・説明（enhancement・bug は GitHub の標準に合わせる）
export const LABEL_DEFS = {
    [FEEDBACK_LABEL]: { color: 'fbca04', description: 'ユーザーからの声（必ずしも対応する必要はない）' },
    enhancement: { color: 'a2eeef', description: 'New feature or request' },
    bug: { color: 'd73a4a', description: "Something isn't working" }
};
const KIND_LABELS = { bug: '不具合', request: '要望', other: 'その他' };

// 本文に書かれた @名前 で、知らない人に通知が飛ばないようにする（@ のあとに見えない文字を入れる）
const defuseMentions = (text) => text.replace(/(?<![A-Za-z0-9_.+-])@(?=[A-Za-z0-9_-])/g, '@​');

// 本文は、本文の中のどのバッククォートの並びより長い囲み（コードブロック）に入れる。
// owner/repo#1・コミットの SHA・リンク・画像が、ほかのリポジトリへの参照や表示として働かないようにする
export function quoteBody(text) {
    if (!text) return '（本文なし）';
    const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
    const fence = '`'.repeat(Math.max(3, longest + 1));
    return `${fence}\n${text}\n${fence}`;
}

// 受け付けた1件を、Issue の { title, body, labels } にする
export function issueFromFeedback(item, { gameName = item.game } = {}) {
    const game = item.game ? `[${gameName}]` : '';
    const title = defuseMentions(`${game} ${item.title}`.replace(/\s+/g, ' ').trim());
    const details = [
        `- 種別: ${KIND_LABELS[item.kind] ?? KIND_LABELS.other}`,
        ...(item.game ? [`- ゲーム: ${gameName}（${item.game}）`] : []),
        ...(item.name && !isOwner(item) ? [`- 送信者: ${defuseMentions(item.name)}`] : []),
        ...(item.contact ? [`- 連絡先: ${defuseMentions(item.contact)}`] : []),
        '- 受け付け: 要望・不具合のフォーム（GitHub のアカウントなし）'
    ];
    const text = defuseMentions(item.body || '').trim();
    const owner = isOwner(item);
    const labels = [...(owner ? [] : [FEEDBACK_LABEL]), ...(KIND_ISSUE_LABELS[item.kind] ? [KIND_ISSUE_LABELS[item.kind]] : [])];
    return { title, body: `${quoteBody(text)}\n\n---\n${details.join('\n')}\n`, labels };
}

// games/<名前>/ の manifest の name（なければフォルダ名）
export function gameNameOf(game, gamesDir = join(root, 'games')) {
    for (const file of [join(gamesDir, game, 'public', 'manifest.webmanifest'), join(gamesDir, game, 'manifest.webmanifest')]) {
        if (!existsSync(file)) continue;
        try {
            const { name } = JSON.parse(readFileSync(file, 'utf8'));
            if (typeof name === 'string' && name) return name;
        } catch { /* 読めなければフォルダ名 */ }
    }
    return game;
}

// 受け付けを Issue にする。store は { listPending(), markDone(pk, issueNumber) }、createIssue は ({ title, body, labels }) => 番号
export async function syncFeedback({ store, createIssue, gameNameFor = (game) => game, max = MAX_PER_RUN, log = console.log }) {
    const pending = (await store.listPending()).sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.pk.localeCompare(b.pk));
    const created = [];
    const failed = [];
    for (const item of pending.slice(0, max)) {
        try {
            const number = await createIssue(issueFromFeedback(item, { gameName: item.game ? gameNameFor(item.game) : '' }));
            created.push(number);
            log(`#${number} を作りました（${item.pk}）`);
            await store.markDone(item.pk, number);
        } catch (error) {
            failed.push(item.pk);
            log(`失敗（${item.pk}）: ${error.message}`);
        }
    }
    if (pending.length > max) log(`残り ${pending.length - max} 件は次の回に回します`);
    return { created, failed, remaining: Math.max(0, pending.length - max) };
}

// DynamoDB の属性の形（{ S: '…' } など）を、ふつうの値にする
const unmarshal = (item) => Object.fromEntries(Object.entries(item).map(([key, value]) => [key, 'N' in value ? Number(value.N) : value.S]));

// AWS CLI で読み書きする保存先（GitHub のランナーには入っている。OIDC の認証は、CLI がそのまま使う）
export class AwsCliFeedbackStore {
    constructor(tableName, run = (args) => execFileSync('aws', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })) {
        this.tableName = tableName;
        this.run = run;
    }

    async listPending() {
        const out = this.run([
            'dynamodb', 'scan', '--table-name', this.tableName,
            '--filter-expression', 'begins_with(pk, :p) AND #s = :s',
            '--expression-attribute-names', JSON.stringify({ '#s': 'status' }),
            '--expression-attribute-values', JSON.stringify({ ':p': { S: 'FEEDBACK#' }, ':s': { S: 'pending' } }),
            '--output', 'json'
        ]);
        return (JSON.parse(out).Items ?? []).map(unmarshal);
    }

    async markDone(pk, issueNumber, now = Date.now()) {
        this.run([
            'dynamodb', 'update-item', '--table-name', this.tableName,
            '--key', JSON.stringify({ pk: { S: pk } }),
            '--update-expression', 'SET #s = :d, issueNumber = :n, expiresAt = :e',
            '--condition-expression', 'attribute_exists(pk)',
            '--expression-attribute-names', JSON.stringify({ '#s': 'status' }),
            '--expression-attribute-values', JSON.stringify({
                ':d': { S: 'done' }, ':n': { N: String(issueNumber) }, ':e': { N: String(Math.floor(now / 1000) + DONE_TTL_SECONDS) }
            })
        ]);
    }
}

// GitHub の REST API で Issue を作る。番号を返す
const githubHeaders = (token) => ({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'X-GitHub-Api-Version': '2022-11-28' });

export const githubCreateIssue = ({ token, repository, fetchImpl = fetch }) => async ({ title, body, labels }) => {
    const response = await fetchImpl(`https://api.github.com/repos/${repository}/issues`, {
        method: 'POST',
        headers: githubHeaders(token),
        body: JSON.stringify({ title, body, ...(labels?.length ? { labels } : {}) })
    });
    if (!response.ok) throw new Error(`GitHub が ${response.status} を返しました: ${(await response.text()).slice(0, 200)}`);
    return (await response.json()).number;
};

// ラベルが無ければ作る（あれば 422 で、そのまま進む）。作れなくても止めない（Issue 作成時に GitHub が作ることが多い）
export async function ensureLabel({ token, repository, name = FEEDBACK_LABEL, fetchImpl = fetch, log = console.log }) {
    try {
        const response = await fetchImpl(`https://api.github.com/repos/${repository}/labels`, {
            method: 'POST',
            headers: githubHeaders(token),
            body: JSON.stringify({ name, ...(LABEL_DEFS[name] ?? LABEL_DEFS[FEEDBACK_LABEL]) })
        });
        if (response.ok) log(`ラベル「${name}」を作りました`);
        else if (response.status !== 422) log(`ラベル「${name}」を作れませんでした（${response.status}）。そのまま進めます`);
        return response.ok;
    } catch (error) {
        log(`ラベル「${name}」を作れませんでした: ${error.message}。そのまま進めます`);
        return false;
    }
}

async function main() {
    const table = process.env.FEEDBACK_TABLE_NAME;
    if (!table) throw new Error('FEEDBACK_TABLE_NAME がありません');
    const store = new AwsCliFeedbackStore(table);
    const dryRun = process.argv.includes('--dry-run');
    const createIssue = dryRun
        ? async ({ title, body }) => { console.log(`--- ${title}\n${body}`); return 0; }
        : githubCreateIssue({ token: process.env.GITHUB_TOKEN, repository: process.env.GITHUB_REPOSITORY || REPOSITORY });
    if (dryRun) store.markDone = async () => {};
    else for (const name of Object.keys(LABEL_DEFS)) await ensureLabel({ token: process.env.GITHUB_TOKEN, repository: process.env.GITHUB_REPOSITORY || REPOSITORY, name });
    const { failed } = await syncFeedback({ store, createIssue, gameNameFor: (game) => gameNameOf(game) });
    if (failed.length > 0) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
