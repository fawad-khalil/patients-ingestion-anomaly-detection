import { MedicationEvent } from './entities/medication-event.entity';
import { MedicationSchedule } from './entities/medication-schedule.entity';
import {
  MedicationAdherenceDto,
  MedicationAdherenceEntryDto,
} from '../snapshot/dto/snapshot.dto';

const WINDOW_HOURS = 48;
/** Doses taken within this many minutes of the scheduled time count as on-time. */
const TOLERANCE_MINUTES = 30;

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

function utcDateString(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Raw UTC hour:minute digits — see commit 05's tzAmbiguous decision (catalog T1). */
function utcTimeString(date: Date): string {
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

function utcDateOnly(date: Date): Date {
  return new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/** Every UTC calendar date the window touches, inclusive. */
function enumerateDates(start: Date, end: Date): Date[] {
  const dates: Date[] = [];
  let cursor = utcDateOnly(start);
  const last = utcDateOnly(end);
  while (cursor.getTime() <= last.getTime()) {
    dates.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return dates;
}

/**
 * Expected-vs-actual for one non-PRN schedule. Candidate dose instants are
 * built from the schedule's Riyadh-labeled HH:MM as literal UTC digits (not
 * timezone-shifted) because the matched MedicationEvents carry the same
 * digit-preserving, unshifted timestamps (commit 05's tzAmbiguous decision) —
 * comparing raw digits on both sides is the correct comparison here.
 */
export function buildAdherenceForSchedule(
  schedule: MedicationSchedule,
  medicationEvents: MedicationEvent[],
  windowStart: Date,
  windowEnd: Date,
): MedicationAdherenceEntryDto {
  const eventsByDate = new Map<string, MedicationEvent[]>();
  for (const event of medicationEvents) {
    if (event.scheduleId !== schedule.id) continue;
    const key = utcDateString(event.effectiveTime);
    const bucket = eventsByDate.get(key) ?? [];
    bucket.push(event);
    eventsByDate.set(key, bucket);
  }

  const candidatesByDate = new Map<string, Date[]>();
  for (const date of enumerateDates(windowStart, windowEnd)) {
    const dateKey = utcDateString(date);
    for (const time of schedule.scheduledTimes) {
      const candidate = new Date(`${dateKey}T${time}:00.000Z`);
      if (candidate < windowStart || candidate > windowEnd) continue;
      const bucket = candidatesByDate.get(dateKey) ?? [];
      bucket.push(candidate);
      candidatesByDate.set(dateKey, bucket);
    }
  }

  let expectedDoses = 0;
  let takenDoses = 0;
  const delayed: string[] = [];
  const missed: string[] = [];

  for (const [dateKey, candidates] of candidatesByDate) {
    candidates.sort((a, b) => a.getTime() - b.getTime());
    const dayEvents = [...(eventsByDate.get(dateKey) ?? [])].sort(
      (a, b) => a.effectiveTime.getTime() - b.effectiveTime.getTime(),
    );

    candidates.forEach((candidate, index) => {
      expectedDoses += 1;
      const event = dayEvents[index];
      if (!event) {
        missed.push(
          `${dateKey} dose missed (expected ${utcTimeString(candidate)})`,
        );
        return;
      }

      takenDoses += 1;
      const diffMinutes =
        Math.abs(event.effectiveTime.getTime() - candidate.getTime()) / 60000;
      if (diffMinutes > TOLERANCE_MINUTES) {
        delayed.push(
          `${dateKey} dose taken ${utcTimeString(event.effectiveTime)} vs ${utcTimeString(candidate)}`,
        );
      }
    });
  }

  return { name: schedule.name, expectedDoses, takenDoses, delayed, missed };
}

/** Expected-vs-actual over the 48h window for every non-PRN schedule. PRN meds are excluded. */
export function buildMedicationAdherence(
  schedules: MedicationSchedule[],
  medicationEvents: MedicationEvent[],
  windowStart: Date,
  windowEnd: Date,
): MedicationAdherenceDto {
  const perMedication = schedules
    .filter((schedule) => !schedule.isPrn)
    .map((schedule) =>
      buildAdherenceForSchedule(
        schedule,
        medicationEvents,
        windowStart,
        windowEnd,
      ),
    );

  return { windowHours: WINDOW_HOURS, perMedication };
}
