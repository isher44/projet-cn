import type { Metadata } from "next";
import { ReaderWorkspace } from "@/modules/reader/ReaderWorkspace";

export const metadata: Metadata = {
  title: "Lecteur",
};

export default function HomePage() {
  return <ReaderWorkspace />;
}
