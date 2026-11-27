import type { CustomerType } from '@/types/crm'

export function matchesCustomerType(type: CustomerType, documentType: string, documentNumber: string): boolean {
  const company = documentType === 'RUC' && documentNumber.startsWith('20')
  return type === 'ALL' || (type === 'EMPRESA' ? company : !company)
}

export function normalizeCustomerName(name: string, company: boolean): string {
  const acronyms = new Set(['sa', 'sac', 'saa', 'srl', 'eirl', 'scrl'])
  return name.trim().replace(/\s+/gu, ' ').toLocaleLowerCase('es-PE').replace(/\p{L}+(?:\.\p{L}+)*\.?/gu, word =>
    company && acronyms.has(word.replace(/\./g, '')) ? word.toLocaleUpperCase('es-PE') : word.charAt(0).toLocaleUpperCase('es-PE') + word.slice(1),
  )
}
