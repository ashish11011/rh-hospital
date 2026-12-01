"use server";
import { runLoggedOperation } from "@/lib/logging/operations";
import { createLogger } from "@/lib/logging/logger";

import { db } from "@/lib/dbConfig";
import {
  user,
  workshopRegistration,
  seminarRegistrations,
  workshop,
  payment,
} from "@/db/index";
import { sql, eq, desc, and, gte, lt, inArray } from "drizzle-orm";
import { format, subDays } from "date-fns";
import { cachedRedis } from "@/lib/redisCache";
import { REDIS_CACHE_TTL_SECONDS } from "@/lib/constants";
import { requireAdmin } from "@/lib/adminAuth";
import {
  buildRevenueData,
  getIstTodayRange,
  getRevenueRange,
} from "@/helper/adminRevenue";

const logger = createLogger("service", "actions/dashboardActions.ts");

const revenueDate = sql`coalesce(${payment.transactionDate}, ${payment.createdAt})`;
// Apple stores exact currency amounts in milliunits; other providers store rupees.
const revenueAmount = sql`case when ${payment.applePriceMilliunits} is not null
  then ${payment.applePriceMilliunits} / 1000.0 else ${payment.amountPaid} end`;

export async function getTodayStats() {
  return runLoggedOperation(
    "service",
    "actions/dashboardActions.ts:getTodayStats",
    async () => {
      try {
        await requireAdmin("full");
        const { start: todayStart, end: todayEnd } = getIstTodayRange();
        return await cachedRedis(
          "admin-stats",
          `getTodayStats:payments-inr-v1:${todayStart.toISOString()}`,
          REDIS_CACHE_TTL_SECONDS.adminStats,
          async () => {
            const [
              newUsersToday,
              workshopRegsToday,
              seminarRegsToday,
              revenueToday,
            ] = await Promise.all([
              db
                .select({ count: sql<number>`count(*)` })
                .from(user)
                .where(
                  and(
                    gte(user.createdAt, todayStart),
                    lt(user.createdAt, todayEnd),
                  ),
                ),
              db
                .select({ count: sql<number>`count(*)` })
                .from(workshopRegistration)
                .where(
                  and(
                    gte(workshopRegistration.createdAt, todayStart),
                    lt(workshopRegistration.createdAt, todayEnd),
                    eq(workshopRegistration.paymentStatus, "completed"),
                  ),
                ),
              db
                .select({ count: sql<number>`count(*)` })
                .from(seminarRegistrations)
                .where(
                  and(
                    gte(seminarRegistrations.createdAt, todayStart),
                    lt(seminarRegistrations.createdAt, todayEnd),
                    eq(seminarRegistrations.paymentStatus, "completed"),
                  ),
                ),
              db
                .select({
                  total: sql<number>`coalesce(sum(${revenueAmount}), 0)`,
                })
                .from(payment)
                .where(
                  and(
                    gte(revenueDate, todayStart.toISOString()),
                    lt(revenueDate, todayEnd.toISOString()),
                    eq(payment.status, "completed"),
                    eq(payment.currency, "INR"),
                  ),
                ),
            ]);

            return {
              newUsers: Number(newUsersToday[0]?.count || 0),
              revenue: Number(revenueToday[0]?.total || 0),
              workshopRegistrations: Number(workshopRegsToday[0]?.count || 0),
              seminarRegistrations: Number(seminarRegsToday[0]?.count || 0),
            };
          },
        );
      } catch (error) {
        logger.error("Error fetching today stats:", { details: [error] });
        return {
          newUsers: 0,
          revenue: 0,
          workshopRegistrations: 0,
          seminarRegistrations: 0,
        };
      }
    },
    true,
  );
}

