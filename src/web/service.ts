/** The service as people write it. */
const SERVICE_NAMES: Record<string, string> = { linkedin: 'LinkedIn', youtube: 'YouTube', tiktok: 'TikTok', googlebusiness: 'Google Business' };

export const serviceName = (service: string): string => SERVICE_NAMES[service] ?? `${service.charAt(0).toUpperCase()}${service.slice(1)}`;
