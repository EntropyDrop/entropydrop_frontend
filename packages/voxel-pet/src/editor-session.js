import { loadDog, presetDog, readDogJSON, saveDog } from './config.js';

import { requestDownload } from './download.js';

// An epoch identifies the document and the last menu selection. Swift advances it
// before delivering a selection, so an old, queued slider message cannot win.
export function createEditorSession({ apply, finish, announce }, bridge = window.webkit?.messageHandlers?.voxelpupEditor) {
  let epoch = -1;
  let last = '';
  const receive = (value) => {
    if (!Number.isSafeInteger(value.epoch) || value.epoch <= epoch) return;
    const next = value.json ? readDogJSON(value.json) : presetDog('corgi');
    if (!next) throw new Error('无法读取桌宠造型，已保留原存档。');
    last = JSON.stringify(next);
    epoch = value.epoch;
    apply(next);
  };

  async function start() {
    if (!bridge) {
      const initial = loadDog();
      last = JSON.stringify(initial);
      apply(initial);
      return;
    }
    window.__voxelPupEditor = { receive, finish };
    receive(await bridge.postMessage({ type: 'ready' }));
  }

  function persist(dog) {
    const json = JSON.stringify(dog);
    if (last === json) return;
    if (!bridge) {
      last = json;
      saveDog(dog);
      return;
    }
    if (epoch < 0) return;
    last = json;
    bridge.postMessage({ type: 'dogUpdated', epoch, json }).then(receive).catch(() => {
      if (last === json) {
        last = '';
        announce('桌宠同步失败，当前造型仍在工坊中。');
      }
    });
  }

  async function download(file, filename) {
    if (bridge) {
      const bytes = new Uint8Array(file);
      let binary = '';
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      const result = await bridge.postMessage({ type: 'exportGLB', filename, base64: btoa(binary) });
      if (result === 'cancelled') return '已取消保存';
      if (result !== 'saved') throw new Error('没有收到保存回执');
      return '已保存带动作的 GLB 模型';
    }
    return requestDownload(file,filename);
  }
  return { start, persist, download };
}
