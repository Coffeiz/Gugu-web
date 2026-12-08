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
export function createHtmlPreviewDocument(source: string, position?: { left: number; top: number }): string {
  const scrollBridge = position ? `<script>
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
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${HTML_PREVIEW_CSP}"><base href="about:srcdoc">${scrollBridge}${source}`
}
