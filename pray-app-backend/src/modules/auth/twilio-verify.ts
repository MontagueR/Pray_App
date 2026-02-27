import { env } from '../../config/env.js';

type VerificationCreateResponse = {
  sid?: string;
};

type VerificationCheckResponse = {
  sid?: string;
  status?: string;
};

type VerifyService = {
  verifications: {
    create(input: { to: string; channel: 'sms' }): Promise<VerificationCreateResponse>;
  };
  verificationChecks: {
    create(input: { to: string; code: string; verificationSid?: string }): Promise<VerificationCheckResponse>;
  };
};

export type TwilioVerifyClient = {
  verify: {
    v2: {
      services(serviceSid: string): VerifyService;
    };
  };
};

type TwilioLikeError = {
  code?: number;
  status?: number;
  message?: string;
};

type TwilioVerifyErrorMapping = {
  appCode: string;
  status: number;
  message: string;
};

export function hasTwilioVerifyConfig() {
  return Boolean(env.TWILIO_ACCOUNT_SID) && Boolean(env.TWILIO_AUTH_TOKEN) && Boolean(env.TWILIO_VERIFY_SERVICE_SID);
}

export function buildTwilioVerifyProviderRef(verificationSid?: string | null) {
  if (!verificationSid) {
    return 'TWILIO_VERIFY';
  }

  return `TWILIO_VERIFY:${verificationSid}`;
}

export function parseTwilioVerifyProviderRef(providerRef?: string | null) {
  if (!providerRef) {
    return null;
  }

  const prefix = 'TWILIO_VERIFY:';
  if (!providerRef.startsWith(prefix)) {
    return null;
  }

  const sid = providerRef.slice(prefix.length);
  return sid.length ? sid : null;
}

function getTwilioStatus(error: unknown) {
  const value = error as TwilioLikeError | undefined;
  if (typeof value?.status === 'number') {
    return value.status;
  }
  return null;
}

function getTwilioCode(error: unknown) {
  const value = error as TwilioLikeError | undefined;
  if (typeof value?.code === 'number') {
    return value.code;
  }
  return null;
}

export function mapTwilioVerifyError(error: unknown): TwilioVerifyErrorMapping {
  const status = getTwilioStatus(error);
  const code = getTwilioCode(error);

  if (status === 429 || code === 20429) {
    return {
      appCode: 'AUTH_OTP_PROVIDER_RATE_LIMITED',
      status: 429,
      message: 'OTP provider rate limit reached. Please try again shortly.'
    };
  }

  if (status === 400 || status === 404 || code === 60200 || code === 60203 || code === 60212) {
    return {
      appCode: 'AUTH_OTP_PROVIDER_REJECTED',
      status: 502,
      message: 'OTP provider rejected the verification request.'
    };
  }

  return {
    appCode: 'AUTH_OTP_PROVIDER_UNAVAILABLE',
    status: 502,
    message: 'OTP provider is currently unavailable.'
  };
}

async function createTwilioVerifyClient() {
  const twilio = await import('twilio');
  return twilio.default(env.TWILIO_ACCOUNT_SID!, env.TWILIO_AUTH_TOKEN!) as unknown as TwilioVerifyClient;
}

export async function sendOtpViaTwilioVerifyWithClient(client: TwilioVerifyClient, phone: string, serviceSid: string) {
  const verification = await client.verify.v2.services(serviceSid).verifications.create({
    to: phone,
    channel: 'sms'
  });

  return {
    providerRef: buildTwilioVerifyProviderRef(verification.sid)
  };
}

export async function sendOtpViaTwilioVerify(phone: string) {
  const client = await createTwilioVerifyClient();
  return sendOtpViaTwilioVerifyWithClient(client, phone, env.TWILIO_VERIFY_SERVICE_SID!);
}

export async function checkOtpViaTwilioVerifyWithClient(
  client: TwilioVerifyClient,
  input: {
    phone: string;
    code: string;
    providerRef?: string | null;
    serviceSid: string;
  }
) {
  const verificationSid = parseTwilioVerifyProviderRef(input.providerRef);
  const check = await client.verify.v2.services(input.serviceSid).verificationChecks.create({
    to: input.phone,
    code: input.code,
    ...(verificationSid ? { verificationSid } : {})
  });

  return {
    approved: check.status === 'approved',
    checkSid: check.sid ?? null,
    status: check.status ?? null
  };
}

export async function checkOtpViaTwilioVerify(input: { phone: string; code: string; providerRef?: string | null }) {
  const client = await createTwilioVerifyClient();
  return checkOtpViaTwilioVerifyWithClient(client, {
    ...input,
    serviceSid: env.TWILIO_VERIFY_SERVICE_SID!
  });
}
