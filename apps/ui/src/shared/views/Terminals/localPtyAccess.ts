import type { InjectionKey } from 'vue'

export const localDirectoriesKey: InjectionKey<() => Promise<{
  scope: string
  workspaces: { id: string; name: string }[]
}>> = Symbol('terminalDirectories')

type TerminalSize = { cols: number; rows: number }
type LocalPty = {
  open(size: TerminalSize, directoryId?: string): Promise<void>
  resize(size: TerminalSize): void
  input(data: string): void
  close(): Promise<void>
}

export type CreateLocalPty = (terminalId: string, callbacks: {
  output(data: string): void
  ready(): void
  exit(): void
  error(cause: unknown): void
  foreground(): boolean
}) => LocalPty

export const localPtyAccessKey: InjectionKey<CreateLocalPty> = Symbol('localPtyAccess')
