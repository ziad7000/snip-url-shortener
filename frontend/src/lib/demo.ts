export const DEMO_EMAIL = "demo@snip.dev";
export const DEMO_PASSWORD = "DemoPassword123!";

export function isDemoEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.toLowerCase() === DEMO_EMAIL;
}
