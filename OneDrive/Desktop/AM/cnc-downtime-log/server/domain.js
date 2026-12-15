export const PLANT_TIMEZONE = 'Asia/Kolkata';

export function shiftBounds(workDate, shift) {
  const times = { A: ['06:00:00', '14:00:00'], B: ['14:00:00', '22:00:00'], C: ['22:00:00', '06:00:00'] };
  if (!times[shift] || !/^\d{4}-\d{2}-\d{2}$/.test(workDate)) throw new Error('Invalid work date or shift');
  const [startTime, endTime] = times[shift];
  const nextDate = new Date(`${workDate}T00:00:00Z`);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const endDate = shift === 'C' ? nextDate.toISOString().slice(0, 10) : workDate;
  return {
    start: Date.parse(`${workDate}T${startTime}+05:30`),
    end: Date.parse(`${endDate}T${endTime}+05:30`),
  };
}

export function overlapMinutes(startAt, endAt, bounds, now = Date.now()) {
  const start = Date.parse(startAt);
  const end = endAt ? Date.parse(endAt) : now;
  return Math.max(0, Math.min(end, bounds.end) - Math.max(start, bounds.start)) / 60000;
}

export function createShiftReport(db, workDate, shift, now = Date.now()) {
  const bounds = shiftBounds(workDate, shift);
  const stops = db.prepare(`SELECT s.*, m.cell_id FROM stops s JOIN machines m ON m.id=s.machine_id`).all();
  const tags = db.prepare(`
    SELECT t.*, r.label AS reason_label, sr.label AS sub_reason_label
    FROM tag_segments t
    JOIN reasons r ON r.version=t.taxonomy_version AND r.code=t.reason_code
    JOIN sub_reasons sr ON sr.version=t.taxonomy_version AND sr.code=t.sub_reason_code
  `).all();
  const totalMinutes = stops.reduce((sum, stop) => sum + overlapMinutes(stop.start_at, stop.end_at, bounds, now), 0);
  const taggedMinutes = tags.reduce((sum, tag) => sum + overlapMinutes(tag.start_at, tag.end_at, bounds, now), 0);
  const drivers = new Map();
  for (const tag of tags) {
    const minutes = overlapMinutes(tag.start_at, tag.end_at, bounds, now);
    if (!minutes) continue;
    const current = drivers.get(tag.reason_code) ?? { code: tag.reason_code, reason: tag.reason_label, minutes: 0 };
    current.minutes += minutes;
    drivers.set(tag.reason_code, current);
  }
  const signed = db.prepare('SELECT id,snapshot_hash,signed_at,actor_id FROM shift_signoffs WHERE work_date=? AND shift=?')
    .get(workDate, shift);
  return {
    workDate, shift, totalMinutes: Math.round(totalMinutes * 100) / 100,
    taggedMinutes: Math.round(taggedMinutes * 100) / 100,
    coveragePercent: totalMinutes ? Math.round((taggedMinutes / totalMinutes) * 1000) / 10 : 0,
    provisional: stops.some((stop) => !stop.end_at && overlapMinutes(stop.start_at, stop.end_at, bounds, now) > 0),
    drivers: [...drivers.values()].sort((a, b) => b.minutes - a.minutes)
      .map((driver) => ({ ...driver, minutes: Math.round(driver.minutes * 100) / 100 })),
    signedOff: Boolean(signed), signoff: signed ?? null,
  };
}

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}