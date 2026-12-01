import {
  getTodayStats,
  getUserGrowthData,
  getRevenueData,
  getRecentWorkshopAnalytics,
} from "@/actions/dashboardActions";
import {
  UserGrowthChart,
  RevenueChart,
  WorkshopAnalyticsChart,
} from "./DashboardCharts";
import { Users, IndianRupee, BookOpen, GraduationCap } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { requireAdmin } from "@/lib/adminAuth";

export const dynamic = "force-dynamic";

export default async function AdminDashboardPage() {
  await requireAdmin("full");

  const [stats, userGrowth, revenueData, workshopAnalytics] = await Promise.all(
    [
      getTodayStats(),
      getUserGrowthData(),
      getRevenueData(),
      getRecentWorkshopAnalytics(),
    ],
  );

  return (
    <div className="w-full space-y-6 py-6">
      <div className="mb-8">
        <h1 className="text-3xl font-bold tracking-tight">
          Dashboard Overview
        </h1>
        <p className="text-muted-foreground mt-2">
          Monitor your key metrics and recent performance.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              New Users Today
            </CardTitle>
            <Users className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.newUsers}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Revenue Today</CardTitle>
            <IndianRupee className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              ₹{stats.revenue.toLocaleString()}
            </div>
            <p className="text-muted-foreground text-xs">
              Completed INR payments · IST
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Workshop Registrations
            </CardTitle>
            <BookOpen className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats.workshopRegistrations}
            </div>
            <p className="text-muted-foreground text-xs">Today</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">
              Seminar Registrations
            </CardTitle>
            <GraduationCap className="text-muted-foreground h-4 w-4" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {stats.seminarRegistrations}
            </div>
            <p className="text-muted-foreground text-xs">Today</p>
          </CardContent>
        </Card>
      </div>

      <RevenueChart data={revenueData} />

      <div className="grid gap-4 md:grid-cols-2">
        <UserGrowthChart data={userGrowth} />
        <WorkshopAnalyticsChart data={workshopAnalytics} />
      </div>
    </div>
  );
}
