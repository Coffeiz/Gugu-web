export function notifyDesktopWindowPainted() {
  const painted = (window as Window & { guguDesktopBootPainted?: () => void }).guguDesktopBootPainted
  if (painted) requestAnimationFrame(() => requestAnimationFrame(() => painted()))
}

export function activeDesktopSecondaryBoot() {
  return document.querySelector<HTMLElement>('.desktop-secondary-boot:is(:target, [data-boot-active])')
}

export async function finishDesktopSecondaryBoot() {
  const boot = activeDesktopSecondaryBoot()
  if (!boot) return
  const waitForShown = (window as Window & { guguDesktopWaitForBootShown?: () => Promise<void> }).guguDesktopWaitForBootShown
  await waitForShown?.()
  await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
  boot.parentElement?.querySelector('.desktop-boot-shell')?.remove()
  boot.remove()
}
