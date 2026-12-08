import type { Metadata } from "next";
import { PersonDetail } from "@/components/people/person-detail";

export const metadata: Metadata = { title: "Person" };

export default function PersonPage() {
  return <PersonDetail />;
}
