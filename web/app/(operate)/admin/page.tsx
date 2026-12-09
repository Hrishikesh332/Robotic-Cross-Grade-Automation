import type { Metadata } from "next";
import { PageTitle } from "@/components/app/atoms";
import { Admin } from "@/components/admin/Admin";
import { ObjectPage, OfflineNote } from "@/components/systems/parts";

export const metadata: Metadata = { title: "Admin" };

export default function AdminPage() {
  return (
    <ObjectPage>
      <PageTitle eyebrow="Administration" title="Admin">
        Who may sign what, and the runs stored in the database.
      </PageTitle>
      <OfflineNote />
      <Admin />
    </ObjectPage>
  );
}
