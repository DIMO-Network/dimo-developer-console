import type { replayIntegration } from '@sentry/nextjs';
import { scrubRecordingEvent } from './sentryScrub';

/**
 * How Session Replay records the console. Everything else is Sentry's default:
 * text and inputs are masked, attributes (a link's href) are not, and an
 * element with the sentry-block class is left out whole.
 */
export const REPLAY_OPTIONS: NonNullable<Parameters<typeof replayIntegration>[0]> = {
  beforeAddRecordingEvent: scrubRecordingEvent,
};
