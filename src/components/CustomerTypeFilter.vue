<script setup lang="ts">
import type { CustomerType } from '@/types/crm'
const model = defineModel<CustomerType>({ required: true })
</script>
<template>
  <select v-model="model" aria-label="Tipo de cliente" class="h-8 px-2 rounded-sm border border-light-outline-variant bg-light-surface-container-low font-body text-body-sm">
    <option value="ALL">Todos los clientes</option>
    <option value="NATURAL">Persona natural</option>
    <option value="EMPRESA">Empresa</option>
  </select>
</template>
