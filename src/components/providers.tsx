"use client";

import { ClientAuthGate } from "@/components/auth/client-auth-gate";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { ClientLoginProvider } from "@/contexts/client-login-context";
import { RoleProvider } from "@/contexts/role-context";
import { LicenseProvider } from "@/contexts/license-context";
import { DebugModeProvider } from "@/contexts/debug-mode-context";

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <ClientLoginProvider>
      <RoleProvider>
        <LicenseProvider>
          <DebugModeProvider>
            <TooltipProvider>
              {children}
              <ClientAuthGate />
              <Toaster
                position="top-right"
                richColors
                style={{ zIndex: 100 }}
                offset={{ top: 24, right: 84, bottom: 24, left: 16 }}
                mobileOffset={{ top: 16, right: 16, bottom: 16, left: 16 }}
              />
            </TooltipProvider>
          </DebugModeProvider>
        </LicenseProvider>
      </RoleProvider>
    </ClientLoginProvider>
  );
}
