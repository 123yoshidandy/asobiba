// 設定のダイアログの「記録の引っ越し」（ファイルへの書き出しと読み込み。中の処理は backup.js。欄のマークアップは build-site.mjs）
// すべて端末の中で済ませ、どこへも送らない。ファイルの中身は画面に出さない（出すのは件数と日付だけ）
import { applyImport, backupFileName, createBackup, MAX_FILE_BYTES, parseBackup, planImport } from './backup.js';

const $ = (id) => document.getElementById(id);
const section = $('backup-section');
const status = $('backup-status');
const saveButton = $('backup-save');
const shareButton = $('backup-share');
const loadButton = $('backup-load');
const fileInput = $('backup-file');
const confirmBox = $('backup-confirm');
const conflictBox = $('backup-conflict');
const reloadButton = $('backup-reload');
const prefixes = (section.dataset.prefixes ?? '').split(' ').filter(Boolean);
let pending = null; // 読み込みを確かめているファイルの中身

const storage = () => {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
};

const say = (text) => { status.textContent = text; };

const reset = () => {
    pending = null;
    confirmBox.hidden = true;
    fileInput.value = '';
};

// 書き出すファイル。記録がない・読めないときは null（知らせは出し済み）
const buildFile = () => {
    try {
        const now = new Date();
        const backup = createBackup(storage(), prefixes, now);
        const count = Object.keys(backup.data).length;
        if (count === 0) {
            say('書き出す記録がまだありません');
            return null;
        }
        return { name: backupFileName(now), text: JSON.stringify(backup), count };
    } catch {
        say('この端末の記録を読めませんでした');
        return null;
    }
};

saveButton.addEventListener('click', () => {
    reset();
    const file = buildFile();
    if (!file) return;
    const url = URL.createObjectURL(new Blob([file.text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    section.append(link);
    link.click();
    link.remove();
    // すぐに消すと、iPhone の保存が始まる前に読めなくなることがある
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    say(`${file.count}件の記録をファイル「${file.name}」にしました。保存先を確かめてください`);
});

// 共有の画面にファイルを渡せる端末だけ、ボタンを出す
const canShareFiles = () => {
    try {
        return Boolean(navigator.canShare?.({ files: [new File(['{}'], 'a.json', { type: 'application/json' })] }));
    } catch {
        return false;
    }
};
shareButton.hidden = !canShareFiles();
shareButton.addEventListener('click', async () => {
    reset();
    const file = buildFile();
    if (!file) return;
    try {
        await navigator.share({ files: [new File([file.text], file.name, { type: 'application/json' })] });
        say(`${file.count}件の記録を渡しました`);
    } catch (error) {
        if (error?.name !== 'AbortError') say('共有できませんでした。「ファイルに保存」を使ってください');
    }
});

loadButton.addEventListener('click', () => {
    reset();
    say('');
    fileInput.click();
});

fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
        reset();
        say('ファイルが大きすぎます');
        return;
    }
    let parsed;
    let plan;
    try {
        parsed = parseBackup(await file.text(), prefixes);
        if (parsed.ok) plan = planImport(storage(), parsed.entries);
    } catch {
        parsed = { ok: false, message: 'ファイルを読めませんでした' };
    }
    reset();
    if (!parsed.ok) {
        say(parsed.message);
        return;
    }
    const skipped = parsed.ignored ? `。読まない項目が${parsed.ignored}件あります` : '';
    if (plan.added.length + plan.conflicts.length === 0) {
        say(`新しく読み込む記録はありません（同じ中身が${plan.same}件${skipped}）`);
        return;
    }
    pending = parsed.entries;
    const date = parsed.exportedAt ? `${new Date(parsed.exportedAt).toLocaleDateString('ja-JP')} に書き出したファイル：` : '';
    say(`${date}この端末にない記録が${plan.added.length}件、ぶつかる記録が${plan.conflicts.length}件、同じ記録が${plan.same}件${skipped}`);
    conflictBox.hidden = plan.conflicts.length === 0;
    conflictBox.querySelector('input[value="keep"]').checked = true;
    confirmBox.hidden = false;
    $('backup-apply').focus();
});

$('backup-apply').addEventListener('click', () => {
    if (!pending) return;
    const replace = !conflictBox.hidden && conflictBox.querySelector('input[value="replace"]').checked;
    const result = applyImport(storage(), pending, { replace });
    reset();
    if (!result.ok) {
        say(result.restored
            ? '端末に書き込めませんでした（空きが足りないなど）。記録は読み込む前のままです'
            : '端末に書き込めず、元に戻しきれない記録があります。ファイルは消さずに残してください');
        return;
    }
    say(`読み込みました：追加${result.added}件、置き換え${result.replaced}件、この端末のまま${result.kept}件。画面を読み直すと反映されます`);
    reloadButton.hidden = false;
    reloadButton.focus();
});

$('backup-cancel').addEventListener('click', () => {
    reset();
    say('読み込みをやめました');
    loadButton.focus();
});
reloadButton.addEventListener('click', () => location.reload());
$('settings-dialog').addEventListener('close', () => {
    reset();
    say('');
});
