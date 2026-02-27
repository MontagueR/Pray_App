import { createSign } from 'node:crypto';
import * as http2 from 'node:http2';
import twilio from 'twilio';
import { env } from '../../config/env.js';

export type DeliveryInput = {
  channel: 'SMS' | 'PUSH';
  recipientPhone: string | null;
  payload: Record<string, unknown>;
};

export type DeliveryResult = {
  outcome: 'SENT' | 'SKIPPED' | 'RETRY' | 'FAILED';
  error?: string;
};

type TwilioLikeError = {
  code?: number;
  status?: number;
  message?: string;
};

type ApnsResponse = {
  status: number;
  body?: Record<string, unknown> | null;
};

export async function deliverNotification(input: DeliveryInput): Promise<DeliveryResult> {
  if (env.NODE_ENV === 'test') {
    const forced = input.payload.__testOutcome;
    if (forced === 'SENT' || forced === 'SKIPPED' || forced === 'RETRY' || forced === 'FAILED') {
      const forcedError =
        typeof input.payload.__testError === 'string' && input.payload.__testError.length > 0
          ? input.payload.__testError
          : forced === 'SENT'
            ? undefined
            : 'TEST_FORCED_OUTCOME';
      return { outcome: forced, error: forcedError };
    }
  }

  if (env.NOTIFICATION_PROVIDER_MODE === 'mock') {
    // eslint-disable-next-line no-console
    console.log(`[notify:mock] channel=${input.channel} payload=${JSON.stringify(input.payload)}`);
    return { outcome: 'SENT' };
  }

  if (input.channel === 'SMS') {
    return deliverSms(input);
  }

  return deliverPush(input);
}

async function deliverSms(input: DeliveryInput): Promise<DeliveryResult> {
  if (!input.recipientPhone) {
    return { outcome: 'FAILED', error: 'RECIPIENT_PHONE_MISSING' };
  }

  if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN) {
    return { outcome: 'FAILED', error: 'TWILIO_CONFIG_MISSING' };
  }

  if (!env.TWILIO_MESSAGING_SERVICE_SID && !env.TWILIO_FROM_NUMBER) {
    return { outcome: 'FAILED', error: 'TWILIO_SENDER_MISSING' };
  }

  try {
    const client = twilio(env.TWILIO_ACCOUNT_SID, env.TWILIO_AUTH_TOKEN);
    const body = renderSmsBody(input.payload);

    await client.messages.create({
      to: input.recipientPhone,
      body,
      ...(env.TWILIO_MESSAGING_SERVICE_SID
        ? { messagingServiceSid: env.TWILIO_MESSAGING_SERVICE_SID }
        : { from: env.TWILIO_FROM_NUMBER })
    });

    return { outcome: 'SENT' };
  } catch (error) {
    return mapTwilioSmsError(error);
  }
}

async function deliverPush(input: DeliveryInput): Promise<DeliveryResult> {
  const deviceToken = extractPushDeviceToken(input.payload);
  if (!deviceToken) {
    return { outcome: 'SKIPPED', error: 'PUSH_DEVICE_TOKEN_MISSING' };
  }

  if (!hasApnsConfig()) {
    return { outcome: 'FAILED', error: 'APNS_CONFIG_MISSING' };
  }

  try {
    const response = await sendApnsNotification({
      deviceToken,
      payload: buildApnsPayload(input.payload)
    });
    return mapApnsResponse(response);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'APNS_SEND_FAILED';
    return { outcome: 'RETRY', error: `APNS_RETRY:${message}` };
  }
}

export function mapTwilioSmsError(error: unknown): DeliveryResult {
  const value = error as TwilioLikeError | undefined;
  const status = value?.status;
  const code = value?.code;
  const message = value?.message ?? 'TWILIO_SEND_FAILED';

  if (status === 429 || code === 20429) {
    return { outcome: 'RETRY', error: `TWILIO_RATE_LIMIT:${message}` };
  }

  if (typeof status === 'number' && status >= 500) {
    return { outcome: 'RETRY', error: `TWILIO_SERVER_ERROR:${message}` };
  }

  if (typeof status === 'number' && status >= 400 && status < 500) {
    return { outcome: 'FAILED', error: `TWILIO_REJECTED:${message}` };
  }

  return { outcome: 'RETRY', error: `TWILIO_UNKNOWN:${message}` };
}

