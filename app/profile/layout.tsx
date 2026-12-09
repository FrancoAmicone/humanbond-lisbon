import { AuthGate } from "@/app/components/AuthGate";

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate>{children}</AuthGate>;
}
