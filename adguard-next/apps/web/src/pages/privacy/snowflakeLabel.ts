import type { SnowflakeStatus } from '@adguard/api-client';

export const snowflakeLabel = (f: SnowflakeStatus | undefined) => {
  if (!f) return '…';
  if (!f.enabled) return 'Off';

  return f.ready ? 'Running' : 'Starting, about 1 minute';
};