function hasApnsConfig() {
  return Boolean(env.APNS_KEY_ID) && Boolean(env.APNS_TEAM_ID) && Boolean(env.APNS_BUNDLE_ID) && Boolean(env.APNS_PRIVATE_KEY);
}

export function extractPushDeviceToken(payload: Record<string, unknown>) {
  const token = payload.deviceToken;
  if (typeof token === 'string' && token.trim().length > 0) {
    return token.trim();
  }
  return null;
}

function buildApnsPayload(payload: Record<string, unknown>) {
  const type = typeof payload.type === 'string' ? payload.type : 'Notification';
  const body =
    type === 'PRAYER_ACTIVITY'
      ? payload.outwardIdentity === 'ANONYMOUS'
        ? 'Someone prayed for your request.'
        : 'A member prayed for your request.'
      : 'You have a new Pray! notification.';

  return {
    aps: {
      alert: {
        title: 'Pray!',
        body
      },
      sound: 'default'
    }
  };
}

type SendApnsInput = {
  deviceToken: string;
  payload: Record<string, unknown>;
};

async function sendApnsNotification(input: SendApnsInput): Promise<ApnsResponse> {
  const host = env.APNS_USE_SANDBOX ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  const client = http2.connect(host);

  const token = buildApnsJwt();
  const body = JSON.stringify(input.payload);

  return new Promise<ApnsResponse>((resolve, reject) => {
    client.on('error', reject);

    const req = client.request({
      ':method': 'POST',
      ':path': `/3/device/${input.deviceToken}`,
      authorization: `bearer ${token}`,
      'apns-topic': env.APNS_BUNDLE_ID!,
      'content-type': 'application/json'
    });

    let statusCode = 0;
    let responseBody = '';

    req.on('response', (headers) => {
      statusCode = Number(headers[':status'] ?? 0);
    });

    req.setEncoding('utf8');
    req.on('data', (chunk: string) => {
      responseBody += chunk;
    });

    req.on('end', () => {
      client.close();
      const parsedBody = responseBody ? safeJsonParse(responseBody) : null;
      resolve({ status: statusCode, body: parsedBody });
    });

    req.on('error', (error) => {
      client.close();
      reject(error);
    });

    req.end(body);
  });
}

function safeJsonParse(value: string) {
  try {
    return JSON.parse(value) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function buildApnsJwt() {
  const header = base64UrlEncode(JSON.stringify({ alg: 'ES256', kid: env.APNS_KEY_ID! }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: env.APNS_TEAM_ID!,
      iat: Math.floor(Date.now() / 1000)
    })
  );

  const unsigned = `${header}.${payload}`;
  const signer = createSign('sha256');
  signer.update(unsigned);
  signer.end();
  const privateKey = env.APNS_PRIVATE_KEY!.replace(/\\n/g, '\n');
  const signature = signer.sign(privateKey).toString('base64url');
  return `${unsigned}.${signature}`;
}

function base64UrlEncode(value: string) {
  return Buffer.from(value).toString('base64url');
}

export function mapApnsResponse(response: ApnsResponse): DeliveryResult {
  if (response.status === 200) {
    return { outcome: 'SENT' };
  }

  const reason =
    response.body && typeof response.body.reason === 'string' ? response.body.reason : `HTTP_${response.status}`;
  const errorCode = `APNS_${reason}`;

  if (response.status === 429 || response.status >= 500) {
    return { outcome: 'RETRY', error: errorCode };
  }

  if (
    reason === 'BadDeviceToken' ||
    reason === 'DeviceTokenNotForTopic' ||
    reason === 'Unregistered' ||
    reason === 'PayloadEmpty' ||
    reason === 'BadTopic'
  ) {
    return { outcome: 'FAILED', error: errorCode };
  }

  if (response.status >= 400 && response.status < 500) {
    return { outcome: 'FAILED', error: errorCode };
  }

  return { outcome: 'RETRY', error: errorCode };
}

function renderSmsBody(payload: Record<string, unknown>) {
  const type = typeof payload.type === 'string' ? payload.type : 'Notification';

  if (type === 'PRAYER_ACTIVITY') {
    const outwardIdentity = payload.outwardIdentity === 'ANONYMOUS' ? 'Someone' : 'A member';
    return `${outwardIdentity} prayed for your request.`;
  }

  return 'You have a new Pray! notification.';
}
