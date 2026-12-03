export interface PartImageInput {
  imageUrl?: string | null
  sku?: string | null
  name?: string | null
  description?: string | null
  category?: string | null
}

export interface PartImageMeta {
  src: string
  alt: string
  label: string
}

const FALLBACK_IMAGE = '/images/parts/repuesto-generico.svg'

function normalizeText(value?: string | null): string {
  return (value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
}

/**
 * Resuelve la imagen de un repuesto para el cotizador POS.
 * Prioriza `imageUrl` del backend (si existe) y luego asigna la ilustración
 * local específica según el tipo de repuesto, SKU o categoría.
 */
export function resolvePartImage(part: PartImageInput): PartImageMeta {
  const displayName = (part.name || part.description || part.sku || 'Repuesto Toyota').trim()
  const customUrl = part.imageUrl?.trim()
  if (customUrl) {
    return {
      src: customUrl,
      alt: `Imagen de ${displayName}`,
      label: displayName,
    }
  }

  const text = `${normalizeText(part.name)} ${normalizeText(part.description)} ${normalizeText(part.sku)}`
  const category = normalizeText(part.category)

  if (text.includes('cabina') || text.includes('polen') || text.includes('-cab-')) {
    return { src: '/images/parts/filtro-cabina.svg', alt: `Imagen de ${displayName}`, label: 'Filtro de Cabina' }
  }
  if (text.includes('filtro') && (text.includes('combustible') || text.includes('diesel') || text.includes('separador'))) {
    return { src: '/images/parts/filtro-combustible.svg', alt: `Imagen de ${displayName}`, label: 'Filtro de Combustible' }
  }
  if (text.includes('filtro') && (text.includes('aire') || text.includes('-air-'))) {
    return { src: '/images/parts/filtro-aire.svg', alt: `Imagen de ${displayName}`, label: 'Filtro de Aire' }
  }
  if (text.includes('filtro') || text.includes('-fil-')) {
    return { src: '/images/parts/filtro-aceite.svg', alt: `Imagen de ${displayName}`, label: 'Filtro de Aceite' }
  }
  if (text.includes('liquido') || text.includes('dot-4') || text.includes('dot4') || text.includes('-liq-')) {
    return { src: '/images/parts/liquido-frenos.svg', alt: `Imagen de ${displayName}`, label: 'Líquido de Frenos' }
  }
  if (text.includes('pastilla') || text.includes('-pad-') || text.includes('freno')) {
    return { src: '/images/parts/pastillas-freno.svg', alt: `Imagen de ${displayName}`, label: 'Pastillas de Freno' }
  }
  if (text.includes('bujia') || text.includes('-buj-') || text.includes('iridium')) {
    return { src: '/images/parts/bujias-iridium.svg', alt: `Imagen de ${displayName}`, label: 'Bujías Iridium' }
  }
  if (text.includes('embrague') || text.includes('-clu-') || text.includes('clutch')) {
    return { src: '/images/parts/kit-embrague.svg', alt: `Imagen de ${displayName}`, label: 'Kit de Embrague' }
  }
  if (text.includes('aceite') || text.includes('-oil-')) {
    return { src: '/images/parts/aceite-motor.svg', alt: `Imagen de ${displayName}`, label: 'Aceite de Motor' }
  }

  if (category.includes('filtro')) {
    return { src: '/images/parts/filtro-aceite.svg', alt: `Imagen de ${displayName}`, label: 'Filtros' }
  }
  if (category.includes('freno')) {
    return { src: '/images/parts/pastillas-freno.svg', alt: `Imagen de ${displayName}`, label: 'Frenos' }
  }
  if (category.includes('aceite')) {
    return { src: '/images/parts/aceite-motor.svg', alt: `Imagen de ${displayName}`, label: 'Aceites' }
  }
  if (category.includes('encendido')) {
    return { src: '/images/parts/bujias-iridium.svg', alt: `Imagen de ${displayName}`, label: 'Encendido' }
  }
  if (category.includes('embrague')) {
    return { src: '/images/parts/kit-embrague.svg', alt: `Imagen de ${displayName}`, label: 'Embrague' }
  }

  return {
    src: FALLBACK_IMAGE,
    alt: `Imagen de ${displayName}`,
    label: 'Repuesto Automotriz',
  }
}
