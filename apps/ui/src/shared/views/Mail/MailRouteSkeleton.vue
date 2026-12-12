<script setup lang="ts">
defineProps({ contacts: Boolean })
</script>

<template>
  <div class="mail-page" :class="{ 'contacts-page': contacts }">
    <div class="mail-columns">
      <div class="mail-folders glass-card"><div class="mail-pane-toolbar" /></div>
      <div class="mail-list glass-card"><div class="mail-pane-toolbar" /></div>
      <div class="mail-content glass-card"><div v-if="!contacts" class="mail-pane-toolbar" /></div>
    </div>
  </div>
</template>

<style scoped src="./mail-layout.css"></style>
