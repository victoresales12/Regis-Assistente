import axios from 'axios';
import { db } from '../config/database';
import { logger } from '../config/logger';
import { env } from '../config/env';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';

export function getAuthUrl(userId: string): string {
  const params = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: env.google.redirectUri,
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/calendar.events',
    access_type: 'offline',
    prompt: 'consent',
    state: userId,
  });
  return `${GOOGLE_AUTH_URL}?${params.toString()}`;
}

export async function exchangeCodeForTokens(code: string): Promise<{
  access_token: string;
  refresh_token: string;
  expiry_date: number;
}> {
  const { data } = await axios.post(GOOGLE_TOKEN_URL, {
    code,
    client_id: env.google.clientId,
    client_secret: env.google.clientSecret,
    redirect_uri: env.google.redirectUri,
    grant_type: 'authorization_code',
  });
  return {
    access_token: data.access_token as string,
    refresh_token: data.refresh_token as string,
    expiry_date: Date.now() + (data.expires_in as number) * 1000,
  };
}

async function getValidToken(userId: string): Promise<string | null> {
  const { rows } = await db.query(
    `SELECT google_access_token, google_refresh_token, google_token_expiry FROM profiles WHERE id = $1`,
    [userId]
  );
  const row = rows[0];
  if (!row?.google_refresh_token) return null;

  // Token ainda válido (margem 5min)
  if (row.google_access_token && new Date(row.google_token_expiry) > new Date(Date.now() + 300000)) {
    return row.google_access_token as string;
  }

  // Refresh
  try {
    const { data } = await axios.post(GOOGLE_TOKEN_URL, {
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      refresh_token: row.google_refresh_token,
      grant_type: 'refresh_token',
    });
    const newExpiry = new Date(Date.now() + (data.expires_in as number) * 1000).toISOString();
    await db.query(
      `UPDATE profiles SET google_access_token = $1, google_token_expiry = $2 WHERE id = $3`,
      [data.access_token, newExpiry, userId]
    );
    return data.access_token as string;
  } catch (err) {
    logger.error('Erro ao renovar token Google', { userId, err });
    return null;
  }
}

export async function createCalendarEvent(
  userId: string,
  title: string,
  description: string,
  date: string,
  allDay = true
): Promise<string | null> {
  const token = await getValidToken(userId);
  if (!token) return null;

  try {
    const eventBody = allDay
      ? {
          summary: title,
          description,
          start: { date },
          end: { date },
          reminders: { useDefault: false, overrides: [{ method: 'popup', minutes: 480 }] },
        }
      : {
          summary: title,
          description,
          start: { dateTime: date, timeZone: 'America/Sao_Paulo' },
          end: { dateTime: date, timeZone: 'America/Sao_Paulo' },
        };

    const { data } = await axios.post(
      `${CALENDAR_API}/calendars/primary/events`,
      eventBody,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    return data.id as string;
  } catch (err) {
    logger.error('Erro ao criar evento Google Calendar', { userId, err });
    return null;
  }
}

export async function deleteCalendarEvent(userId: string, eventId: string): Promise<void> {
  const token = await getValidToken(userId);
  if (!token) return;
  try {
    await axios.delete(`${CALENDAR_API}/calendars/primary/events/${eventId}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (err) {
    logger.warn('Erro ao deletar evento Google Calendar', { userId, eventId, err });
  }
}

export async function listUpcomingEvents(userId: string, days = 7): Promise<Array<{
  id: string; summary: string; start: string;
}>> {
  const token = await getValidToken(userId);
  if (!token) return [];

  try {
    const timeMin = new Date().toISOString();
    const timeMax = new Date(Date.now() + days * 86400000).toISOString();
    const { data } = await axios.get(`${CALENDAR_API}/calendars/primary/events`, {
      headers: { Authorization: `Bearer ${token}` },
      params: { timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 20 },
    });
    return ((data.items as Record<string, unknown>[]) || []).map((e) => ({
      id: e.id as string,
      summary: e.summary as string,
      start: ((e.start as Record<string, unknown>)?.dateTime || (e.start as Record<string, unknown>)?.date) as string,
    }));
  } catch {
    return [];
  }
}
