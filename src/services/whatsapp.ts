import axios from 'axios';
import { env } from '../config/env';
import { logger } from '../config/logger';

const BASE_URL = `https://graph.facebook.com/${env.meta.apiVersion}/${env.meta.phoneId}`;

const headers = () => ({
  Authorization: `Bearer ${env.meta.accessToken}`,
  'Content-Type': 'application/json',
});

export async function sendTextMessage(to: string, text: string): Promise<void> {
  await axios.post(
    `${BASE_URL}/messages`,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'text',
      text: { body: text, preview_url: false },
    },
    { headers: headers() }
  );
}

export async function markAsRead(messageId: string): Promise<void> {
  try {
    await axios.post(
      `${BASE_URL}/messages`,
      { messaging_product: 'whatsapp', status: 'read', message_id: messageId },
      { headers: headers() }
    );
  } catch (err) {
    logger.warn('Falha ao marcar mensagem como lida', { messageId, err });
  }
}

export async function getMediaUrl(mediaId: string): Promise<string> {
  const { data } = await axios.get(
    `https://graph.facebook.com/${env.meta.apiVersion}/${mediaId}`,
    { headers: headers() }
  );
  return data.url as string;
}

export async function downloadMedia(url: string): Promise<Buffer> {
  const { data } = await axios.get(url, {
    headers: headers(),
    responseType: 'arraybuffer',
    httpsAgent: new (await import('https')).Agent({ rejectUnauthorized: false }),
  });
  return Buffer.from(data);
}

export async function sendInteractiveList(
  to: string,
  header: string,
  body: string,
  buttonLabel: string,
  sections: Array<{
    title: string;
    rows: Array<{ id: string; title: string; description?: string }>;
  }>
): Promise<void> {
  await axios.post(
    `${BASE_URL}/messages`,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'list',
        header: { type: 'text', text: header },
        body: { text: body },
        action: { button: buttonLabel, sections },
      },
    },
    { headers: headers() }
  );
}

export async function sendReplyButtons(
  to: string,
  body: string,
  buttons: Array<{ id: string; title: string }>
): Promise<void> {
  await axios.post(
    `${BASE_URL}/messages`,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id, title: b.title },
          })),
        },
      },
    },
    { headers: headers() }
  );
}

export async function sendTemplateMessage(
  to: string,
  templateName: string,
  languageCode: string,
  components?: unknown[]
): Promise<void> {
  await axios.post(
    `${BASE_URL}/messages`,
    {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: {
        name: templateName,
        language: { code: languageCode },
        components,
      },
    },
    { headers: headers() }
  );
}

export function parseIncomingMessage(body: Record<string, unknown>): {
  from: string;
  messageId: string;
  type: 'text' | 'audio' | 'image' | 'unknown';
  text?: string;
  audioId?: string;
  imageId?: string;
  imageCaption?: string;
  profileName: string;
} | null {
  try {
    const entry = (body.entry as Record<string, unknown>[])?.[0];
    const change = (entry?.changes as Record<string, unknown>[])?.[0];
    const value = change?.value as Record<string, unknown>;
    const message = (value?.messages as Record<string, unknown>[])?.[0];

    if (!message) return null;

    const from = message.from as string;
    const messageId = message.id as string;
    const type = message.type as string;
    const profileName =
      ((value?.contacts as Record<string, unknown>[])?.[0]?.profile as Record<string, unknown>)
        ?.name as string ?? '';

    if (type === 'text') {
      return { from, messageId, type: 'text', text: (message.text as Record<string, unknown>)?.body as string, profileName };
    }
    if (type === 'audio') {
      return { from, messageId, type: 'audio', audioId: (message.audio as Record<string, unknown>)?.id as string, profileName };
    }
    if (type === 'image') {
      const img = message.image as Record<string, unknown>;
      return { from, messageId, type: 'image', imageId: img?.id as string, imageCaption: img?.caption as string, profileName };
    }

    return { from, messageId, type: 'unknown', profileName };
  } catch {
    return null;
  }
}
