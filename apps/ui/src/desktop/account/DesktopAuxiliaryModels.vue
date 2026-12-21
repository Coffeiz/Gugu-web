<script setup lang="ts">
import { provide } from 'vue'
import { hostModelsKey } from '@/components/common/profile/hostModels'
import ProfileByokPane from '@/components/common/profile/ProfileByokPane.vue'
import { hasDesktopAuxiliaryModelBridge, requestDesktopAuxiliaryModel } from './agent-model-transport'
import type { DesktopAuxiliaryModelCommand } from '@gugu/core/byok/contracts'

type Input<Action extends DesktopAuxiliaryModelCommand['action']> =
  Extract<DesktopAuxiliaryModelCommand, { action: Action }> extends { input: infer T } ? T : never

async function test(command: Extract<DesktopAuxiliaryModelCommand, { action: 'test' | 'preview' }>) {
  const result = await requestDesktopAuxiliaryModel(command)
  if (result && 'ok' in result) return { ...result, status: result.ok ? 'ok' : 'error' }
  throw new Error('本机模型未返回测试结果')
}

const scopes = new Map<string,string>()
provide(hostModelsKey, {
  async list(capability) {
    if (capability === 'llm') return null
    const result = await requestDesktopAuxiliaryModel({ action: 'hostModels', capability })
    if (!result || !('catalog' in result)) return null
    scopes.set(capability, result.scope)
    return result.catalog
  },
  async select(capability, id) {
    if (capability !== 'llm') await requestDesktopAuxiliaryModel({ action: 'hostModels', capability, id, scope: scopes.get(capability) })
  },
})

const deviceApi = {
  async list() {
    const result = await requestDesktopAuxiliaryModel({ action: 'list' })
    if (result && 'items' in result) return result
    throw new Error('无法读取本机模型列表')
  },
  selectCloudImage: () => requestDesktopAuxiliaryModel({ action: 'selectCloudImage' }),
  selectCloudVoice: () => requestDesktopAuxiliaryModel({ action: 'selectCloudVoice' }),
  create: (input: Input<'create'>) => requestDesktopAuxiliaryModel({ action: 'create', input }),
  update: (id: number, input: Input<'update'>) => requestDesktopAuxiliaryModel({ action: 'update', id, input }),
  remove: (id: number) => requestDesktopAuxiliaryModel({ action: 'delete', id }),
  test: (id: number) => test({ action: 'test', id }),
  testPreview: (input: Input<'preview'>) => test({ action: 'preview', input }),
  async modelsPreview(input: Input<'models'>) {
    const result = await requestDesktopAuxiliaryModel({ action: 'models', input })
    if (result && 'models' in result) return result
    throw new Error('无法读取 Provider 模型列表')
  },
}
</script>

<template>
  <ProfileByokPane v-if="hasDesktopAuxiliaryModelBridge()" :device-api="deviceApi" />
</template>
