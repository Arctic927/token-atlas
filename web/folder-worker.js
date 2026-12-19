// The worker receives only a handle granted by the browser or files from its
// chooser. No cookies, personal calendar keys or network resources are needed.
async function sessionFiles(folder,t) {
  if (folder.kind !== 'directory' || folder.name !== 'sessions') {
    throw new Error(t('Select the sessions folder inside .codex.','请选择 .codex 下的 sessions 文件夹。'));
  }
  const files = [];
  async function visit(dir, path) {
    for await (const handle of dir.values()) {
      if (handle.name.startsWith('.')) continue;
      if (handle.kind === 'directory') {
        await visit(handle, path + handle.name + '/');
      } else if (/\.jsonl(?:\.zst)?$/i.test(handle.name)) {
        let file;
        try { file = await handle.getFile(); }
        catch (e) {
          if (e.name === 'NotFoundError') continue; // Rotated during enumeration.
          throw e;
        }
        Object.defineProperty(file,'webkitRelativePath',{value:path + handle.name});
        files.push(file);
        if (files.length % 100 === 0) self.postMessage({found:files.length});
      }
    }
  }
  await visit(folder,'sessions/');
  return files;
}

self.onmessage = async ({data:{handle,files,paths,directory,cache,account,zh=true}}) => {
  const t = (en,cn) => zh ? cn : en;
  try {
    if (handle) files = await sessionFiles(handle,t);
    if (directory) {
      if (!handle && paths) {
        for (const [i,file] of files.entries()) {
          if (!file.webkitRelativePath && paths[i]?.endsWith('/' + file.name)) {
            Object.defineProperty(file,'webkitRelativePath',{value:paths[i]});
          }
        }
      }
      if (files.some(file => file.webkitRelativePath.split('/')[0] !== 'sessions')) {
        throw new Error(t('Select the sessions folder inside .codex.','请选择 .codex 下的 sessions 文件夹。'));
      }
      files = files.filter(file => /\.jsonl(?:\.zst)?$/i.test(file.name) &&
        !file.webkitRelativePath.split('/').some(part => part.startsWith('.')));
      if (!files.length) throw new Error(t('No Codex sessions found. Check that you have used Codex on this computer.','文件夹内没有 Codex 会话，请确认已在这台电脑上使用过 Codex。'));
    }
    const read = () => readGuestFiles(files,progress => self.postMessage({progress}),
      directory ? {directory:true, cache, account, zh} : {zh});
    let view;
    try { view = await read(); }
    catch (error) {
      // A running conversation may append data mid-scan and invalidate its
      // File snapshot. Reopen the directory once and reuse completed counts.
      if (!handle || !['NotReadableError','NotFoundError'].includes(error.name)) throw error;
      files = await sessionFiles(handle,t);
      view = await read();
    }
    self.postMessage({view,cache});
  } catch (error) {
    self.postMessage({failure:{name:error.name,code:error.code,accounts:error.accounts,
      message:error.name === 'Error' ? error.message : ''}});
  }
};
