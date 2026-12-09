import { AuthGate } from "@/app/components/AuthGate";

export default function MarriageLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate>{children}</AuthGate>;
}
