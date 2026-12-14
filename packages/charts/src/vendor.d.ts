// 仅描述渲染进程实际使用的第三方接口。
declare module 'svgdom' {
  export function createHTMLWindow(): Window & typeof globalThis
}
declare module 'mathjax' {
  const math: {
    init(config: Record<string, unknown>): Promise<unknown>
    texReset(): void
    tex2svgPromise(source: string, options: { display: boolean }): Promise<unknown>
    startup: { adaptor: {
      firstChild(container: unknown): unknown
      kind(node: unknown): string
      outerHTML(node: unknown): string
    } }
  }
  export default math
}
declare module 'fontkit' {
  export function openSync(path: string): { hasGlyphForCodePoint(point: number): boolean }
}
