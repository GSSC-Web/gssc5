import { expect, test } from 'vitest';

import { DEFAULT_PUBLIC_APP_ORIGIN, PublicApp, resolvePublicAppOrigin } from './public-app';

// @relation(GSSC-MLLR-783, scope=range_start, role=Test)
test('GSSC-MLLR-783 Public Frontend origin', () => {
  expect(resolvePublicAppOrigin('')).toBe(DEFAULT_PUBLIC_APP_ORIGIN);
  expect(resolvePublicAppOrigin('http://public.internal:4200/')).toBe('http://public.internal:4200');
  expect(new PublicApp().origin).toBe(resolvePublicAppOrigin());
});
// @relation(GSSC-MLLR-783, scope=range_end, role=Test)
