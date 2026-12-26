export function requestDownload(file,filename) {
  const url = URL.createObjectURL(new Blob([file], { type: 'model/gltf-binary' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return 'GLB 已生成，已向浏览器请求下载';
}
