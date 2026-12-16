import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  agentRules: false,
  outputFileTracingIncludes: {
    '/*': ['./certs/supabase-ca.crt'],
    '/api/reports/board': ['./public/brand/arsko-asb-transparent.png'],
    '/api/reports/customer': ['./public/brand/arsko-asb-transparent.png'],
  },
};

export default nextConfig;
