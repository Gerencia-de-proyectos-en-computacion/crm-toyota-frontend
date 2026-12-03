# Mejoras POS y clientes

- POS: seleccionar aceite 5W-30 (S/ 165) añade automáticamente un servicio de S/ 35 y muestra total S/ 200 sin descuento. Agregar filtro de aceite (S/ 45) mantiene una sola mano de obra. Si el cliente solo lleva el repuesto, el recepcionista puede retirar la línea automática (persistiendo la exclusión en `excludedAutoLaborRateIds` y permitiendo restaurarla con `+ Restaurar MO`), y al eliminar todos los repuestos asociados la exclusión se limpia automáticamente. El kit conserva su tarifa y evita cargos individuales cubiertos.
- El catálogo permite asignar o quitar una tarifa automática por repuesto desde su modal. Los importes se editan desde Tarifario de Mano de Obra. Los totales del guardado se sincronizan con la respuesta del servidor; no se envían las líneas automáticas como manuales.
- Registro: capitalización por palabra al salir del campo y al enviar; backend también normaliza.
- Filtro Todos / Persona natural / Empresa en Clientes y Vehículos, POS y Gestión de Cotizaciones, combinado con los buscadores existentes. RUC 10 cuenta como persona natural; RUC 20, empresa. El selector de vehículo/cliente en POS cierra con clic fuera (`onClickOutside`), cambio de foco (`@focusout`) o `Esc`.

## Validación local

Instalar con `npm ci`, ejecutar `npm run test:unit`, `npm run build`, y `npm run dev`. Usar el backend actualizado con las migraciones V4 y V5. Comprobar visualmente los filtros, la edición de catálogo, kits, descuentos y PDF antes de producción.
