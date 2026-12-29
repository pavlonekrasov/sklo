import type { Metadata } from "next";
import { MaterialLab } from "@/components/MaterialLab";

export const metadata: Metadata = {
  title: "Material Lab — sklo",
  description:
    "Tune every sklo setting live with sliders, powered by DialKit by Josh Puckett, then copy the JSX.",
};

export default function LabPage() {
  return <MaterialLab />;
}
