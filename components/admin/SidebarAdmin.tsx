import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarSeparator,
} from "@/components/ui/sidebar";
import { Fragment } from "react";
import { adminLogoutAction } from "@/app/admin/actions";
import { Button } from "@/components/ui/button";
import { getCurrentAdminAccess } from "@/lib/adminAuth";
import { canAccessAdminPath } from "@/lib/adminAccess";
import { LogOut } from "lucide-react";
import { AdminSidebarMenu } from "@/components/admin/AdminSidebarMenu";
import { BrandLogo } from "@/components/BrandLogo";

export async function SidebarAdmin() {
  const { access } = await getCurrentAdminAccess();
  const groups = [
    [
      { name: "Dashboard", url: "/admin" },
      { name: "Users", url: "/admin/users" },
    ],
    [
      { name: "Payments", url: "/admin/payments" },
      { name: "Payment Recovery", url: "/admin/payment-recovery" },
      { name: "RH Membership Card", url: "/admin/rh-card" },
      { name: "Workshop Registrations", url: "/admin/workshop-registration" },
      { name: "Course Enrolments", url: "/admin/course-enrolments" },
    ],
    [
      { name: "Workshops", url: "/admin/workshop" },
      { name: "Generate Certificate", url: "/admin/generate-certificate" },
      { name: "Seminar Registrations", url: "/admin/seminar-registration" },
    ],
    [
      { name: "Courses", url: "/admin/course" },
      { name: "Course Reviews", url: "/admin/course-reviews" },
    ],
    [
      { name: "Contact Enquiries", url: "/admin/contact-enquiries" },
      { name: "Blog", url: "/admin/blog" },
    ],
  ]
    .map((group) =>
      group.filter(
        (item) => access !== null && canAccessAdminPath(item.url, access),
      ),
    )
    .filter((group) => group.length > 0);

  return (
    <Sidebar>
      <SidebarHeader className="items-center border-b px-4 py-4">
        {/* <BrandLogo className="h-auto w-40 max-w-full" /> */}
      </SidebarHeader>
      <SidebarContent className="pt-2">
        {groups.map((group, index) => (
          <Fragment key={group[0].url}>
            {index > 0 && <SidebarSeparator className="my-2" />}
            <AdminSidebarMenu items={group} />
          </Fragment>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <form action={adminLogoutAction} className="w-full">
          <Button type="submit" variant="destructive" className="w-full gap-2">
            <LogOut className="h-4 w-4" />
            Logout
          </Button>
        </form>
      </SidebarFooter>
    </Sidebar>
  );
}
