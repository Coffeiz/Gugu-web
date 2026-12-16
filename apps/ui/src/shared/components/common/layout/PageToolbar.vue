<template>
  <div class="page-toolbar glass-card">
    <slot />
  </div>
</template>

<style>
.page-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-xs);
  flex-wrap: wrap;
  flex-shrink: 0;
  position: relative;
  overflow: hidden;
}
.page-toolbar .page-toolbar__action.app-action-button.is-fit {
  min-width: var(--toolbar-action-min-width);
  font-size: var(--font-size-sm);
}
</style>
