/** Money strings use database precision (at most two decimal places). */
export type ForecastSource = {
  poValue: string;
  forecastCost: string;
  customerPoNumber?: string | null;
  customerPoStatus?: string;
};

function cents(value: string) {
  const negative = value.startsWith('-');
  const [whole, fraction = ''] = (negative ? value.slice(1) : value).split('.');
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return negative ? -amount : amount;
}

function decimal(amount: bigint) {
  return `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;
}

/**
 * Callers select the project lifecycle/scope first. A missing forecast is not a
 * zero-cost project: GM uses only confirmed POs with a positive forecast.
 * Coverage remains explicit so a partially populated portfolio cannot claim a
 * margin calculated from all its PO value.
 */
export function summarizeForecast(projects: readonly ForecastSource[]) {
  let eligiblePo = 0n;
  let coveredPo = 0n;
  let coveredForecast = 0n;
  let eligibleCount = 0;
  let coveredCount = 0;
  for (const project of projects) {
    if (
      !project.customerPoNumber?.trim() ||
      !['RECEIVED', 'IN_PROGRESS', 'COMPLETED'].includes(
        project.customerPoStatus ?? '',
      )
    )
      continue;
    const po = cents(project.poValue);
    eligibleCount++;
    eligiblePo += po;
    const forecast = cents(project.forecastCost);
    if (forecast <= 0n) continue;
    coveredCount++;
    coveredPo += po;
    coveredForecast += forecast;
  }
  return {
    // Keep the same two-decimal basis-point calculation as the BOD report.
    margin:
      coveredPo > 0n
        ? Number(((coveredPo - coveredForecast) * 10000n) / coveredPo) / 100
        : null,
    eligibleCount,
    coveredCount,
    eligiblePo: decimal(eligiblePo),
    coveredPo: decimal(coveredPo),
    coveredForecast: decimal(coveredForecast),
  };
}

export function projectForecastMargin(project: ForecastSource) {
  return summarizeForecast([project]).margin;
}
