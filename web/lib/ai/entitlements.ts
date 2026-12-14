import type { UserType } from "@/app/(auth)/auth";
import { isDevelopmentEnvironment } from "@/lib/constants";

type Entitlements = {
  maxMessagesPerHour: number;
};

// Testing locally sends many messages in a row; deployed limits are unchanged.
const DEVELOPMENT_MESSAGES_PER_HOUR = 1000;

export const entitlementsByUserType: Record<UserType, Entitlements> = {
  guest: {
    maxMessagesPerHour: isDevelopmentEnvironment
      ? DEVELOPMENT_MESSAGES_PER_HOUR
      : 10,
  },
  regular: {
    maxMessagesPerHour: isDevelopmentEnvironment
      ? DEVELOPMENT_MESSAGES_PER_HOUR
      : 50,
  },
};
