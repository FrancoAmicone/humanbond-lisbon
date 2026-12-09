import { AuthGate } from "@/app/components/AuthGate";

export default function AgentLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate>{children}</AuthGate>;
}
