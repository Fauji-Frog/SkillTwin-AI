const MS_PER_DAY = 1000 * 60 * 60 * 24;
const AVG_DAYS_PER_MONTH = 30.4375;
const MS_PER_MONTH = MS_PER_DAY * AVG_DAYS_PER_MONTH;

const VALID_EXPERIENCE_TYPES = ['job', 'internship', 'freelance', 'project'];
const VALID_DEGREE_LEVELS = ['Diploma', 'Bachelor', 'Master', 'PhD', ''];

/**
 * Returns end-of-today timestamp so valid dates entered for today in local or UTC time are accepted,
 * while strictly future dates (tomorrow+) are rejected.
 */
function getEndOfTodayMs(referenceDate = new Date()) {
  const localEnd = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate(),
    23,
    59,
    59,
    999
  ).getTime();
  const utcEnd = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate(),
    23,
    59,
    59,
    999
  );
  return Math.max(localEnd, utcEnd);
}

/**
 * Computes total experience months from an array of experience entries,
 * merging overlapping date intervals so overlapping periods are counted only once.
 * Entries with isCurrent=true use referenceDate (defaults to today).
 */
function computeTotalExperienceMonths(experience = [], referenceDate = new Date()) {
  if (!Array.isArray(experience) || experience.length === 0) {
    return 0;
  }

  const refMs = referenceDate.getTime();
  const intervals = [];

  for (const item of experience) {
    if (!item || !item.startDate) continue;
    const start = new Date(item.startDate);
    if (Number.isNaN(start.getTime())) continue;

    let endMs;
    if (item.isCurrent) {
      endMs = refMs;
    } else if (item.endDate) {
      const end = new Date(item.endDate);
      if (Number.isNaN(end.getTime())) continue;
      endMs = end.getTime();
    } else {
      continue;
    }

    const startMs = start.getTime();
    if (endMs <= startMs) continue;

    intervals.push([startMs, endMs]);
  }

  if (intervals.length === 0) {
    return 0;
  }

  // Sort by start time ascending and merge overlapping intervals
  intervals.sort((a, b) => a[0] - b[0]);
  const merged = [intervals[0]];

  for (let i = 1; i < intervals.length; i++) {
    const [nextStart, nextEnd] = intervals[i];
    const last = merged[merged.length - 1];
    if (nextStart <= last[1]) {
      last[1] = Math.max(last[1], nextEnd);
    } else {
      merged.push([nextStart, nextEnd]);
    }
  }

  let totalMs = 0;
  for (const [s, e] of merged) {
    totalMs += e - s;
  }

  return Math.max(0, Math.round(totalMs / MS_PER_MONTH));
}

/**
 * Formats integer months into readable text, e.g. "8 months", "1 year", "1 year 6 months".
 */
function formatExperienceDuration(months) {
  const m = Math.max(0, Math.round(Number(months) || 0));
  if (m === 0) return '0 months';
  if (m === 1) return '1 month';
  if (m < 12) return `${m} months`;

  const years = Math.floor(m / 12);
  const rem = m % 12;
  const yearLabel = years === 1 ? '1 year' : `${years} years`;
  if (rem === 0) return yearLabel;
  const remLabel = rem === 1 ? '1 month' : `${rem} months`;
  return `${yearLabel} ${remLabel}`;
}

/**
 * Validates and normalizes an experience entry payload.
 * Returns { error: string } or { value: normalizedEntry }.
 */
function validateExperiencePayload(payload = {}, referenceDate = new Date()) {
  if (!payload || typeof payload !== 'object') {
    return { error: 'Experience entry payload must be an object.' };
  }

  const title = typeof payload.title === 'string' ? payload.title.trim() : '';
  if (!title) {
    return { error: 'Experience title is required.' };
  }
  if (title.length > 120) {
    return { error: 'Experience title cannot exceed 120 characters.' };
  }

  const organization = typeof payload.organization === 'string' ? payload.organization.trim() : '';
  if (organization.length > 120) {
    return { error: 'Organization name cannot exceed 120 characters.' };
  }

  const type = payload.type !== undefined ? String(payload.type).trim() : 'project';
  if (!VALID_EXPERIENCE_TYPES.includes(type)) {
    return { error: `Experience type must be one of: ${VALID_EXPERIENCE_TYPES.join(', ')}.` };
  }

  const description = typeof payload.description === 'string' ? payload.description.trim() : '';
  if (description.length > 500) {
    return { error: 'Experience description cannot exceed 500 characters.' };
  }

  if (!payload.startDate) {
    return { error: 'Experience startDate is required.' };
  }
  const startDateObj = new Date(payload.startDate);
  if (Number.isNaN(startDateObj.getTime())) {
    return { error: 'Invalid startDate format.' };
  }

  const isCurrent = Boolean(payload.isCurrent);
  const endOfTodayMs = getEndOfTodayMs(referenceDate);

  if (!isCurrent && startDateObj.getTime() > endOfTodayMs) {
    return { error: 'startDate cannot be in the future unless isCurrent is true.' };
  }

  let endDateObj = null;
  if (payload.endDate !== undefined && payload.endDate !== null && payload.endDate !== '') {
    endDateObj = new Date(payload.endDate);
    if (Number.isNaN(endDateObj.getTime())) {
      return { error: 'Invalid endDate format.' };
    }
    if (endDateObj.getTime() < startDateObj.getTime()) {
      return { error: 'endDate cannot be before startDate.' };
    }
    if (!isCurrent && endDateObj.getTime() > endOfTodayMs) {
      return { error: 'endDate cannot be in the future unless isCurrent is true.' };
    }
  }

  return {
    value: {
      title,
      organization,
      type,
      startDate: startDateObj.toISOString(),
      endDate: isCurrent ? null : (endDateObj ? endDateObj.toISOString() : null),
      isCurrent,
      description
    }
  };
}

module.exports = {
  VALID_EXPERIENCE_TYPES,
  VALID_DEGREE_LEVELS,
  computeTotalExperienceMonths,
  formatExperienceDuration,
  validateExperiencePayload
};
