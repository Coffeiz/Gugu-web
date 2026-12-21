/** 按目标尺寸排版后，用变换呈现窗口的尺寸和位置过渡。 */
export function animateChatBounds(
  shell: HTMLElement,
  from: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  to: Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>,
  duration = 220,
): Animation | null {
  if (!from.width || !from.height || !to.width || !to.height
    || typeof shell.animate !== 'function'
    || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null
  const x = from.left - to.left
  const y = from.top - to.top
  const widthScale = from.width / to.width
  const heightScale = from.height / to.height
  if (!x && !y && widthScale === 1 && heightScale === 1) return null
  const boundsAnimation = shell.animate(
    [
      { transformOrigin: 'top left', transform: `translate(${x}px, ${y}px) scale(${widthScale}, ${heightScale})` },
      { transformOrigin: 'top left', transform: 'none' },
    ],
    { duration, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
  )
  const content = shell.querySelector<HTMLElement>('.chat-message-viewport')
  const contentAnimation = content?.animate(
    [{ opacity: 0.45 }, { opacity: 1 }],
    { duration, easing: 'ease-out' },
  )
  if (contentAnimation) {
    boundsAnimation.addEventListener('cancel', () => contentAnimation.cancel(), { once: true })
  }
  return boundsAnimation
}
