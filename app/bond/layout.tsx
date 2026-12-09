import { AuthGate } from "@/app/components/AuthGate";

export default function BondLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate>{children}</AuthGate>;
}
