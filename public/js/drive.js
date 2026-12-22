// Backup files in the user's own Google Drive. The permission used (drive.file)
// lets the app see only files it created itself.
const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
const FOLDER = 'Matkon';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';
const KEEP = 30;

async function call(token, url, opts = {}) {
  const res = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const err = new Error(`drive ${res.status} ${text.slice(0, 300)}`);
    err.code = /accessNotConfigured|SERVICE_DISABLED|has not been used/.test(text) ? 'drive/api-off'
      : res.status === 401 ? 'drive/expired'
        : res.status === 403 && /insufficient|scope/i.test(text) ? 'drive/no-permission' : 'drive/failed';
    throw err;
  }
  return res.status === 204 ? null : res;
}
const find = async (token, q, order = '') => {
  const p = new URLSearchParams({ q, fields: 'files(id,name)', pageSize: '200', spaces: 'drive' });
  if (order) p.set('orderBy', order);
  return (await (await call(token, `${API}?${p}`)).json()).files || [];
};

async function folderId(token, create) {
  const [f] = await find(token, `name = '${FOLDER}' and mimeType = '${FOLDER_TYPE}' and trashed = false`);
  if (f || !create) return f ? f.id : null;
  const res = await call(token, `${API}?fields=id`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: FOLDER, mimeType: FOLDER_TYPE })
  });
  return (await res.json()).id;
}

const NAME = /^matkon-backup-(\d{4}-\d{2}-\d{2})\.json$/;

// Newest first: [{id, date}]
export async function listBackups(token) {
  const folder = await folderId(token, false);
  if (!folder) return [];
  return (await find(token, `'${folder}' in parents and trashed = false`, 'name desc'))
    .map(f => ({ id: f.id, date: (f.name.match(NAME) || [])[1] })).filter(f => f.date)
    .sort((a, b) => b.date.localeCompare(a.date));
}

// One file for each day; a second backup on the same day replaces the first.
export async function writeBackup(token, date, data) {
  const folder = await folderId(token, true);
  const same = (await listBackups(token)).find(f => f.date === date);
  const body = JSON.stringify(data);
  if (same) {
    await call(token, `${UPLOAD}/${same.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  } else {
    const mark = 'matkon' + Math.random().toString(36).slice(2);
    const meta = JSON.stringify({ name: `matkon-backup-${date}.json`, parents: [folder], mimeType: 'application/json' });
    await call(token, `${UPLOAD}?uploadType=multipart`, {
      method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${mark}` },
      body: `--${mark}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${mark}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${mark}--`
    });
  }
  // The backup itself is done; failing to tidy old files is not an error.
  try {
    for (const f of (await listBackups(token)).slice(KEEP)) await call(token, `${API}/${f.id}`, { method: 'DELETE' });
  } catch (e) { console.warn('old backups', e); }
}

export async function readBackup(token, id) {
  return (await call(token, `${API}/${id}?alt=media`)).json();
}
