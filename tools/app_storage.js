// Loaded only by the local Python server.
const appStore = (() => {
  async function request(action, path, body) {
    const res = await fetch('/storage/' + action, {
      method: 'POST', headers: { 'X-Path': encodeURIComponent(JSON.stringify(path)) },
      body, keepalive: action === 'settings'
    });
    if (res.status === 404) throw new DOMException(await res.text(), 'NotFoundError');
    if (!res.ok) throw new Error(await res.text());
    return res;
  }
  let settings, pending = Promise.resolve();
  return {
    async start(init) {
      try {
        const data = await (await request('settings', [])).json();
        settings = data.settings;
        this.root = data.root;
        await request('mkdir', [DATA_DIR]);
        $('folderStatus').textContent = '保存先：' + data.root + '/' + DATA_DIR;
        $('folderStatus').className = 'status ok';
        await loadEquipment();
        await init();
      } catch (e) {
        const status = document.getElementById('folderStatus');
        status.className = 'status ng';
        status.textContent = '起動エラー：' + e.message;
      }
    },
    async list(dir) {
      try { return await (await request('list', dir)).json(); }
      catch (e) { if (e.name === 'NotFoundError') return []; throw e; }
    },
    async read(dir, name) {
      const data = await (await request('read', [...dir, name])).blob();
      return name.endsWith('.png') ? data.slice(0, data.size, 'image/png') : data;
    },
    async exists(dir, name) {
      try { await request('exists', [...dir, name]); return true; }
      catch (e) { if (e.name === 'NotFoundError') return false; throw e; }
    },
    write(dir, name, body, replace = false) {
      return request(replace ? 'replace' : 'write', [...dir, name], body);
    },
    getItem(key) { return settings[key] ?? null; },
    setItem(key, value) {
      settings[key] = value;
      pending = pending.then(() => request('settings', [], JSON.stringify({ [key]: value })))
        .catch(e => log('設定の保存に失敗しました：' + e.message));
    }
  };
})();
