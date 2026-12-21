import 'server-only';

import { Prisma } from '@/generated/prisma/client';
import { demoDashboardData } from '@/lib/dashboard/demo-data';
import type { DashboardData, DashboardHealth } from '@/lib/dashboard/types';
import type { CurrentUser } from '@/lib/auth/session';
import { isLocalDemoMode } from '@/lib/auth/session';
import { dateOnlyInTimeZone } from '@/lib/business-date';
import { prisma } from '@/lib/prisma';
import { hasFullAccess } from '@/lib/auth/roles';
import { exactPoMoney, summarizeFinancePo } from '@/lib/finance/po-summary';
import {
  projectForecastMargin,
  summarizeForecast,
} from '@/lib/finance/forecast';
import { buildOverview } from './overview';
import { buildMonthlyPo } from './po-monthly';
import { dashboardSnapshotQuery, type DashboardSnapshot } from './snapshot';

const phaseShort: Record<string, string> = {
  PLANNING: 'PLAN',
  ENGINEERING: 'ENG',
  PROCUREMENT: 'PROC',
  PRODUCTION: 'PROD',
  FAT: 'FAT',
  DELIVERY: 'DLV',
  INSTALLATION: 'INST',
  BAST: 'BAST',
  CLOSED: 'CLS',
};

const healthLabel: Record<string, DashboardHealth> = {
  ON_TRACK: 'On track',
  ATTENTION: 'Attention',
  CRITICAL: 'Critical',
};

function percentage(numerator: Prisma.Decimal, denominator: Prisma.Decimal) {
  if (denominator.isZero()) return 0;
  return numerator.dividedBy(denominator).times(100).toNumber();
}

function cityFromAddress(address: string | null, fallback: string) {
  return address?.split(',')[0]?.trim() || fallback;
}

