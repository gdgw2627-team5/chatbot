import type { UserType } from "@/app/(auth)/auth";
import { isDevelopmentEnvironment } from "@/lib/constants";

type Entitlements = {
  maxMessagesPerHour: number;
  maxMessagesPerDay: number;
};

// Testing locally sends many messages in a row; deployed limits are unchanged.
const DEVELOPMENT_MESSAGES_PER_HOUR = 1000;
const DEVELOPMENT_MESSAGES_PER_DAY = 10_000;

export const entitlementsByUserType: Record<UserType, Entitlements> = {
  regular: {
    maxMessagesPerDay: isDevelopmentEnvironment
      ? DEVELOPMENT_MESSAGES_PER_DAY
      : 100,
    maxMessagesPerHour: isDevelopmentEnvironment
      ? DEVELOPMENT_MESSAGES_PER_HOUR
      : 20,
  },
};
