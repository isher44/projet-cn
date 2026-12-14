import type { Metadata } from "next";
import { ToneTrainer } from "@/modules/tone-trainer/ToneTrainer";

export const metadata: Metadata = {
  title: "Tone Trainer",
};

export default function TonesPage() {
  return <ToneTrainer />;
}
