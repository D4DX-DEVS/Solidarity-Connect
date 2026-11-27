import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth, type LoginAccount } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { getHomeRouteByRole } from "@/lib/roleRoutes";

/** Other accounts on this login + a switch handler (toast + route to the new home). */
export function useAccountSwitch() {
  const { availableAccounts, user, switchAccount } = useAuth();
  const navigate = useNavigate();
  const { toast } = useToast();
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  const others = availableAccounts.filter((account) => account.id !== user?.id);

  const handleSwitch = async (account: LoginAccount) => {
    if (switchingId) return;
    setSwitchingId(account.id);
    try {
      await switchAccount(account);
      toast({ title: "Account switched", description: `You are now using ${account.label}.` });
      navigate(account.type === "member" ? "/member-dashboard" : getHomeRouteByRole(account.role));
    } catch (error) {
      toast({
        title: "Switch failed",
        description: error instanceof Error ? error.message : "Could not switch account.",
        variant: "destructive",
      });
    } finally {
      setSwitchingId(null);
    }
  };

  return { others, switchingId, handleSwitch };
}
