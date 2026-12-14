/** Secrets live in the environment only (GitHub secrets). Any log line or report is passed through this first. */
export const SECRET_NAMES = ['REFERENCE_SALT', 'CLOUDFLARE_API_TOKEN'] as const;
export function redactor(env: Record<string, string | undefined>) {
  const values = SECRET_NAMES.map((k) => env[k]).filter((v): v is string => !!v && v.length >= 8);
  return (s: string) => values.reduce((t, v) => t.split(v).join('***'), s);
}
