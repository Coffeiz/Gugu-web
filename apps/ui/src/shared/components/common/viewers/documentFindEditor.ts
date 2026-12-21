import { StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view'

import type { DocumentMatch } from './documentFind'

const setFindMarks = StateEffect.define<{ matches?: readonly DocumentMatch[]; active?: DocumentMatch }>()
const matchMark = Decoration.mark({ class: 'document-find-match' })
const activeMark = Decoration.mark({ class: 'document-find-current' })

export const documentFindExtension = StateField.define<{ matches: DecorationSet; active: DecorationSet }>({
  create: () => ({ matches: Decoration.none, active: Decoration.none }),
  update(value, transaction) {
    if (transaction.docChanged) value = { matches: Decoration.none, active: Decoration.none }
    for (const effect of transaction.effects) {
      if (!effect.is(setFindMarks)) continue
      const { matches, active } = effect.value
      value = {
        matches: matches ? Decoration.set(matches.map(({ from, to }) => matchMark.range(from, to))) : value.matches,
        active: active ? Decoration.set([activeMark.range(active.from, active.to)]) : Decoration.none,
      }
    }
    return value
  },
  provide: field => [
    EditorView.decorations.from(field, value => value.matches),
    EditorView.decorations.from(field, value => value.active),
  ],
})

export function updateEditorFind(view: EditorView, active?: DocumentMatch, matches?: readonly DocumentMatch[], reveal = false) {
  if (!view.state.field(documentFindExtension, false)) return
  view.dispatch({ effects: [
    setFindMarks.of({ matches, active }),
    ...(active && reveal ? [EditorView.scrollIntoView(active.from, { y: 'center' })] : []),
  ] })
}
