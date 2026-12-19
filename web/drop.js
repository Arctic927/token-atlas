// Call in the drop event itself. Access to DataTransfer.items ends as soon
// as the handler yields. Only the single explicitly dropped root is used.
async function droppedSessions(dataTransfer, progress = () => {}) {
  const t = globalThis.AtlasLocale?.t || ((en,zh) => zh);
  const items = Array.from(dataTransfer?.items || []).filter(item => item.kind === 'file');
  if (items.length !== 1) throw new Error(t('Drop a single sessions folder.','请只拖入一个 sessions 文件夹。'));
  let root;
  try { root = items[0].webkitGetAsEntry?.(); } catch {}
  if (!root) throw new Error(t('This browser cannot read dropped folders. Use the folder picker.','浏览器无法读取拖入的文件夹，请使用文件夹选择按钮。'));
  if (!root.isDirectory || root.name !== 'sessions') {
    throw new Error(t('Drop only the sessions folder inside .codex. Keep the rest of .codex private.','请只拖入 .codex 下的 sessions 文件夹，勿拖入整个 .codex 目录。'));
  }

  const files = [], paths = [];
  async function visit(dir, prefix) {
    const reader = dir.createReader();
    // Chromium returns one page at a time. Only an empty page marks the end.
    for (;;) {
      const entries = await new Promise((resolve,reject) => reader.readEntries(resolve,reject));
      if (!entries.length) return;
      for (const entry of entries) {
        const name = entry.name;
        if (!name || name.startsWith('.') || /[\\/\0]/.test(name)) continue;
        if (entry.isDirectory) {
          await visit(entry, prefix + name + '/');
          continue;
        }
        if (!entry.isFile || !/\.jsonl(?:\.zst)?$/i.test(name)) continue;
        let file;
        try { file = await new Promise((resolve,reject) => entry.file(resolve,reject)); }
        catch (error) {
          if (error?.name === 'NotFoundError') continue; // Session rotated.
          throw error;
        }
        if (file.name !== name) continue;
        const relative = prefix + name;
        // A worker's structured clone need not retain custom File properties.
        try { Object.defineProperty(file,'webkitRelativePath',{value:relative,configurable:true}); } catch {}
        files.push(file);
        paths.push(relative);
        if (files.length % 100 === 0) progress(files.length);
      }
    }
  }
  try { await visit(root,'sessions/'); }
  catch (error) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(t('Could not read these sessions. Check folder permissions or import individual session files.','无法读取拖入的会话，请检查文件夹权限，或改用单独的会话文件。'));
  }
  if (!files.length) throw new Error(t('No readable Codex sessions in this folder.','sessions 文件夹中没有可读取的 Codex 会话。'));
  return {files,paths};
}