export async function getUserGrowthData() {
  return runLoggedOperation(
    "service",
    "actions/dashboardActions.ts:getUserGrowthData",
    async () => {
      try {
        await requireAdmin("full");
        return await cachedRedis(
          "admin-stats",
          "getUserGrowthData",
          REDIS_CACHE_TTL_SECONDS.adminStats,
          async () => {
            const thirtyDaysAgo = subDays(new Date(), 30);

            const data = await db
              .select({
                date: sql<string>`DATE(${user.createdAt})`,
                count: sql<number>`count(*)`,
              })
              .from(user)
              .where(gte(user.createdAt, thirtyDaysAgo))
              .groupBy(sql`DATE(${user.createdAt})`)
              .orderBy(sql`DATE(${user.createdAt})`);

            // Format for charts
            const formattedData = data.map((item) => ({
              date: format(new Date(item.date), "MMM dd"),
              users: Number(item.count),
            }));

            return formattedData;
          },
        );
      } catch (error) {
        logger.error("Error fetching user growth data:", { details: [error] });
        return [];
      }
    },
    true,
  );
}

export async function getRevenueData() {
  return runLoggedOperation(
    "service",
    "actions/dashboardActions.ts:getRevenueData",
    async () => {
      try {
        await requireAdmin("full");
        const period = getRevenueRange();
        return await cachedRedis(
          "admin-stats",
          `getRevenueData:payments-inr-30days-v1:${period.start.toISOString()}`,
          REDIS_CACHE_TTL_SECONDS.adminStats,
          async () => {
            // Existing timestamp-without-time-zone payment values are stored in UTC.
            const paymentDay = sql<string>`to_char(
              ${revenueDate} at time zone 'UTC' at time zone 'Asia/Kolkata',
              'YYYY-MM-DD'
            )`;
            const revenue = await db
              .select({
                date: paymentDay,
                total: sql<number>`coalesce(sum(${revenueAmount}), 0)`,
              })
              .from(payment)
              .where(
                and(
                  gte(revenueDate, period.start.toISOString()),
                  lt(revenueDate, period.end.toISOString()),
                  eq(payment.status, "completed"),
                  eq(payment.currency, "INR"),
                ),
              )
              .groupBy(paymentDay);

            return buildRevenueData(period, revenue);
          },
        );
      } catch (error) {
        logger.error("Error fetching revenue data:", { details: [error] });
        return [];
      }
    },
    true,
  );
}

export async function getRecentWorkshopAnalytics() {
  return runLoggedOperation(
    "service",
    "actions/dashboardActions.ts:getRecentWorkshopAnalytics",
    async () => {
      try {
        await requireAdmin("full");
        return await cachedRedis(
          "admin-stats",
          "getRecentWorkshopAnalytics",
          REDIS_CACHE_TTL_SECONDS.adminStats,
          async () => {
            // Top 5 recent workshops
            const recentWorkshops = await db
              .select({ id: workshop.id, name: workshop.name })
              .from(workshop)
              .orderBy(desc(workshop.startTime))
              .limit(5);

            if (recentWorkshops.length === 0) return [];

            const workshopIds = recentWorkshops.map((w) => w.id);

            const registrationCounts = await db
              .select({
                workshopId: workshopRegistration.workshopId,
                count: sql<number>`count(*)`,
              })
              .from(workshopRegistration)
              .where(
                and(
                  inArray(workshopRegistration.workshopId, workshopIds),
                  eq(workshopRegistration.paymentStatus, "completed"),
                ),
              )
              .groupBy(workshopRegistration.workshopId);

            const countMap = new Map<string, number>();
            registrationCounts.forEach((r) => {
              if (r.workshopId) countMap.set(r.workshopId, Number(r.count));
            });

            const formattedData = recentWorkshops.map((w) => {
              // Create a short name for the chart (first 15 chars)
              const shortName =
                w.name.length > 15 ? w.name.substring(0, 15) + "..." : w.name;
              return {
                name: shortName,
                registrations: countMap.get(w.id) || 0,
              };
            });

            return formattedData.reverse(); // Reverse to show oldest to newest (left to right)
          },
        );
      } catch (error) {
        logger.error("Error fetching workshop analytics:", {
          details: [error],
        });
        return [];
      }
    },
    true,
  );
}
