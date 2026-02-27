export function nextDigestScheduledAt(timeLocal: string | null, timezone: string, nowMs = Date.now()) {
  if (!timeLocal) {
    return new Date(nowMs + 5 * 60 * 1000);
  }

  const [hourStr, minuteStr] = timeLocal.split(':');
  const targetHour = Number(hourStr);
  const targetMinute = Number(minuteStr);

  if (
    Number.isNaN(targetHour) ||
    Number.isNaN(targetMinute) ||
    targetHour < 0 ||
    targetHour > 23 ||
    targetMinute < 0 ||
    targetMinute > 59
  ) {
    return new Date(nowMs + 5 * 60 * 1000);
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour12: false,
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return new Date(nowMs + 5 * 60 * 1000);
  }

  const start = nowMs + 60_000;
  for (let i = 0; i < 60 * 48; i += 1) {
    const candidate = new Date(start + i * 60_000);
    const parts = formatter.formatToParts(candidate);
    const hour = Number(parts.find((p) => p.type === 'hour')?.value ?? '-1');
    const minute = Number(parts.find((p) => p.type === 'minute')?.value ?? '-1');

    if (hour === targetHour && minute === targetMinute) {
      return candidate;
    }
  }

  return new Date(nowMs + 24 * 60 * 60 * 1000);
}
