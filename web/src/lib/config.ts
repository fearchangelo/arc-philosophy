export interface AppConfig {
  apiUrl: string;
  userPoolId: string;
  userPoolClientId: string;
  cognitoDomain: string;
  region: string;
  /** The public site's URL (https://...), for links meant for other people
   *  - see shareUrl in native.ts. Absent in configs written before it
   *  existed, and in local dev; callers fall back to window.location. */
  webUrl?: string;
}

declare global {
  interface Window {
    PHILOSOPHY_CONFIG: AppConfig | null;
  }
}

// Deployed builds get their config injected as window.PHILOSOPHY_CONFIG by
// infra/lib/constructs/web-frontend.ts's BucketDeployment. Local dev has no
// such injection, so it falls back to Vite env vars instead (see
// .env.example) - either way the built bundle itself stays environment-
// agnostic.
export const config: AppConfig = window.PHILOSOPHY_CONFIG ?? {
  apiUrl: import.meta.env.VITE_API_URL ?? "",
  userPoolId: import.meta.env.VITE_USER_POOL_ID ?? "",
  userPoolClientId: import.meta.env.VITE_USER_POOL_CLIENT_ID ?? "",
  cognitoDomain: import.meta.env.VITE_COGNITO_DOMAIN ?? "",
  region: import.meta.env.VITE_REGION ?? "ca-central-1",
};
