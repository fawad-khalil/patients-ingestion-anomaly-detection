import { MedicationEvent } from '../../reference/entities/medication-event.entity';
import { MedicationSchedule } from '../../reference/entities/medication-schedule.entity';
import { buildMedicationAdherence } from '../../reference/medication-adherence';
import { DetectedAnomaly } from '../types';

/**
 * Reuses commit 10's expected-vs-actual math directly (no reimplementation)
 * and turns any schedule with a delayed/missed dose in the window into an
 * anomaly. `evidence.indication` carries the schedule's clinical purpose
 * (e.g. "Hypertension") — this is what the correlation pass matches on
 * instead of hardcoding drug names.
 */
export function detectAdherenceAnomalies(
  schedules: MedicationSchedule[],
  medicationEvents: MedicationEvent[],
  windowStart: Date,
  windowEnd: Date,
): DetectedAnomaly[] {
  const adherence = buildMedicationAdherence(
    schedules,
    medicationEvents,
    windowStart,
    windowEnd,
  );

  const anomalies: DetectedAnomaly[] = [];
  for (const entry of adherence.perMedication) {
    if (entry.delayed.length === 0 && entry.missed.length === 0) continue;

    const schedule = schedules.find((s) => s.name === entry.name);
    const scheduleEvents = schedule
      ? medicationEvents.filter(
          (e) =>
            e.scheduleId === schedule.id &&
            e.effectiveTime >= windowStart &&
            e.effectiveTime <= windowEnd,
        )
      : [];

    const severity = entry.missed.length > 0 ? 'high' : 'moderate';
    const notes = [...entry.delayed, ...entry.missed];
    const worstEffectiveTime =
      scheduleEvents.length > 0
        ? scheduleEvents.reduce((latest, e) =>
            e.effectiveTime > latest.effectiveTime ? e : latest,
          ).effectiveTime
        : windowEnd;

    anomalies.push({
      category: 'adherence',
      severity,
      title: `${entry.name} dose ${entry.missed.length > 0 ? 'missed' : 'delayed'}: ${notes[0]}`,
      description: `${entry.name} (${schedule?.indication ?? 'unknown indication'}): ${notes.join('; ')}.`,
      effectiveTime: worstEffectiveTime,
      relatedObservationIds: scheduleEvents.map((e) => e.id),
      evidence: {
        delayed: entry.delayed,
        missed: entry.missed,
        expectedDoses: entry.expectedDoses,
        takenDoses: entry.takenDoses,
        indication: schedule?.indication ?? null,
      },
      corroborationCount: notes.length,
    });
  }
  return anomalies;
}
