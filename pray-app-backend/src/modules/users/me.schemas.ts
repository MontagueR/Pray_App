import { z } from 'zod';

const channelSchema = z.enum(['PUSH', 'SMS']);
const frequencySchema = z.enum(['IMMEDIATE', 'DAILY_DIGEST', 'NEVER']);

export const updatePreferencesSchema = z
  .object({
    requestNoticeFrequency: frequencySchema,
    requestNoticeTimeLocal: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    requestNoticeChannels: z.array(channelSchema).min(1),
    activityNoticeFrequency: frequencySchema,
    activityNoticeTimeLocal: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
    activityNoticeChannels: z.array(channelSchema).min(1),
    timezone: z.string().min(1).max(64)
  })
  .superRefine((value, ctx) => {
    if (value.requestNoticeFrequency === 'DAILY_DIGEST' && !value.requestNoticeTimeLocal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'requestNoticeTimeLocal is required when requestNoticeFrequency is DAILY_DIGEST'
      });
    }

    if (value.activityNoticeFrequency === 'DAILY_DIGEST' && !value.activityNoticeTimeLocal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'activityNoticeTimeLocal is required when activityNoticeFrequency is DAILY_DIGEST'
      });
    }
  });
