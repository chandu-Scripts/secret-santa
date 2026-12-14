import type { Metadata } from "next";
import AdminApp from "@/components/AdminApp";

export const metadata: Metadata = { title: "Admin · Secret Santa" };

export default function AdminPage() {
  return <AdminApp />;
}
