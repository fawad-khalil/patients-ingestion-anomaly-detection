import { Observation } from './entities/observation.entity';

/** "171/101" for two-valued kinds (blood_pressure); just the number otherwise. */
export function formatVitalValue(observation: Observation): string {
  return observation.valueSecondary !== null
    ? `${observation.valueNumeric}/${observation.valueSecondary}`
    : `${observation.valueNumeric}`;
}
