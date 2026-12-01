// Shared CORS headers for all Edge Functions.
// Permissive origin is fine for a browser SPA calling these functions with a JWT.
export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
