export function notifyDesktopWindowPainted() {
  const painted = (window as Window & { guguDesktopBootPainted?: () => void }).guguDesktopBootPainted
  if (painted) requestAnimationFrame(() => requestAnimationFrame(() => painted()))
}
