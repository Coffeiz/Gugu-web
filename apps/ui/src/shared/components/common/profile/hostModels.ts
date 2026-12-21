import type { InjectionKey } from 'vue'
import type { HostModelCatalog, HostModelCapability } from '@gugu/core/byok/contracts'

export interface HostModels {
  list(kind: HostModelCapability): Promise<HostModelCatalog | null>
  select(kind: HostModelCapability, id: string): Promise<void>
}
export const hostModelsKey: InjectionKey<HostModels> = Symbol('hostModels')
