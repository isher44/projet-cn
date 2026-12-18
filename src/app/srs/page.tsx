import type { Metadata } from "next";
import { SrsWorkspace } from "@/modules/srs/SrsWorkspace";

export const metadata: Metadata = {
  title: "Révisions SRS",
};

export default function SrsPage() {
  return <SrsWorkspace />;
}
