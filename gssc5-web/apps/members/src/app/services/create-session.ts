// @relation(GSSC-MLLR-782, scope=range_start, role=Implementation)
/**
 * Modification identity for one editor instance's unsaved create.
 * Distinct from every stored row and from every other instance's create session.
 */
export function createSessionResourceId(catalog: string): string {
  return `${catalog}:new:${crypto.randomUUID()}`;
}
// @relation(GSSC-MLLR-782, scope=range_end, role=Implementation)
