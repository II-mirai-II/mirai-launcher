/**
 * Shim de "@xmcl/core/utils".
 *
 * O build CJS/ESM de @xmcl/installer (>= 6.3.1) importa "@xmcl/core/utils", subcaminho que o
 * @xmcl/core 2.16.x não exporta (bug de empacotamento upstream). O installer só usa `isNotNull`,
 * então o bundle do main redireciona esse import para este arquivo (ver electron.vite.config.ts).
 * Pode ser removido quando o upstream corrigir.
 */
export function isNotNull<T>(value: T | undefined | null): value is T {
  return value !== undefined && value !== null
}
