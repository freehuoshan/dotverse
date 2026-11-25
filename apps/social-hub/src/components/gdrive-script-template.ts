export const GDRIVE_APPS_SCRIPT_TEMPLATE = `// DotVerse 自有 Google Drive 存储桥接脚本（已内置严格目录隔离，仅限 DotVerse/ 目录）
// 部署步骤：粘贴到 https://script.google.com → 点「部署」→「新建部署」→「Web 应用」
//   执行身份：我 (Me) ｜ 谁可以访问：所有人 (Anyone) → 复制生成的 /exec 网址
const UPLOAD_TOKEN = 'replace-with-your-secret-token'; // 改成你的自定义密钥，与 DotVerse 中 Token 一致
const ROOT_FOLDER_NAME = 'DotVerse';

function getOrCreateFolder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function getRootFolder_() {
  const it = DriveApp.getRootFolder().getFoldersByName(ROOT_FOLDER_NAME);
  return it.hasNext() ? it.next() : null;
}

// 严格目录沙盒校验：确保文件必须位于 DotVerse/ 或 DotVerse/media/ 下，禁止越权访问盘内任何其它文件
function isInsideDotVerse_(file, root) {
  if (!root || file.isTrashed()) return false;
  const rootId = root.getId();
  const parents = file.getParents();
  while (parents.hasNext()) {
    const p = parents.next();
    if (p.getId() === rootId) return true;
    const grand = p.getParents();
    while (grand.hasNext()) {
      if (grand.next().getId() === rootId) return true;
    }
  }
  return false;
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  try {
    const id = e && e.parameter && e.parameter.id;
    if (!id) return jsonOut_({ ok: true, service: 'dotverse-gdrive-bridge', scope: ROOT_FOLDER_NAME });
    const root = getRootFolder_();
    const file = DriveApp.getFileById(id);
    const access = file.getSharingAccess();
    const isPublic = access === DriveApp.Access.ANYONE_WITH_LINK || access === DriveApp.Access.ANYONE;
    if (!isInsideDotVerse_(file, root) || !isPublic) {
      return jsonOut_({ ok: false, error: 'Forbidden: 仅允许读取 DotVerse 目录下的公开文件' });
    }
    return ContentService.createTextOutput(file.getBlob().getDataAsString('UTF-8'))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    if (UPLOAD_TOKEN && data.token !== UPLOAD_TOKEN) {
      return jsonOut_({ ok: false, error: 'Unauthorized: Token 不匹配' });
    }
    const execUrl = ScriptApp.getService().getUrl();
    const root = getOrCreateFolder_(DriveApp.getRootFolder(), ROOT_FOLDER_NAME);

    if (data.action === 'delete') {
      const target = DriveApp.getFileById(data.id);
      if (!isInsideDotVerse_(target, root)) {
        return jsonOut_({ ok: false, error: 'Forbidden: 禁止删除 DotVerse 目录以外的文件' });
      }
      target.setTrashed(true);
      return jsonOut_({ ok: true, deleted: data.id });
    }
    if (data.action === 'putBlob') {
      const mediaFolder = getOrCreateFolder_(root, 'media');
      const bytes = Utilities.base64Decode(data.base64 || '');
      const blob = Utilities.newBlob(bytes, data.mimeType || 'application/octet-stream', data.fileName || 'file.bin');
      const file = mediaFolder.createFile(blob);
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      const isImg = String(data.mimeType || '').indexOf('image/') === 0;
      const url = isImg ? 'https://lh3.googleusercontent.com/d/' + file.getId() : execUrl + '?id=' + file.getId();
      return jsonOut_({ ok: true, id: file.getId(), url: url });
    }
    if (data.id) {
      const existing = DriveApp.getFileById(data.id);
      if (!isInsideDotVerse_(existing, root)) {
        return jsonOut_({ ok: false, error: 'Forbidden: 禁止修改 DotVerse 目录以外的文件' });
      }
      existing.setContent(String(data.content || '{}'));
      return jsonOut_({ ok: true, id: existing.getId(), url: execUrl + '?id=' + existing.getId(), updated: true });
    }
    const safeName = String(data.key || ('doc-' + Date.now() + '.json')).replace(/\\//g, '__');
    const file = root.createFile(safeName, String(data.content || '{}'), 'application/json');
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return jsonOut_({ ok: true, id: file.getId(), url: execUrl + '?id=' + file.getId() });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err) });
  }
}`;
