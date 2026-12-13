// 桌面预览插件由 Electron 开发脚本提供，UI 只依赖其 Vite 接口。
declare module '*/vite-core-preview.mjs' {
  export function desktopCorePreview(desktopRoot: string): import('vite').Plugin
}
