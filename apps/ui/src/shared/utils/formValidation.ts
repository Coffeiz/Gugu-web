function isField(target: EventTarget | null) {
  return target instanceof HTMLInputElement || target instanceof HTMLSelectElement || target instanceof HTMLTextAreaElement
}

/** invalid 不冒泡，捕获阶段同时覆盖弹层和通过 form 属性关联的外部输入框。 */
export function listenForFormErrors(showError: (message: string) => void) {
  function onInvalid(event: Event) {
    const field = event.target
    if (event.defaultPrevented || !isField(field)) return
    event.preventDefault()
    if (field.form) {
      const first = Array.from(field.form.elements).find(item =>
        isField(item) && item.willValidate && !item.validity.valid)
      if (first !== field) return
    }
    field.focus()
    showError(field.validationMessage)
  }

  document.addEventListener('invalid', onInvalid, true)
  return () => document.removeEventListener('invalid', onInvalid, true)
}
