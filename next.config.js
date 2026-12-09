const defaultProviderHosts = require('./src/lib/llm/providerHosts.json');

function getConfiguredAiProviderHosts() {
  const raw = process.env.NEXT_PUBLIC_AI_PROVIDER_HOSTS;
  if (raw && typeof raw === 'string' && raw.trim().length > 0) {
    const parsed = raw
      .trim()
      .split(/\s+/)
      .filter((h) => h.startsWith('https://'));
    if (parsed.length > 0) return parsed;
  }
  return defaultProviderHosts;
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  async headers() {
    const providerHosts = getConfiguredAiProviderHosts().join(' ');
    const csp = [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: https:",
      "font-src 'self' data:",
      `connect-src 'self' ${providerHosts}`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join('; ');

    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
        ],
      },
    ];
  },
};

module.exports = nextConfig;
