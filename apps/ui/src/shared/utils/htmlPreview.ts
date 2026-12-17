import { isRelativeFileLink } from './fileLinks'

const HTML_PREVIEW_CSP = [
  'default-src data: blob: http: https:',
  "script-src 'unsafe-inline' 'unsafe-eval' data: blob: http: https:",
  'connect-src http: https: ws: wss:',
  "object-src 'none'",
  'frame-src data: blob: http: https:',
  'form-action http: https:',
  'base-uri about:',
  'img-src data: blob: http: https:',
  "style-src 'unsafe-inline' data: blob: http: https:",
  'font-src data: blob: http: https:',
  'media-src data: blob: http: https:',
].join('; ')

/**
 * Build the isolated srcdoc used by the HTML previewer.
 * `about:srcdoc` as the base keeps fragment-only links inside the uploaded
 * document instead of resolving them against the Gugu page URL.
 */
export function createHtmlPreviewDocument(source: string, position?: { left: number; top: number }, localImages = false): string {
  // 嵌入本地图片的静态文档只允许预览器自己的滚动和历史脚本运行。
  const nonce = localImages ? btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16)))) : ''
  const policy = nonce ? HTML_PREVIEW_CSP.replace(/script-src [^;]+/, `script-src 'nonce-${nonce}'`) : HTML_PREVIEW_CSP
  const scrollBridge = position ? `<script${nonce ? ` nonce="${nonce}"` : ''}>
    (() => {
      const previewHistory = [window.location.href];
      let previewIndex = 0;
      let previewTarget;
      function reportPreviewHistory() {
        parent.postMessage({
          type: 'gugu-html-preview-history',
          back: previewIndex > 0,
          forward: previewIndex < previewHistory.length - 1
        }, '*');
      }
      function syncPreviewLocation() {
        const current = window.location.href;
        if (current !== previewTarget && current !== previewHistory[previewIndex]) {
          previewHistory.splice(previewIndex + 1, Infinity, current);
          previewIndex++;
        }
        previewTarget = undefined;
        reportPreviewHistory();
      }
      window.addEventListener('hashchange', syncPreviewLocation);
      window.addEventListener('message', event => {
        if (event.source !== parent || event.data?.type !== 'gugu-html-preview-traverse') return;
        const direction = event.data.direction;
        if (direction === 0) {
          reportPreviewHistory();
          return;
        }
        if (previewTarget || (direction !== -1 && direction !== 1)) return;
        syncPreviewLocation();
        const next = previewIndex + direction;
        const target = previewHistory[next];
        if (!target) return;
        previewIndex = next;
        if (target === window.location.href) {
          reportPreviewHistory();
          return;
        }
        previewTarget = target.includes('#') ? target : target + '#';
        previewHistory[next] = previewTarget;
        window.location.replace(previewTarget);
      });
      window.addEventListener('load', () => {
        window.scrollTo(${JSON.stringify(position.left)}, ${JSON.stringify(position.top)});
        window.addEventListener('scroll', () => {
          parent.postMessage({ type: 'gugu-html-preview-scroll', left: window.scrollX, top: window.scrollY }, '*');
        }, { passive: true });
      }, { once: true });
    })();
  </script>` : ''
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><base href="about:srcdoc">${scrollBridge}${source}`
}

// 在脱离浏览上下文的文档里处理静态 HTML，不在宿主页面触发网络请求或执行用户脚本。
export function inspectPreviewImages(source: string) {
  if (!/<img\b/i.test(source)) return
  const doc = document.implementation.createHTMLDocument('')
  doc.documentElement.innerHTML = source
  if (doc.querySelector('base[href], iframe, object, embed')) return
  const images = groupRelativeImages(doc.images)
  if (!images.size) return
  const interactive = !!doc.querySelector('script')
    || [...doc.querySelectorAll('*')].some(node => node.getAttributeNames().some(name => /^on/i.test(name)))
  return { doc, images, interactive }
}

export function groupRelativeImages(elements: Iterable<HTMLImageElement>) {
  const images = new Map<string, HTMLImageElement[]>()
  for (const img of elements) {
    const path = img.getAttribute('src')?.trim()
    if (!path || !isRelativeFileLink(path)) continue
    const list = images.get(path) ?? []
    list.push(img)
    images.set(path, list)
  }
  return images
}

// 隔离窗口不能读取宿主的 blob URL，图片仅在预览副本里内联。
export function previewImageData(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}
