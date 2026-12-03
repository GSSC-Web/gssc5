import { expect, test } from 'vitest';

import { DEFAULT_MEMBERS_APP_ORIGIN, MembersApp, resolveMembersAppOrigin } from './members-app';

// @relation(GSSC-PLLR-403, scope=range_start, role=Test)
test('GSSC-PLLR-403 Member Frontend origin', () => {
  expect(resolveMembersAppOrigin('')).toBe(DEFAULT_MEMBERS_APP_ORIGIN);
  expect(resolveMembersAppOrigin('http://members.internal:4201/')).toBe(
    'http://members.internal:4201',
  );
  expect(new MembersApp().origin).toBe(resolveMembersAppOrigin());
});
// @relation(GSSC-PLLR-403, scope=range_end, role=Test)