async function loadDashboardData(
  user: CurrentUser,
  withSummary: boolean,
): Promise<DashboardData> {
  if (!hasFullAccess(user.role))
    throw new Error('Gunakan dashboard Viewer dengan proyeksi data terbatas.');
  if (isLocalDemoMode()) return demoDashboardData;
  const today = dateOnlyInTimeZone(
    new Date(),
    process.env.APP_TIME_ZONE || 'Asia/Jakarta',
  );
  const date = today.toISOString().slice(0, 10);
  const [row] = await prisma.$queryRaw<{ snapshot: DashboardSnapshot }[]>(
    dashboardSnapshotQuery(date, withSummary),
  );
  const snapshot = row.snapshot;
  const day = (value: string | null) =>
    value ? new Date(`${value}T00:00:00.000Z`) : null;
  const projects = snapshot.projects.map((p) => ({
    ...p,
    poValue: new Prisma.Decimal(p.poValue),
    budgetValue: new Prisma.Decimal(p.budgetValue),
    actualCost: new Prisma.Decimal(p.actualCost),
    forecastCost: new Prisma.Decimal(p.forecastCost),
    progressPct: new Prisma.Decimal(p.progressPct),
    latitude: p.latitude === null ? null : new Prisma.Decimal(p.latitude),
    longitude: p.longitude === null ? null : new Prisma.Decimal(p.longitude),
    customerPoDate: day(p.customerPoDate),
    customerPoCompletedDate: day(p.customerPoCompletedDate),
    plannedFinish: day(p.plannedFinish),
    materials: p.materials.map((m) => ({
      ...m,
      requiredQty: new Prisma.Decimal(m.requiredQty),
      receivedQty: new Prisma.Decimal(m.receivedQty),
    })),
  }));
  const active = projects.filter((project) => project.status === 'ACTIVE');
  const closed = projects.filter((project) => project.status === 'CLOSED');
  const milestones = snapshot.milestones.map((m) => ({
    ...m,
    plannedDate: day(m.plannedDate)!,
  }));

  const sum = (
    field: 'poValue' | 'budgetValue' | 'actualCost' | 'forecastCost',
  ) =>
    active.reduce(
      (total, project) => total.plus(project[field]),
      new Prisma.Decimal(0),
    );
  const poValue = sum('poValue');
  const budget = sum('budgetValue');
  const actual = sum('actualCost');
  const forecast = sum('forecastCost');
  const forecastSummary = summarizeForecast(
    active.map((project) => ({
      poValue: project.poValue.toFixed(2),
      forecastCost: project.forecastCost.toFixed(2),
      customerPoNumber: project.customerPoNumber,
      customerPoStatus: project.customerPoStatus,
    })),
  );
  const margin = forecastSummary.margin;

  const shortageMaterials = active.flatMap((project) =>
    project.materials
      .filter((material) => material.status === 'SHORTAGE')
      .map(() => project.id),
  );
  const shortageProjects = new Set(shortageMaterials);
  const delayed = active.filter(
    (project) =>
      project.plannedFinish &&
      project.plannedFinish < today &&
      project.progressPct.lessThan(100),
  );
  const averageDelay = delayed.length
    ? Math.round(
        delayed.reduce(
          (days, project) =>
            days +
            Math.max(
              0,
              Math.floor(
                (today.getTime() - project.plannedFinish!.getTime()) /
                  86_400_000,
              ),
            ),
          0,
        ) / delayed.length,
      )
    : 0;
  const fatActions = active.reduce(
    (count, project) =>
      count +
      project.actionItems.filter((a) => a.milestone?.phase === 'FAT').length,
    0,
  );
  const budgetRisk = active.filter(
    (project) =>
      !project.budgetValue.isZero() &&
      project.forecastCost
        .dividedBy(project.budgetValue)
        .greaterThanOrEqualTo(0.95),
  ).length;

  return {
    demoMode: false,
    overview: snapshot.overview
      ? buildOverview(date, snapshot.overview)
      : undefined,
    poSummary: summarizeFinancePo(
      projects.map((p) => ({
        poValue: p.poValue.toFixed(2),
        customerPoNumber: p.customerPoNumber,
        customerPoStatus: p.customerPoStatus,
      })),
    ),
    categoryProjects: {
      active: active.map((p) => p.code),
      'on-track': active
        .filter((p) => p.health === 'ON_TRACK')
        .map((p) => p.code),
      attention: active
        .filter((p) => p.health === 'ATTENTION')
        .map((p) => p.code),
      critical: active
        .filter((p) => p.health === 'CRITICAL')
        .map((p) => p.code),
      closed: closed.map((p) => p.code),
      'material-shortage': active
        .filter((p) => shortageProjects.has(p.id))
        .map((p) => p.code),
      delayed: delayed.map((p) => p.code),
      'fat-punch-list': active
        .filter((p) => p.actionItems.some((a) => a.milestone?.phase === 'FAT'))
        .map((p) => p.code),
      'budget-risk': active
        .filter(
          (p) =>
            !p.budgetValue.isZero() &&
            p.forecastCost.dividedBy(p.budgetValue).greaterThanOrEqualTo(0.95),
        )
        .map((p) => p.code),
    },
    monthlyPo: buildMonthlyPo(
      projects.map((p) => ({
        customerPoNumber: p.customerPoNumber,
        customerPoStatus: p.customerPoStatus,
        customerPoDate: p.customerPoDate?.toISOString().slice(0, 10) ?? null,
        customerPoCompletedDate:
          p.customerPoCompletedDate?.toISOString().slice(0, 10) ?? null,
        poValue: p.poValue.toFixed(2),
      })),
      today.getUTCFullYear(),
    ),
    portfolioStatus: [
      {
        label: 'Active',
        value: String(active.length),
        note: 'All live projects',
        tone: 'navy',
      },
      {
        label: 'On track',
        value: String(
          active.filter((project) => project.health === 'ON_TRACK').length,
        ),
        note: 'Healthy delivery',
        tone: 'green',
      },
      {
        label: 'Attention',
        value: String(
          active.filter((project) => project.health === 'ATTENTION').length,
        ),
        note: 'Needs follow-up',
        tone: 'amber',
      },
      {
        label: 'Critical',
        value: String(
          active.filter((project) => project.health === 'CRITICAL').length,
        ),
        note: 'Immediate action',
        tone: 'red',
      },
      {
        label: 'Closed',
        value: String(closed.length),
        note: 'Accessible records',
        tone: 'slate',
      },
    ],
    finance: [
      {
        label: 'PO Value',
        value: exactPoMoney(poValue.toFixed(2)),
        change: 'Active portfolio',
        direction: 'flat',
      },
      {
        label: 'Budget',
        value: exactPoMoney(budget.toFixed(2)),
        change: `${percentage(budget, poValue).toFixed(1)}% of PO`,
        direction: 'flat',
      },
      {
        label: 'Actual',
        value: exactPoMoney(actual.toFixed(2)),
        change: `${percentage(actual, budget).toFixed(1)}% used`,
        direction: 'flat',
      },
      {
        label: 'Forecast',
        value: exactPoMoney(forecast.toFixed(2)),
        change: `${exactPoMoney(budget.minus(forecast).abs().toFixed(2))} ${forecast.lessThanOrEqualTo(budget) ? 'under' : 'over'}`,
        direction: forecast.lessThanOrEqualTo(budget) ? 'up' : 'down',
      },
      {
        label: 'Margin',
        value: margin === null ? 'Belum lengkap' : `${margin.toFixed(1)}%`,
        change: `Cakupan ${forecastSummary.coveredCount} dari ${forecastSummary.eligibleCount} PO aktif terkonfirmasi dengan forecast terisi`,
        direction: margin === null ? 'flat' : margin >= 0 ? 'up' : 'down',
      },
    ],
    alerts: [
      {
        title: 'Material shortage',
        count: shortageMaterials.length,
        detail: `${shortageProjects.size} projects impacted`,
        tone: 'red',
      },
      {
        title: 'Delayed project',
        count: delayed.length,
        detail: delayed.length
          ? `Avg. ${averageDelay} days behind`
          : 'No overdue projects',
        tone: 'red',
      },
      {
        title: 'FAT punch list',
        count: fatActions,
        detail: `${fatActions} open action items`,
        tone: 'amber',
      },
      {
        title: 'Budget risk',
        count: budgetRisk,
        detail: 'Forecast at or over 95%',
        tone: 'amber',
      },
    ],
    mapProjects: active
      .filter(
        (project) => project.latitude !== null && project.longitude !== null,
      )
      .slice(0, 30)
      .map((project) => ({
        id: project.code,
        city: cityFromAddress(project.address, project.code),
        project: project.name,
        latitude: project.latitude!.toNumber(),
        longitude: project.longitude!.toNumber(),
        tone:
          project.health === 'CRITICAL'
            ? 'red'
            : project.health === 'ATTENTION'
              ? 'amber'
              : 'green',
      })),
    milestones: milestones.map((milestone) => ({
      day: String(milestone.plannedDate.getUTCDate()).padStart(2, '0'),
      month: new Intl.DateTimeFormat('en-US', {
        month: 'short',
        timeZone: 'UTC',
      }).format(milestone.plannedDate),
      label: milestone.title,
      meta: milestone.project.clientName ?? milestone.project.name,
      state:
        milestone.status === 'AT_RISK' || milestone.status === 'OVERDUE'
          ? 'risk'
          : 'upcoming',
    })),
    projects: projects
      .filter((project) => project.status !== 'CANCELLED')
      .map((project) => {
        const readiness = project.materials
          .filter((material) => material.requiredQty.gt(0))
          .map((material) =>
            Prisma.Decimal.min(
              1,
              material.receivedQty.dividedBy(material.requiredQty),
            ).times(100),
          );
        const gm = projectForecastMargin({
          poValue: project.poValue.toFixed(2),
          forecastCost: project.forecastCost.toFixed(2),
          customerPoNumber: project.customerPoNumber,
          customerPoStatus: project.customerPoStatus,
        });
        return {
          id: project.code,
          projectId: project.id,
          name: project.name,
          city: cityFromAddress(project.address, '—'),
          progress: project.progressPct.toNumber(),
          material: readiness.length
            ? readiness
                .reduce(
                  (total, value) => total.plus(value),
                  new Prisma.Decimal(0),
                )
                .dividedBy(readiness.length)
                .toDecimalPlaces(1)
                .toNumber()
            : 0,
          phase: phaseShort[project.phase] ?? project.phase,
          finish: project.plannedFinish
            ? new Intl.DateTimeFormat('en-GB', {
                day: '2-digit',
                month: 'short',
                timeZone: 'UTC',
              }).format(project.plannedFinish)
            : '—',
          health: healthLabel[project.health],
          gm,
        };
      }),
  };
}

export async function getDashboardData(
  user: CurrentUser,
): Promise<DashboardData> {
  return loadDashboardData(user, true);
}

export async function getDashboardSitesData(user: CurrentUser) {
  const { demoMode, categoryProjects, projects } = await loadDashboardData(
    user,
    false,
  );
  return { demoMode, categoryProjects, projects };
}
