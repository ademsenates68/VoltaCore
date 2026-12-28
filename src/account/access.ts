export function canUseOnlineMode(input: {
  configured: boolean;
  providerEnabled: boolean;
  authenticated: boolean;
  nickname: string | null | undefined;
  policiesAccepted: boolean;
}): boolean {
  return input.configured && input.providerEnabled && input.authenticated &&
    Boolean(input.nickname?.trim()) && input.policiesAccepted;
}
